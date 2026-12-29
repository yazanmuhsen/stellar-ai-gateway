// Browser test of the page, in a real Google Chrome with a simulated passkey device.
// It is for development only: neither demo.py nor pytest runs it.
//
//   cd tests/browser && npm ci
//   node page.mjs                 needs: python3 demo.py --serve --smart-account
//   node page.mjs remove-midway   needs the same with DEMO_DELAY_SECONDS=30 in .env
//   node page.mjs late-budget     needs: python3 demo.py --serve --smart-account. Five minutes
//   node page.mjs allowance       needs: python3 demo.py --serve
//   node page.mjs assets          needs the same. Pays in XLM and in dollars
//   node page.mjs stale-price     needs the same with PRICE_MAX_AGE_SECONDS=1 in .env
//   node page.mjs eurc            needs the same, and WALLET: a file {"address", "secret"} of a
//                                 testnet wallet that holds EURC and allows the gateway some
//   node page.mjs shared          needs: python3 demo.py --serve with ANSWERS_PER_PAYMENT=3 and
//                                 PAY_AFTER_SECONDS=5 in .env
//
// Optional variables: CHROME (path of the browser), CHROME_FLAGS (extra flags, separated by
// spaces), PAGE (the gateway's address, if its PORT is not 8000), SCREENSHOT (a file for a
// picture of the page with receipts in two assets, taken by "assets").
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { StrKey } from '@stellar/stellar-sdk';
import {
  EXPLORER, PAGE, allow, ask, askGateway, callIn, check, config, createAccount, finish,
  gatewayHasAccess,
  newestPayment, notice, openLimit, openPage, readCall, readReceipt, readRecipients, readRule, savedAccount,
  saysOtherBudget, shows, signIn, signInAs, test,
} from './helpers.mjs';
import { parseUnits } from '../../web/src/stellar.js';

const DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));
const FILES = 'http://127.0.0.1:8123'; // serves the page without a gateway
const NO_BUDGET = 'insufficient_permission';
const CANCELLED = 'Cancelled. The gateway can take nothing more from this wallet.'; // Layer 1
const REMOVED = 'Cancelled. The gateway can take nothing more from this smart account.';
const NOTHING = 'There was nothing to remove';
const STELLAR = `${config.rpc_url}/**`;
const DOLLAR = config.assets[0].code;
const TOTAL = '#records .receipt:first-child .total dd';

/** Create a smart account with money and a budget. */
async function setUp(page) {
  await signIn(page);
  return [...await createAccount(page), await allow(page, '0.10')];
}

/** FR-18b: the same check runs under both payment methods. */
async function checkReceipt(page) {
  const lines = await readReceipt(page);
  for (const name of ['Tokens in', 'Tokens out', 'AI cost', 'Network fee', 'Total paid']) {
    check(/\d/.test(lines[name]), `the receipt has no "${name}": ${Object.keys(lines)}`);
  }
  const units = (name) => parseUnits((lines[name] ?? '0').split(' ')[0].replace('−', ''));
  const sum = units('AI cost') + units('Network fee') - units('Fee credit');
  check(units('AI cost') > 0n && sum === units('Total paid'), `the parts do not add up: ${JSON.stringify(lines)}`);
  check(lines.Model === 'demo-model' && lines[''] === 'Simulated model', `it names ${lines.Model}`);
}

async function smartAccount() {
  const page = await openPage();
  let account;

  await test('FR-14f', 'Asking without a smart account is refused with a next step', async () => {
    await signIn(page);
    // The page does not offer to ask yet, so this asks the gateway itself.
    check(!(await page.isVisible('#ask')), 'asking is offered before there is an account');
    check(await page.isVisible('#create-account'), 'the next step is missing');
    check((await askGateway(page)) === NO_BUDGET, 'expected a refusal');
  });

  await test('FR-14a', 'Create an account with a passkey', async () => {
    await page.click('#create-account');
    const hash = await notice(page, 'Your smart account is ready');
    account = await page.getAttribute('#account-address', 'title');
    check(StrKey.isValidContract(account), `not an account address: ${account}`);
    const href = await page.getAttribute('#account-address a', 'href');
    check(href === `${EXPLORER}/contract/${account}`, `wrong link: ${href}`);
    return [hash];
  });

  await test('FR-14d', 'Decline the passkey while granting (user verification switched off)', async () => {
    await page.approvePasskeys(false);
    await openLimit(page);
    await page.click('#grant button:not([type])');
    await notice(page, 'Nothing was granted. The passkey request was cancelled');
    await page.approvePasskeys(true);
    check((await readRule(account, 1)) === null, 'a rule was added');
    await shows(page, 'cap', '0.00');
  });

  await test('FR-14b', 'Add money, allow 0.10 a day, and link', async () => {
    await page.click('#add-test-money');
    const funded = await notice(page, 'Added 5 test dollars');
    await shows(page, 'balance', '5.00');
    const granted = await allow(page, '0.10');
    await shows(page, 'cap', '0.10');
    await shows(page, 'balance', '5.00');

    const gatewayKey = StrKey.decodeEd25519PublicKey(config.gateway_address);
    const isGateway = ({ values }) => Buffer.from(values[1] ?? []).equals(Buffer.from(gatewayKey));
    const owner = await readRule(account, 0);
    check(owner.context_type.tag === 'Default' && owner.signers.length === 1, 'rule 0 has changed');
    check(!owner.signers.some(isGateway), 'the gateway key is on the default rule');
    const rule = await readRule(account, (await savedAccount(page)).ruleId);
    const { tag, values: [target] } = rule.context_type;
    check(tag === 'CallContract' && target === config.assets[0].contract, 'not for the token only');
    check(rule.signers.length === 1 && isGateway(rule.signers[0]), 'wrong signers on the rule');
    const both = [config.spending_limit_policy, config.recipient_policy].sort();
    check(rule.policies.toSorted().join() === both.join(), `wrong policies: ${rule.policies}`);
    return [funded, granted];
  });

  await test('FR-16b', 'The rule can pay receiver_address, and nobody else', async () => {
    const recipients = await readRecipients(account, (await savedAccount(page)).ruleId);
    check(recipients.join() === config.receiver_address, `it can pay ${recipients}`);
    check(config.receiver_address !== config.gateway_address, 'that is the gateway itself');
  });

  await test('FR-14c', 'A question is paid from the smart account', async () => {
    check((await ask(page)) === 'answered', 'expected an answer');
    const hash = await newestPayment(page, 1, 'paid');
    const [name, from, to] = await callIn(hash);
    check(name === 'transfer' && from === account, `${name} from ${from}`);
    check(to === config.receiver_address, `paid to ${to}`);
    return [hash];
  });

  await test('FR-18b', 'The receipt has every line and adds up', () => checkReceipt(page));

  await test('FR-15b', 'A budget of 0.0121 pays for one question, not two', async () => {
    const before = page.passkeysUsed;
    const { ruleId: earlier } = await savedAccount(page);
    const granted = await allow(page, '0.0121');
    check(page.passkeysUsed === before + 2, 'expected two approvals: add the new, remove the old');
    check((await readRule(account, earlier)) === null, 'the earlier budget is still open');
    check((await ask(page)) === 'answered', 'the first question was refused');
    const paid = await newestPayment(page, 2, 'paid');
    check((await ask(page)) === NO_BUDGET, 'the second question was not refused');
    return [granted, paid];
  });

  await test('FR-17a', 'Remove access on the page, then ask', async () => {
    const before = page.passkeysUsed;
    await page.click('#cancel');
    const hash = await notice(page, REMOVED);
    check(page.passkeysUsed === before + 1, 'the passkey was not requested');
    await shows(page, 'cap', '0.00');
    check((await ask(page)) === NO_BUDGET, 'expected a refusal');
    return [hash];
  });

  await test('L2-8a', 'With nothing to remove, the page does not say "Cancelled"', async () => {
    check(!(await gatewayHasAccess(account)), 'there is a rule to remove');
    await removeNothing(page);
  });

  await test('FR-17c', 'Remove access while only a file server serves the page', async () => {
    const granted = await allow(page, '0.10');
    // The README's command, on another port because the gateway has 8000. Everything the page
    // asks of localhost:8000 goes there, so the gateway is as good as gone.
    const files = spawn(process.platform === 'win32' ? 'python' : 'python3', [
      '-m', 'http.server', new URL(FILES).port, '--bind', '127.0.0.1', '--directory', DIST,
    ], { stdio: 'ignore' });
    const toFileServer = async (route) => {
      const url = route.request().url().replace(PAGE, FILES);
      await route.fulfill({ response: await route.fetch({ url }) });
    };
    let removed;
    try {
      for (let tries = 0; tries < 50 && !(await fetch(FILES).catch(() => null)); tries += 1) {
        await page.waitForTimeout(200);
      }
      await page.route(`${PAGE}/**`, toFileServer);
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await page.locator('#gateway-gone', { hasText: 'The gateway is not running' }).waitFor();
      await page.click('#remove-access button');
      removed = await notice(page, REMOVED);
      await removeNothing(page, '#remove-access button');
    } finally {
      await page.unroute(`${PAGE}/**`);
      files.kill();
    }
    await page.reload();
    await signIn(page);
    await shows(page, 'cap', '0.00');
    check((await ask(page)) === NO_BUDGET, 'expected a refusal with the gateway back');
    return [granted, removed];
  });

  await test('FR-14e', 'At 127.0.0.1 the page asks to open localhost', async () => {
    const other = await openPage(PAGE.replace('localhost', '127.0.0.1'));
    await notice(other, 'Open this page here instead');
    check((await other.getAttribute('#notice a', 'href')) === PAGE, 'wrong link');
    check(!(await other.isVisible('#connect')), 'signing in is still offered');
  });
}

/** Press "Remove access" where the gateway has none. Returns what the page says. */
async function removeNothing(page, button = '#cancel') {
  const before = page.passkeysUsed;
  await page.click(button);
  await notice(page, NOTHING);
  check(page.passkeysUsed === before, 'the passkey was requested');
  const said = await page.textContent('#notice');
  check(!said.includes('Cancelled'), `the page says "${said}"`);
  return said;
}

async function twoTabs() {
  const first = await openPage();
  const second = await openPage(PAGE, first);
  let account;

  await test('L2-8b', 'Two tabs create an account at the same time, and only one is kept', async () => {
    await signIn(first);
    await signIn(second);
    // The second tab starts first, but gets no answer from Stellar until the first is ready.
    let release;
    const ready = new Promise((resolve) => { release = resolve; });
    await second.route(STELLAR, (route) => ready.then(() => route.continue()));
    await second.click('#create-account');
    await first.bringToFront(); // Chrome asks for a passkey only in the tab that is in front
    const hashes = await createAccount(first);
    await second.bringToFront();
    release();
    await notice(second, 'Another tab of this browser was faster');
    ({ account } = await savedAccount(first));
    for (const tab of [first, second]) {
      check((await tab.getAttribute('#account-address', 'title')) === account, 'a tab shows another account');
    }
    return hashes;
  });

  await test('L2-8c', 'A second tab follows the first, and cannot replace its account', async () => {
    await first.bringToFront();
    const granted = await allow(first, '0.10');
    await shows(second, 'cap', '0.10');
    check(!(await second.isVisible('#linked-elsewhere')), 'it speaks of another browser');
    // The button is hidden by now. It would still work if somebody pressed it a moment earlier.
    await second.evaluate(() => document.getElementById('create-account').click());
    await notice(second, 'This browser already has one');
    check((await savedAccount(second)).account === account, 'the account was replaced');
    await first.click('#cancel');
    const removed = await notice(first, REMOVED);
    check(!(await gatewayHasAccess(account)), 'the gateway still has access');
    await shows(second, 'cap', '0.00');
    return [granted, removed];
  });
}

async function twoBrowsers() {
  const [home, office] = [await openPage(), await openPage()];
  const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;
  let atHome;
  let atOffice;

  await test('L2-8d', 'In a second browser, the page names the account that still pays', async () => {
    const hashes = await setUp(home);
    ({ account: atHome } = await savedAccount(home));
    await signInAs(home, office);
    await office.locator('#linked-elsewhere', { hasText: short(atHome) }).waitFor();
    check((await removeNothing(office)).includes(short(atHome)), 'the other account is not named');

    hashes.push(...await createAccount(office));
    ({ account: atOffice } = await savedAccount(office));
    await shows(office, 'balance', '5.00');
    await shows(office, 'cap', '0.00'); // this account has no budget, although the other one has
    await office.locator('#linked-elsewhere', { hasText: short(atHome) }).waitFor();
    check((await removeNothing(office)).includes(short(atHome)), 'the other account is not named');
    check(await gatewayHasAccess(atHome), 'the page was wrong: there is no access left');
    return hashes;
  });

  await test('L2-8e', 'Each browser removes the access to its own account', async () => {
    const granted = await allow(office, '0.10');
    const said = await office.textContent('#notice');
    check(said.includes(`access to your other smart account, ${short(atHome)}`), `it says "${said}"`);
    await shows(office, 'cap', '0.10');

    await shows(home, 'cap', '0.00');
    await home.reload(); // it looks for other budgets only at the start and after a step
    await saysOtherBudget(home);
    await home.click('#cancel');
    const first = await notice(home, REMOVED);
    check((await home.textContent('#notice')).includes(short(atOffice)), 'it names no other account');
    check(!(await gatewayHasAccess(atHome)), 'the gateway still has access at home');
    await saysOtherBudget(home, false);

    check(await gatewayHasAccess(atOffice), 'the access at the office is gone too');
    await office.click('#cancel');
    const second = await notice(office, REMOVED);
    check(!(await gatewayHasAccess(atOffice)), 'the gateway still has access at the office');
    check((await askGateway(office)) === NO_BUDGET, 'expected a refusal');
    return [granted, first, second];
  });
}

async function nextWallet() {
  const page = await openPage();

  await test('L2-10a', 'Sign out during a step: the next wallet sees nothing of this one', async () => {
    const hashes = await setUp(page);
    await page.fill('#question', 'A question of the first wallet');
    await page.click('#cancel');
    await page.click('#sign-out');
    await page.locator('#connect').waitFor();
    await page.evaluate(() => localStorage.removeItem('throwaway-test-wallet')); // makes a new one
    await signIn(page);
    await page.waitForTimeout(20_000); // longer than the step of the first wallet takes
    const said = await page.textContent('#notice');
    check(said.startsWith('Signed in'), `the page says "${said}"`);
    const question = await page.inputValue('#question');
    check(!question.includes('first wallet'), 'the question is still there');
    return hashes;
  });

  await test('L2-10b', 'The page says why the gateway signed us out', async () => {
    await page.evaluate(() => {
      const saved = JSON.parse(sessionStorage.getItem('gateway-session'));
      sessionStorage.setItem('gateway-session', JSON.stringify({ ...saved, token: 'old' }));
    });
    await page.reload();
    await notice(page, 'Your session has ended');
    await page.locator('#connect').waitFor();
  });
}

/**
 * Allow a budget, but keep the transaction. Returns a function that sends it to Stellar, waits
 * until it is on the ledger, and returns Stellar's first answer to it.
 */
async function allowLate(page) {
  let kept;
  const keep = async (route) => {
    if (route.request().postDataJSON()?.method !== 'sendTransaction') return route.continue();
    kept = route.request().postData();
    return route.abort();
  };
  await page.route(STELLAR, keep);
  await openLimit(page);
  await page.click('#grant button:not([type])');
  while (!kept) await page.waitForTimeout(100);
  return async () => {
    await page.unroute(STELLAR, keep);
    const headers = { 'content-type': 'application/json' };
    const reply = await fetch(config.rpc_url, { method: 'POST', headers, body: kept });
    const { result } = await reply.json();
    if (result.status === 'PENDING') await callIn(result.hash);
    return result;
  };
}

async function lateBudget() {
  const page = await openPage();
  let account;

  await test('L2-9d', 'The page says that a budget arrived after a reload', async () => {
    await signIn(page);
    const hashes = await createAccount(page);
    ({ account } = await savedAccount(page));
    const arrive = await allowLate(page);
    await page.reload();
    await page.locator('#signed-in').waitFor();
    check(!(await page.isVisible('#other-budget')), 'it speaks of a budget too early');
    hashes.push((await arrive()).hash);
    await saysOtherBudget(page);
    await shows(page, 'cap', '0.00');
    await page.click('#cancel');
    hashes.push(await notice(page, REMOVED));
    await saysOtherBudget(page, false);
    return hashes;
  });

  await test('L2-9a', 'A budget that arrives after a reload, while we remove access', async () => {
    const hashes = [];
    const arrive = await allowLate(page);
    await page.reload();
    await page.click('#cancel');
    await notice(page, 'An earlier step may still reach Stellar');
    check(!(await gatewayHasAccess(account)), 'the budget was not late');
    hashes.push((await arrive()).hash);
    hashes.push(await notice(page, REMOVED));
    check(!(await gatewayHasAccess(account)), 'the gateway still has access');
    return hashes;
  });

  await test('L2-9b', 'A second budget that arrives while the first is being removed', async () => {
    const hashes = [await allow(page, '0.10')];
    const arrive = await allowLate(page);
    await page.reload();
    const before = page.passkeysUsed;
    // It arrives when the page has found only the first budget and prepares its removal.
    let arrival;
    await page.route(STELLAR, async (route) => {
      const { method, params } = route.request().postDataJSON() ?? {};
      const isRemoval = method === 'simulateTransaction'
        && readCall(params.transaction)[0] === 'remove_context_rule';
      if (isRemoval) await (arrival ??= arrive());
      return route.continue();
    });
    await page.click('#cancel');
    hashes.push(await notice(page, REMOVED), (await arrival).hash);
    check(page.passkeysUsed === before + 2, 'only one budget was removed');
    check(!(await gatewayHasAccess(account)), 'the gateway still has access');
    return hashes;
  });

  await test('L2-9c', 'A budget that never arrives: the page waits until it no longer can', async () => {
    const arrive = await allowLate(page);
    await notice(page, 'This step is not confirmed');
    await page.approvePasskeys(false);
    await openLimit(page);
    await page.click('#grant button:not([type])');
    await notice(page, 'But an earlier step is not confirmed');
    await page.approvePasskeys(true);
    await page.click('#cancel');
    await notice(page, 'An earlier step may still reach Stellar');
    await page.locator('#notice', { hasText: NOTHING }).waitFor({ timeout: 200_000 });
    check((await arrive()).status === 'ERROR', 'Stellar took the transaction after all');
    check(!(await gatewayHasAccess(account)), 'the gateway has access');
  });
}

async function removeMidway() {
  const [page, other] = [await openPage(), await openPage()];

  await test('L2-7a', 'Remove access while an answer is being generated', async () => {
    const hashes = await setUp(page);
    await shows(page, 'cap', '0.10'); // from now on the page offers to ask
    const sent = page.waitForRequest('**/v1/chat/completions');
    const answer = ask(page);
    await sent;
    await page.click('#cancel');
    hashes.push(await notice(page, REMOVED));
    check((await answer) === 'answered', 'the answer did not arrive');
    await newestPayment(page, 1, 'unpaid');
    return hashes;
  });

  await test('L2-7b', 'The next question is refused and names the amount', async () => {
    check((await ask(page)) === 'unpaid_balance', 'expected a refusal');
    await notice(page, 'You owe 0.0');
  });

  await test('L2-7c', 'Signing in again does not help', async () => {
    await page.click('#sign-out');
    await signIn(page);
    check((await ask(page)) === 'unpaid_balance', 'expected a refusal');
  });

  await test('L2-7d', 'Another wallet is not blocked', async () => {
    const hashes = await setUp(other);
    check((await ask(other)) === 'answered', 'expected an answer');
    return [...hashes, await newestPayment(other, 1, 'paid')];
  });

  await test('L2-7e', 'After a new grant, the old answer and a new one are paid', async () => {
    const granted = await allow(page, '0.10');
    check((await ask(page)) === 'answered', 'expected an answer');
    const second = await newestPayment(page, 2, 'paid');
    const href = await page.getAttribute('#records .receipt:nth-child(2) .transaction a', 'href');
    const first = href.split('/').at(-1);
    check(first !== second, 'both receipts name the same payment');
    await Promise.all([callIn(first), callIn(second)]); // both succeeded
    return [granted, first, second];
  });
}

async function allowance() {
  const page = await openPage();
  await test('FR-18c', 'Layer 1: sign in, allow, ask, cancel, ask', async () => {
    await signIn(page);
    await shows(page, 'balance', '5.00');
    const layer2 = await page.locator('[data-method="smart_account"]:visible').count();
    check(layer2 === 0, 'the page shows something about smart accounts');
    const granted = await allow(page, '0.10');
    await shows(page, 'cap', '0.10');
    check((await ask(page)) === 'answered', 'expected an answer');
    const paid = await newestPayment(page, 1, 'paid');
    check((await callIn(paid))[0] === 'transfer_from', 'not paid from the allowance');
    await page.click('#cancel');
    const cancelled = await notice(page, CANCELLED);
    await shows(page, 'cap', '0.00');
    check((await ask(page)) === NO_BUDGET, 'expected a refusal');
    return [granted, paid, cancelled];
  });
  await test('FR-18b', 'The receipt has every line and adds up', () => checkReceipt(page));

  await test('FR-8', 'Cancel without the gateway, and keep seeing the result', async () => {
    const granted = await allow(page, '0.10');
    await page.route(`${PAGE}/**`, (route) => route.abort());
    await page.locator('#offline', { hasText: 'Our gateway is offline' }).waitFor();
    await page.click('#cancel');
    const cancelled = await notice(page, CANCELLED);
    await page.waitForTimeout(6000); // the page asks the gateway again every five seconds
    const shown = await page.textContent('#notice');
    check(shown.startsWith(CANCELLED), `now the page says "${shown}"`);
    await page.unroute(`${PAGE}/**`);
    await shows(page, 'cap', '0.00');
    return [granted, cancelled];
  });
}

/** Choose the asset to pay in, and wait for its balance. */
async function payIn(page, code) {
  await openLimit(page);
  await page.selectOption('#pay-in', code);
  await page.locator('#balance', { hasText: /\d/ }).waitFor({ timeout: 30_000 });
  const units = await page.locator('.asset:visible').allTextContents();
  check(units.every((unit) => unit === code), `the page names ${units}`);
}

/** A number on the page, in units of 0.0000001. */
async function unitsOf(page, selector) {
  return parseUnits((await page.textContent(selector)).split(' ')[0]);
}

/** Wait until the balance is `before` less the total of the newest row. */
async function fellByTotal(page, before) {
  const expected = before - (await unitsOf(page, TOTAL));
  for (let tries = 0; (await unitsOf(page, '#balance')) !== expected; tries += 1) {
    check(tries < 20, `the balance was ${before} units and should now be ${expected}`);
    await page.waitForTimeout(1000);
  }
}

/** FR-19: a receipt in EURC or XLM names the asset, its price and when the price was published. */
async function checkPricedRow(page, code) {
  const total = await page.textContent(TOTAL);
  check(new RegExp(`^\\d+\\.\\d{7} ${code}$`).test(total), `the total says "${total}"`);
  const prices = code === 'XLM' ? '' : ', 1 XLM = \\$\\d+\\.\\d+ for the fee';
  const expected = `1 ${code} = \\$\\d+\\.\\d+${prices}, published at \\d`;
  const notes = (await page.locator('#records .receipt:first-child .note').allTextContents()).join(' ');
  check(new RegExp(expected).test(notes), `the receipt says "${notes}"`);
}

async function assets() {
  const page = await openPage();

  await test('FR-19a', 'Pay in XLM: the receipt has asset, price and time, and the balance falls', async () => {
    await signIn(page);
    const offered = await page.locator('#pay-in option').allTextContents();
    check(offered.join() === config.assets.map(({ code }) => code).join(), `offered: ${offered}`);
    await payIn(page, 'XLM');
    for (const id of ['get-funds', 'add-trustline']) {
      check(!(await page.isVisible(`#${id}`)), `${id} is offered for XLM`);
    }
    check((await page.inputValue('#grant-amount')) === '1.00', 'the cap offered is not 1.00');
    const code = await page.textContent('#snippet');
    check(code.includes('default_headers={"X-Payment-Asset": "XLM"},'), `the code is:\n${code}`);
    const granted = await allow(page, '1.00');
    check((await page.textContent('#notice')).includes('up to 1.00 XLM'), 'the unit is missing');
    await shows(page, 'cap', '1.00');
    const before = await unitsOf(page, '#balance'); // after the grant, which cost a fee in XLM
    check((await ask(page)) === 'answered', 'expected an answer');
    const paid = await newestPayment(page, 1, 'paid');
    await checkPricedRow(page, 'XLM');
    await fellByTotal(page, before);
    return [granted, paid];
  });

  await test('FR-19a', 'Back to the dollar: both receipts are shown, each in its asset', async () => {
    await payIn(page, DOLLAR);
    await shows(page, 'balance', '5.00');
    check(!(await page.isVisible('#get-funds')), 'test dollars are offered to a wallet that has them');
    check((await page.inputValue('#grant-amount')) === '0.10', 'the cap offered is not 0.10');
    const code = await page.textContent('#snippet');
    check(!code.includes('X-Payment-Asset'), `the code for dollars names an asset:\n${code}`);
    const granted = await allow(page, '0.10');
    check((await ask(page)) === 'answered', 'expected an answer');
    const paid = await newestPayment(page, 2, 'paid');
    const totals = await page.locator('#records .total dd').allTextContents();
    check(totals[0].endsWith(` ${DOLLAR}`) && totals[1].endsWith(' XLM'), `totals: ${totals}`);
    if (process.env.SCREENSHOT) {
      await page.setViewportSize({ width: 1440, height: 1200 });
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(3000); // until the receipt is printed
      await page.screenshot({ path: process.env.SCREENSHOT });
    }
    return [granted, paid];
  });

  await test('FR-19d', 'Cancel only XLM: XLM is refused, and the dollar still pays', async () => {
    await payIn(page, 'XLM');
    await page.click('#cancel');
    const cancelled = await notice(
      page,
      `Cancelled. The gateway can take no more XLM from this wallet. The permission in ${DOLLAR} stays open. To end it, choose that asset and cancel again.`,
    );
    await shows(page, 'cap', '0.00');
    check((await ask(page)) === NO_BUDGET, 'expected a refusal in XLM');
    await payIn(page, DOLLAR);
    check((await unitsOf(page, '#cap')) > 0n, 'the cap in dollars is gone too');
    check((await ask(page)) === 'answered', 'expected an answer');
    return [cancelled, await newestPayment(page, 3, 'paid')];
  });

  await test('FR-19d', 'Cancel the dollar too: only now the page says "nothing more"', async () => {
    await page.click('#cancel');
    const cancelled = await notice(page, CANCELLED);
    const said = (await page.textContent('#notice > p')).trim();
    check(said === CANCELLED, `the page says "${said}"`);
    await shows(page, 'cap', '0.00');
    return [cancelled];
  });

  await test('L3-P1', 'EURC: the page says what the wallet needs, and adds the trustline', async () => {
    await payIn(page, 'EURC');
    const note = await page.textContent('#asset-note');
    check(note.includes('trustline') && note.includes('some testnet EURC'), `the page says "${note}"`);
    check(!note.includes('faucet'), `the page names a faucet that we could not confirm: "${note}"`);
    check(!(await page.isVisible('#get-funds')), 'test dollars are offered for EURC');
    await page.click('#add-trustline');
    await notice(page, 'This wallet can now hold EURC');
    await page.locator('#add-trustline').waitFor({ state: 'hidden' });
    await shows(page, 'balance', '0.00');
  });
}

async function stalePrice() {
  const page = await openPage();
  await test('FR-20a', 'An old price: XLM is refused with a sentence, and nothing is charged', async () => {
    await signIn(page);
    await payIn(page, 'XLM');
    const granted = await allow(page, '1.00');
    await shows(page, 'cap', '1.00'); // by now the balance is without the fee of the grant
    const before = await unitsOf(page, '#balance');
    check((await ask(page)) === 'price_unavailable', 'expected a refusal');
    await notice(page, 'There is no recent price for XLM that we can trust');
    await page.waitForTimeout(6000); // the page reads the usage every five seconds
    check(await page.isVisible('#no-records'), 'there is a receipt');
    check((await unitsOf(page, '#balance')) === before, 'the balance changed');
    return [granted];
  });

  await test('FR-20a', 'With an old price, the dollar still pays', async () => {
    await payIn(page, DOLLAR);
    const granted = await allow(page, '0.10');
    check((await ask(page)) === 'answered', 'expected an answer');
    return [granted, await newestPayment(page, 1, 'paid')];
  });
}

async function eurc() {
  const page = await openPage();
  await test('FR-19a', 'Pay in EURC from the wallet in the file WALLET', async () => {
    const { secret } = JSON.parse(readFileSync(process.env.WALLET, 'utf8'));
    await page.evaluate((key) => localStorage.setItem('throwaway-test-wallet', key), secret);
    await signIn(page);
    await payIn(page, 'EURC');
    check(!(await page.isVisible('#add-trustline')), 'a trustline is offered, but the wallet has one');
    const [before, cap] = [await unitsOf(page, '#balance'), await unitsOf(page, '#cap')];
    check(before > 0n && cap > 0n, `balance ${before} and cap ${cap} units: one is empty`);
    const links = page.locator('#records a');
    const earlier = (await links.count()) ? await links.first().getAttribute('href') : null;
    check((await ask(page)) === 'answered', 'expected an answer');
    const newest = page.locator(`#records .receipt:first-child[data-state="paid"] .transaction a:not([href="${earlier}"])`);
    await newest.waitFor({ timeout: 90_000 });
    await checkPricedRow(page, 'EURC');
    await fellByTotal(page, before);
    return [(await newest.getAttribute('href')).split('/').at(-1)];
  });
}

/** Wait until the page says that this many answers wait. Zero: until it says nothing. */
async function saysWaiting(page, answers) {
  const said = answers === 1 ? '1 answer waits' : `${answers} answers wait`;
  const text = new RegExp(`^${said} to be paid together: 0\\.\\d{7} ${DOLLAR} plus one network fee$`);
  const line = answers ? page.locator('#waiting', { hasText: text }) : page.locator('#waiting');
  await line.waitFor({ state: answers ? 'visible' : 'hidden', timeout: 30_000 });
}

async function shared() {
  const page = await openPage();
  const ready = await test('Start', 'The gateway pays for three answers at once', async () => {
    check(config.answers_per_payment === 3, `it pays for ${config.answers_per_payment}`);
    await signIn(page);
    await shows(page, 'balance', '5.00');
    return [await allow(page, '0.10')];
  });
  if (!ready) return;

  await test('SP-1', 'One answer waits, the page says so, and the timer pays it', async () => {
    const before = await unitsOf(page, '#balance');
    check((await ask(page)) === 'answered', 'expected an answer');
    await newestPayment(page, 1, 'waits');
    await saysWaiting(page, 1);
    const paid = await newestPayment(page, 1, 'paid');
    await saysWaiting(page, 0);
    await fellByTotal(page, before);
    return [paid];
  });

  await test('SP-2', 'Two answers wait, and the third brings one payment for all three', async () => {
    const before = await unitsOf(page, '#balance');
    for (const waiting of [1, 2]) {
      check((await ask(page)) === 'answered', 'expected an answer');
      await newestPayment(page, 1 + waiting, 'waits');
      await saysWaiting(page, waiting);
    }
    check((await ask(page)) === 'answered', 'expected an answer');
    const paid = await newestPayment(page, 4, 'paid');
    await saysWaiting(page, 0);

    const receipts = [await readReceipt(page, 1), await readReceipt(page, 2), await readReceipt(page, 3)];
    const links = await page.locator('#records .receipt:nth-child(-n+3) .transaction a')
      .evaluateAll((found) => found.map((anchor) => anchor.href));
    check(links.length === 3 && links.every((href) => href === `${EXPLORER}/tx/${paid}`),
      `the three receipts link to ${links}`);
    const fees = receipts.map((lines) => lines['Network fee']);
    check(/^0\.\d{7}$/.test(fees[0]) && fees[1] === 'on the receipt above' && fees[1] === fees[2],
      `the fees say ${fees}`);
    const total = receipts.reduce((sum, lines) => sum + parseUnits(lines['Total paid'].split(' ')[0]), 0n);
    const [call, , , , amount] = await callIn(paid);
    check(call === 'transfer_from' && amount === total, `Stellar moved ${amount}, the receipts say ${total}`);
    for (let tries = 0; (await unitsOf(page, '#balance')) !== before - total; tries += 1) {
      check(tries < 20, `the balance was ${before} units and should have fallen by ${total}`);
      await page.waitForTimeout(1000);
    }
    return [paid];
  });

  await test('SP-3', 'Another asset or a cancel removes the earlier answer from the page', async () => {
    check((await ask(page)) === 'answered', 'expected an answer');
    await payIn(page, 'XLM');
    check(!(await page.isVisible('#answer')), 'the answer stays beside another asset');
    await payIn(page, DOLLAR);
    check((await ask(page)) === 'answered', 'expected an answer');
    await page.click('#cancel');
    const cancelled = await notice(page, 'Cancelled.');
    check(!(await page.isVisible('#answer')), 'the answer stays after the cancel');
    return [cancelled];
  });
}

const suites = {
  'smart-account': async () => {
    await smartAccount(); await twoTabs(); await twoBrowsers(); await nextWallet();
  },
  'remove-midway': removeMidway,
  'late-budget': lateBudget,
  allowance,
  assets,
  'stale-price': stalePrice,
  eurc,
  shared,
};
const chosen = process.argv[2] ?? 'smart-account';
const LAYER_1 = ['allowance', 'assets', 'stale-price', 'eurc', 'shared'];
const method = LAYER_1.includes(chosen) ? 'allowance' : 'smart_account';
const ready = await test('Start', `Tests "${chosen}" with PAYMENT_METHOD=${method}`, () => {
  check(suites[chosen], `there is no such test; use one of: ${Object.keys(suites).join(', ')}`);
  check(config.payment_method === method, `the gateway runs with ${config.payment_method}`);
});
if (ready) await suites[chosen]();
await finish();
