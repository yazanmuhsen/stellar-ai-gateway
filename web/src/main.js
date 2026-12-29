// The page core: sign in, ask, prices and usage. It does not know how payment works. Granting
// and cancelling sit in permission/, chosen by the payment method the gateway reports.
import { Field } from './field.js';
import { GatewayUnreachable, call } from './gateway.js';
import { Meter, savedLimit, saveLimit, shortAmount, still } from './meter.js';
import * as allowance from './permission/allowance.js';
import { receipt } from './receipts.js';
import {
  PartlyDone, Stellar, formatUnits, parseUnits, shortAddress, unconfirmed,
} from './stellar.js';
import { connectVarial, throwawayWallet, varialWallet } from './wallets.js';

const PERMISSION_MODULES = {
  allowance: async () => allowance,
  // Fetched only when needed, because it brings the large smart-account-kit with it.
  smart_account: () => import('./permission/smartAccount.js'),
};
const REFRESH_MS = 5000;
const PAYING_REFRESH_MS = 1500; // while a payment is under way
const DAY_MS = 86_400_000;
const SESSION_KEY = 'gateway-session';
const SIGNED_OUT_KEY = 'why-signed-out'; // a sentence that the page shows after a reload
const EXPLORER = 'https://stellar.expert/explorer/testnet';
const DEFAULT_CAP = '0.10';
// The assets that have a market price: the cap that the page offers first, and what to know.
const PRICED_ASSETS = {
  EURC: {
    cap: DEFAULT_CAP,
    note: 'To pay in EURC, the wallet needs a trustline for EURC and some testnet EURC.',
  },
  XLM: {
    cap: '1.00', // the network fee of one answer alone can be 0.1 XLM
    note: 'This balance is what you can spend. Stellar keeps some XLM locked in every account, and that part is left out.',
  },
};

const $ = (id) => document.getElementById(id);

let config;
let asset; // the entry of config.assets that the user pays in
let stellar; // works on that asset
let permission;
let session = null; // { wallet, token, usage }, where usage is the gateway's last answer
let looks = 0; // how often we looked for another budget. Only the last look counts
let meter;
let field;
let models; // what the gateway says about each model, by name
let question = null; // the last one of this page: { stage, id }. See STAGES
let hasSeenPaid = false; // the newest receipt was printed, and no new question has begun
const printed = new Map(); // receipts on the page, by record: { shown, lines }

// What the gateway tells us, and when. It checks the limit and asks the model in one request, so
// nobody outside can see where the first ends: both are under way until the answer is here.
const STAGES = {
  asking: { limit: 'now', model: 'now' },
  refused: { limit: 'refused' },
  noAnswer: { limit: 'done', model: 'refused' },
  charging: { limit: 'done', model: 'done', charge: 'now' },
  waiting: { limit: 'done', model: 'done' },
  unpaid: { limit: 'done', model: 'done', charge: 'refused' },
  paid: { limit: 'done', model: 'done', charge: 'done', paid: 'done' },
};

/**
 * Say what a step did. `happened` explains it in one or two sentences, for who wants to know, and
 * has the link to the transaction.
 */
function notify(message, { problem = false, txHash, more, happened } = {}) {
  const notice = $('notice');
  notice.hidden = false;
  notice.classList.toggle('problem', problem);
  const said = document.createElement('p');
  said.textContent = message;
  notice.replaceChildren(said);
  if (txHash) more = link(`${EXPLORER}/tx/${txHash}`, 'View the transaction');
  if (happened) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'What just happened?';
    const explained = document.createElement('p');
    explained.append(happened, ...(more ? [' ', more] : []));
    details.append(summary, explained);
    notice.append(details);
  } else if (more) {
    said.append(' ', more);
  }
  notice.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
}

/** Beside the step it is about. Moving it only when needed keeps what a screen reader follows. */
function placeNotice(place) {
  if ($('notice').parentElement.id !== place) $(place).append($('notice'));
}

function link(href, text) {
  const anchor = document.createElement('a');
  Object.assign(anchor, { href, textContent: text, target: '_blank', rel: 'noreferrer' });
  return anchor;
}

/** Say first that nothing was done. Not if something changed on Stellar, or may still change. */
function nothingDone(sentence, error, wallet) {
  if (error instanceof PartlyDone) return error;
  if (!unconfirmed(permission.feeAddress(wallet))) return new Error(`${sentence} ${error.message}`);
  return new Error(
    `This step was not done. ${error.message} But an earlier step is not confirmed. It may have gone through, or still do so. Wait three minutes, and then look at the numbers on this page.`,
  );
}

/** Run a button's action with the button disabled, and show any problem in plain words. */
function onAction(id, event, action) {
  $(id).addEventListener(event, async (occurred) => {
    occurred.preventDefault();
    placeNotice(id === 'ask' ? 'ask-notice' : session ? 'notice-place' : 'hero-notice');
    const button = occurred.submitter ?? occurred.currentTarget;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await action();
    } catch (error) {
      notify(error.message, { problem: true });
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
    await refresh();
    await lookForOtherBudget();
  });
}

// Signing in

async function signIn(wallet) {
  const { network_passphrase: network } = config;
  const challenge = await call('/auth/challenge', { body: { address: wallet.address } });
  const signature = await wallet.signMessage(challenge.message, network);
  const { token } = await call('/auth/token', {
    body: { challenge_id: challenge.challenge_id, signature },
  });
  // Kept for this browser tab only, so a reload does not need another signature.
  sessionStorage.setItem(
    SESSION_KEY, JSON.stringify({ kind: wallet.kind, address: wallet.address, token }),
  );
  startSession({ wallet, token });
}

function restoreSession() {
  const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
  if (!saved) return;
  const wallet = saved.kind === 'throwaway' ? throwawayWallet() : varialWallet(saved.address);
  startSession({ wallet, token: saved.token });
}

function startSession(newSession) {
  session = newSession;
  $('address').textContent = shortAddress(session.wallet.address);
  $('address').title = session.wallet.address;
  showSnippet();
  $('connect').hidden = true;
  placeNotice('notice-place');
  $('signed-in').hidden = false;
  showSmartAccount();
  showSteps();
}

/** The code pays in the asset that the page shows. Without the header, the gateway takes dollars. */
function showSnippet() {
  const client = [
    'client = OpenAI(',
    `    base_url="${location.origin}/v1",`,
    '    api_key="sgw_...",  # your key',
    ...(isDollar() ? [] : [`    default_headers={"X-Payment-Asset": "${asset.code}"},`]),
    ')',
  ];
  $('snippet').textContent = [
    'from openai import OpenAI',
    '',
    ...client,
    'reply = client.chat.completions.create(',
    `    model="${$('model').value}",`,
    '    messages=[{"role": "user", "content": "Hello"}],',
    ')',
    'print(reply.choices[0].message.content)',
  ].join('\n');
}

/** Load the page again, so that the next wallet sees nothing of this one, also no late result. */
function signOut(reason = '') {
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.setItem(SIGNED_OUT_KEY, reason);
  session = null;
  location.reload();
}

function sayWhySignedOut() {
  const reason = sessionStorage.getItem(SIGNED_OUT_KEY);
  sessionStorage.removeItem(SIGNED_OUT_KEY);
  if (reason) notify(reason, { problem: true });
}

/** Demo mode only: create the account, allow it to hold the test dollar, and fund it. */
async function getTestFunds(wallet) {
  if (!(await stellar.accountExists(wallet.address))) {
    notify('Creating a testnet account for this wallet (1 of 3).');
    await stellar.createTestAccount(wallet.address);
  }
  if (!(await stellar.canHoldAsset(wallet.address))) {
    notify('Letting the account hold test dollars (2 of 3).');
    await stellar.addTrustline(wallet);
  }
  notify('Sending 5 test dollars (3 of 3).');
  const { tx_hash: txHash } = await call('/demo/fund', { body: { address: wallet.address } });
  notify('Added 5 test dollars.', { txHash });
}

// The smart account (Layer 2 only)

function usesSmartAccount() {
  return config.payment_method === 'smart_account';
}

function savedAccount() {
  return usesSmartAccount() ? permission.savedAccount(session.wallet.address) : undefined;
}

function askForLocalhost() {
  const address = `http://localhost:${location.port}`;
  notify('Passkeys need an address with a name, not a number. Open this page here instead:', {
    problem: true, more: link(address, address),
  });
}

function showSmartAccount() {
  const saved = savedAccount();
  $('no-account').hidden = Boolean(saved);
  $('has-account').hidden = !saved;
  if (saved) showAddress('account-address', saved.account);
}

/** Not if it is there already: somebody may be selecting it to copy it. */
function showAddress(id, account) {
  if ($(id).textContent === account) return;
  $(id).replaceChildren(link(`${EXPLORER}/contract/${account}`, account));
}

/** Is the gateway linked to a smart account that this browser does not have? */
function isElsewhere({ address, payer }) {
  return payer !== address && payer !== savedAccount()?.account;
}

/** A sentence for the user if the gateway can take money from such an account. */
function accessElsewhere() {
  const usage = session?.usage; // no session: the gateway is gone, so we cannot know
  // No expiry: its access was removed.
  if (!usage?.expires_ledger || !isElsewhere(usage)) return '';
  return ` The gateway still has access to your other smart account, ${shortAddress(usage.payer)}. Only the browser that made it can remove that access. It also ends by itself, after the days that were chosen.`;
}

/** Without the gateway, its access can still be removed for accounts made in this browser. */
async function offerRemoval(error) {
  permission = await PERMISSION_MODULES.smart_account();
  listSavedAccounts();
  if ($('saved-accounts').length === 0) {
    if (location.hostname === '127.0.0.1') return askForLocalhost();
    throw error;
  }
  showTextsFor('smart_account');
  $('gateway-gone').hidden = false;
}

function listSavedAccounts() {
  const saved = Object.entries(permission.savedAccounts());
  $('saved-accounts').replaceChildren(...saved.map(([wallet, { account, ruleId }]) => {
    const rule = ruleId ? `, rule ${ruleId}` : '';
    return new Option(`${shortAddress(account)} (wallet ${shortAddress(wallet)}${rule})`, wallet);
  }));
}

// Showing the account

async function refresh() {
  const current = session;
  if (!current) return;
  showSmartAccount(); // it may have been made in another tab
  try {
    const usage = await call(`/v1/usage?asset=${asset.code}`, { token: current.token });
    if (usage.asset !== asset.code) return; // another asset was chosen while we waited
    const saved = savedAccount();
    // The gateway tells us about the account it is linked to. If that is not the one we show,
    // ours has no budget, and its balance comes from Stellar.
    if (saved && usage.payer !== saved.account) {
      usage.balance = formatUnits(await stellar.balanceOf(saved.account));
      usage.cap_remaining = formatUnits(0n);
    }
    current.usage = usage;
    if (session === current) showUsage(usage);
  } catch (error) {
    if (session !== current) return;
    if (error.status === 401) return signOut(error.message);
    // Old numbers stay visible but faded, so they are not mistaken for current ones.
    $('meter').classList.add('stale');
    // Beside the numbers, not in the notice: there it would cover the result of a step.
    $('refresh-problem').textContent = error.message;
    $('refresh-problem').hidden = false;
  }
}

/**
 * Say if the gateway has a budget on our account that the number on the page leaves out, such as
 * one that arrived after a reload. This asks Stellar several times, so only after a step.
 */
async function lookForOtherBudget() {
  if (!session?.usage || !savedAccount()) return;
  looks += 1;
  const thisLook = looks;
  try {
    const found = await permission.hasOtherBudget({ stellar, session });
    if (thisLook === looks) $('other-budget').hidden = !found;
  } catch {
    // Not a problem of the user's step. What we knew before stays, and the next step looks again.
  }
}

function showUsage(usage) {
  $('meter').classList.remove('stale');
  $('refresh-problem').hidden = true;
  showMeter(usage);
  $('linked-elsewhere').hidden = !isElsewhere(usage);
  if (isElsewhere(usage)) showAddress('linked-account', usage.payer);
  // "In the next step" is true only as long as this smart account has no budget.
  $('before-budget').hidden = Boolean(usage.expires_ledger) && !isElsewhere(usage);
  showWaiting(usage);
  showReceipts(usage.records);
  $('no-records').hidden = usage.records.length > 0;
  followPayment(usage.records);
  showSteps();
}

/** The balance, what is left, and what was used if this browser knows the limit. */
function showMeter(usage) {
  const { units, until } = savedLimit(session.wallet.address, asset.code) ?? {};
  const left = parseUnits(usage.cap_remaining);
  const isKnown = left > 0n && units !== undefined && BigInt(units) >= left;
  $('balance').textContent = shortAmount(usage.balance);
  $('used').textContent = isKnown ? shortAmount(formatUnits(BigInt(units) - left)) : '–';
  $('granted').textContent = isKnown ? shortAmount(formatUnits(BigInt(units))) : '–';
  // Offered when a wallet runs low. The gateway refuses if it holds five or more.
  $('get-funds').hidden = !config.demo_mode || usesSmartAccount() || !isDollar()
    || parseUnits(usage.balance) >= parseUnits('1');
  meter.show(usage.cap_remaining, isKnown ? Number(units) : null);
  const period = usesSmartAccount() ? ' in any 24 hours' : ' in total';
  const day = new Date(until).toLocaleDateString([], { day: 'numeric', month: 'long' });
  $('limit-summary').textContent = isKnown
    ? `We can take up to ${shortAmount(formatUnits(BigInt(units)))} ${asset.code}${period}, until ${day}.`
    : `We can still take up to ${shortAmount(usage.cap_remaining)} ${asset.code}.`;
}

/** Print what is new. Lines that are on the page already stay as they are. */
function showReceipts(records) {
  const isFirstLook = printed.size === 0 && !question;
  const papers = records.map((record, index) => {
    const known = printed.get(record.id);
    // Of one payment for several answers, the newest receipt has the fee.
    const newest = records.findIndex(({ tx_hash: hash }) => hash === record.tx_hash);
    const feeIsAbove = Boolean(record.tx_hash) && newest < index;
    const shown = JSON.stringify([record, feeIsAbove]);
    if (known?.shown === shown) {
      if (index === 1 && known.wasNewest) known.paper.open = false;
      known.wasNewest = index === 0;
      return known.paper;
    }
    const isOpen = known ? known.paper.open : index === 0;
    const paper = receipt(record, { feeIsAbove, waits: waits(record), isOpen });
    const names = [...paper.querySelectorAll('.line, .note, .transaction')];
    if (!isFirstLook) {
      const fresh = names.filter((line) => !known?.lines.has(line.textContent));
      fresh.forEach((line, place) => {
        line.classList.add('fresh');
        line.style.setProperty('--place', place);
      });
      if (!known) paper.classList.add('feeding');
    }
    const lines = new Set(names.map((line) => line.textContent));
    printed.set(record.id, { shown, paper, lines, wasNewest: index === 0 });
    return paper;
  });
  const places = [...$('records').children];
  // Moving a paper would start its motion again, so nothing is touched if nothing changed.
  if (papers.length !== places.length || papers.some((paper, index) => paper !== places[index])) {
    $('records').replaceChildren(...papers);
  }
}

/** Follow the payment of this page's question, from what the gateway says about its record. */
function followPayment(records) {
  if (question?.stage !== 'charging' && question?.stage !== 'waiting' && question?.stage !== 'unpaid') return;
  const record = records.find(({ id }) => id === question.id);
  if (!record) return;
  if (record.state === 'paid') {
    setStage('paid');
    hasSeenPaid = true;
    placeNotice('ask-notice');
    notify(`Paid ${record.total} ${record.asset}, after the answer.`, {
      txHash: record.tx_hash,
      happened: 'The gateway added up the tokens and the network fee, and took exactly that from your limit. Stellar checked the limit before it moved the money.',
    });
    flyAmount(record);
    field.pay();
  } else if (record.state === 'unpaid') {
    if (question.stage === 'unpaid') return;
    setStage('unpaid');
    placeNotice('ask-notice');
    notify('This answer is not paid yet. Check your limit and your balance. It is collected first, before your next question.', { problem: true });
  } else if (waits(record)) {
    setStage('waiting');
  } else {
    setStage('charging');
  }
}

function setStage(stage) {
  question.stage = stage;
  $('stages').hidden = false;
  for (const item of $('stages').children) {
    const state = STAGES[stage][item.dataset.stage] ?? 'later';
    item.dataset.state = state;
    if (state === 'now') item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
}

/** The amount leaves the meter and lands on the receipt, while the tape moves by the same amount. */
function flyAmount(record) {
  const total = printed.get(record.id)?.paper.querySelector('.total');
  if (still.matches || !total || record.asset !== asset.code) return;
  const from = $('tape').getBoundingClientRect();
  const to = total.getBoundingClientRect();
  if (!to.width || !from.width) return;
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.setAttribute('aria-hidden', 'true');
  chip.textContent = `−${record.total}`;
  document.body.append(chip);
  const own = chip.getBoundingClientRect();
  const start = [from.left + from.width * 0.6 - own.width / 2, from.bottom - own.height / 2];
  const end = [to.right - own.width, to.top + (to.height - own.height) / 2];
  const at = ([x, y]) => `translate(${x}px, ${y}px)`;
  total.classList.add('landing');
  chip.animate([
    { transform: at(start), opacity: 0 },
    { transform: at(start), opacity: 1, offset: 0.15 },
    { transform: at(start), opacity: 1, offset: 0.45, easing: 'cubic-bezier(.6,0,.2,1)' },
    { transform: at(end), opacity: 1 },
  ], { duration: 1500, fill: 'both' }).finished.finally(() => {
    chip.remove();
    total.classList.remove('landing');
  });
}

/** Where the user is. Only the next thing to do stands out. */
function currentStep() {
  if (!session) return 'connect';
  if (usesSmartAccount() && !savedAccount()) return 'account';
  if (['charging'].includes(question?.stage)) return 'paid';
  if (!session.usage || parseUnits(session.usage.cap_remaining) === 0n) return 'limit';
  return hasSeenPaid ? 'paid' : 'ask';
}

function showSteps() {
  const now = currentStep();
  const usage = session?.usage;
  const hasLimit = Boolean(usage) && parseUnits(usage.cap_remaining) > 0n;
  const hasPaid = Boolean(usage?.records.some(({ state }) => state === 'paid'));
  document.body.dataset.step = now;
  const done = { connect: Boolean(session), limit: hasLimit, ask: hasPaid, paid: hasPaid };
  for (const item of $('rail').children) {
    const { step } = item.dataset;
    const isNow = step === now || (now === 'account' && step === 'limit');
    item.dataset.state = isNow ? 'now' : done[step] ? 'done' : 'later';
    if (isNow) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  $('limit').dataset.state = hasLimit ? 'done' : now === 'limit' ? 'now' : 'later';
  $('ask-step').dataset.state = hasLimit || usage?.records.length ? 'now' : 'later';
  $('limit-name').textContent = hasLimit ? 'Your limit' : 'Set your limit';
  $('limit-set').hidden = !hasLimit;
  $('meter').dataset.state = hasLimit ? 'on' : 'off';
  for (const id of ['cancel-step', 'code-step']) $(id).dataset.state = session ? 'now' : 'later';
  $('cancel').disabled ||= !session;
  if (session && !$('cancel').hasAttribute('aria-busy')) $('cancel').disabled = false;
}

/** Does this answer wait for a payment that takes several? With one each, it is being paid. */
function waits(record) {
  return config.answers_per_payment > 1 && record.state === 'answered';
}

/** How many answers wait in the chosen asset, and the sum of their AI costs. */
function showWaiting({ asset: code, waiting, records }) {
  const count = records.filter((record) => waits(record) && record.asset === code).length;
  $('waiting').hidden = count === 0;
  const answers = count === 1 ? '1 answer waits' : `${count} answers wait`;
  $('waiting').textContent = `${answers} to be paid together: ${waiting} ${code} plus one network fee`;
}

async function showModels() {
  const { data } = await call('/v1/models');
  $('model').replaceChildren(...data.map(({ id }) => new Option(id)));
  models = new Map(data.map((model) => [model.id, model]));
  showModel();
}

function showModel() {
  const { owned_by: owner, input_usd_per_million: input, output_usd_per_million: output } = models.get($('model').value);
  const simulated = document.createElement('strong');
  simulated.textContent = 'Simulated model. ';
  $('model-note').replaceChildren(
    ...(owner.includes('simulated') ? [simulated] : []),
    `$${input} in and $${output} out per million tokens, plus the network fee.`,
  );
}

// The asset to pay in

function isDollar() {
  return asset === config.assets[0];
}

/** The balance, the cap, the permission and the next question are all in the chosen asset. */
async function chooseAsset() {
  asset = config.assets.find(({ code }) => code === $('pay-in').value);
  stellar = new Stellar(config, asset);
  const { cap = DEFAULT_CAP, note = '' } = PRICED_ASSETS[asset.code] ?? {};
  for (const label of document.querySelectorAll('.asset')) label.textContent = asset.code;
  // The numbers of the asset before must not stand beside the new name.
  meter.clear();
  for (const id of ['balance', 'used', 'granted']) $(id).textContent = '–';
  $('asset-honest').textContent = asset.code === 'DUSD' ? 'DUSD: test dollar, no value.' : `Testnet ${asset.code}, no value.`;
  $('waiting').hidden = true;
  clearAnswer(); // it was paid in the asset before
  $('grant-amount').value = cap;
  $('asset-note').textContent = note;
  $('asset-note').hidden = !note;
  if (session) showSnippet();
  await offerTrustline();
}

/** EURC needs a trustline, and XLM none. For the dollar, "Get 5 test dollars" adds it. */
async function offerTrustline() {
  $('add-trustline').hidden = true;
  if (!session || isDollar() || !asset.issuer) return;
  $('add-trustline').hidden = await stellar.canHoldAsset(session.wallet.address);
}

/** The other assets in which the gateway may still take something from this wallet. */
async function openPermissions(cancelled, address) {
  const open = [];
  for (const other of config.assets.filter(({ code }) => code !== cancelled)) {
    // Asked on Stellar, not at the gateway: a cancel works without the gateway too.
    if ((await new Stellar(config, other).allowanceOf(address)) > 0n) open.push(other.code);
  }
  return open;
}

/**
 * With several assets, a cancel ends the permission in one of them. So `result`, which says that
 * the gateway can take nothing more, is shown only if Stellar says so for the other assets too.
 */
async function sayCancelled(result, cancelled, address) {
  if (!config || config.assets.length === 1) return result; // no config: the gateway is gone
  const oneClosed = `Cancelled. The gateway can take no more ${cancelled} from this wallet.`;
  let open;
  try {
    open = await openPermissions(cancelled, address);
  } catch {
    return oneClosed; // Stellar gave no answer about the others, so we say nothing about them
  }
  if (open.length === 0) return result;
  return `${oneClosed} The permission in ${open.join(' and in ')} stays open. To end it, choose that asset and cancel again.`;
}

// Buttons

const SIGNED_IN = 'Your wallet signed one message, which proves that the address is yours. No money moved.';

onAction('connect-varial', 'click', async () => {
  await signIn(await connectVarial(config.network_passphrase));
  notify('Signed in.', { happened: SIGNED_IN });
});

onAction('connect-throwaway', 'click', async () => {
  const wallet = throwawayWallet();
  // With a smart account the money goes there, and this wallet only signs in.
  if (!usesSmartAccount() && !(await stellar.canHoldAsset(wallet.address))) await getTestFunds(wallet);
  await signIn(wallet);
  const next = !usesSmartAccount() ? 'set your limit'
    : savedAccount() ? 'check your daily budget' : 'create a smart account';
  notify(`Signed in with a test wallet that lives in this browser. Next, ${next}.`, { happened: SIGNED_IN });
});

onAction('pay-in', 'change', chooseAsset);
onAction('get-funds', 'click', () => getTestFunds(session.wallet));
onAction('add-trustline', 'click', async () => {
  const { code } = asset; // read only once: another asset can be chosen while we wait
  notify('Waiting for your wallet and for Stellar.');
  await stellar.addTrustline(session.wallet);
  notify(`This wallet can now hold ${code}.`);
  await offerTrustline();
});
onAction('sign-out', 'click', async () => signOut());

// What the notice says is about the account that was chosen before.
$('saved-accounts').addEventListener('change', () => { $('notice').hidden = true; });

onAction('create-account', 'click', async () => {
  try {
    const txHash = await permission.createAccount({ stellar, wallet: session.wallet, say: notify });
    showSmartAccount();
    notify('Your smart account is ready. Next, add money to it.', { txHash });
  } catch (error) {
    throw nothingDone('No smart account was created.', error, session.wallet);
  }
});

onAction('add-test-money', 'click', async () => {
  notify('Sending 5 test dollars to your smart account.');
  const { tx_hash: txHash } = await call('/demo/fund', { body: { address: savedAccount().account } });
  notify('Added 5 test dollars. Next, set a daily budget.', { txHash });
});

onAction('add-money', 'submit', async () => {
  const units = parseUnits($('add-amount').value);
  if (units === 0n) throw new Error('Enter an amount above zero.');
  notify('Waiting for your wallet and for Stellar.');
  const txHash = await stellar.transfer(session.wallet, savedAccount().account, units);
  notify('Moved to your smart account. Next, set a daily budget.', { txHash });
});

onAction('remove-access', 'submit', async () => {
  const address = $('saved-accounts').value;
  const { config: savedConfig } = permission.savedAccount(address);
  await removeAccess(new Stellar(savedConfig), { address });
  listSavedAccounts();
  $('saved-accounts').value = address;
});

onAction('grant', 'submit', async () => {
  // Read only once: the box can be changed while we wait.
  const amount = $('grant-amount').value.trim();
  const { code } = asset;
  const days = Number($('grant-days').value);
  const { address } = session.wallet;
  const units = parseUnits(amount);
  if (units === 0n) throw new Error(`Enter an amount above zero, or use ${$('cancel').innerText.trim()}.`);
  const elsewhere = accessElsewhere(); // before this budget takes its place at the gateway
  notify('Waiting for your wallet and for Stellar.');
  try {
    const txHash = await permission.grant({
      stellar,
      wallet: session.wallet,
      units,
      days,
      token: session.token,
      say: notify,
    });
    $('other-budget').hidden = true; // the new budget took the place of all others
    saveLimit(address, code, { units: units.toString(), until: Date.now() + days * DAY_MS });
    openLimit(false);
    hasSeenPaid = false;
    const period = usesSmartAccount() ? ' in any 24 hours' : '';
    notify(`Allowed up to ${shortAmount(amount)} ${code}${period}.${elsewhere}`, {
      txHash,
      happened: 'You told Stellar the most this gateway may take. No money moved, and your money stays with you.',
    });
  } catch (error) {
    throw nothingDone('Nothing was granted.', error, session.wallet);
  }
});

onAction('cancel', 'click', () => removeAccess(stellar, session.wallet));

async function removeAccess(network, wallet) {
  const cancelled = asset?.code; // read only once: another asset can be chosen while we wait
  clearAnswer();
  notify('Waiting for your wallet and for Stellar.');
  try {
    const { result, ...details } = await permission.cancel({ stellar: network, wallet, say: notify });
    if (!details.problem) $('other-budget').hidden = true; // it found and removed them all
    const said = await sayCancelled(result, cancelled, wallet.address);
    notify(`${said}${accessElsewhere()}`, details);
  } catch (error) {
    throw nothingDone('Not cancelled. Try again.', error, wallet);
  }
}

/**
 * The answer to the question before must not stand under a refusal of the next one, beside
 * another asset, or under the notice that the permission has ended.
 */
function clearAnswer() {
  $('reply').hidden = true;
  $('answer').hidden = true;
  $('answer').textContent = '';
  $('stages').hidden = true;
}

onAction('ask', 'submit', async () => {
  const asked = $('question').value;
  clearAnswer();
  $('notice').hidden = true;
  hasSeenPaid = false;
  openLimit(false);
  const thisQuestion = { stage: 'asking' };
  question = thisQuestion;
  setStage('asking');
  $('asked').textContent = asked;
  $('reply').hidden = false;
  let reply;
  try {
    reply = await call('/v1/chat/completions', {
      token: session.token,
      asset: asset.code,
      body: { model: $('model').value, messages: [{ role: 'user', content: asked }] },
    });
  } catch (error) {
    if (question === thisQuestion) {
      $('reply').hidden = true;
      if (error.status === 402) setStage('refused');
      else if (error.code === 'provider_error') setStage('noAnswer');
      else $('stages').hidden = true;
    }
    throw error;
  }
  question.id = reply.id;
  if (!$('stages').hidden) setStage('charging');
  // textContent, never innerHTML: a model's answer must not be able to run code here.
  $('answer').textContent = reply.choices[0].message.content;
  $('answer').hidden = false;
  $('reply').hidden = false;
  showSteps();
  watchPayment();
});

/** Look more often until this payment is done. The usual refresh goes on after that. */
async function watchPayment() {
  const watched = question;
  for (let tries = 0; tries < 40 && question === watched && watched.stage === 'charging'; tries += 1) {
    await new Promise((resolve) => { setTimeout(resolve, PAYING_REFRESH_MS); });
    await refresh();
  }
}

$('question').addEventListener('input', () => {
  hasSeenPaid = false;
  showSteps();
});
$('question').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) $('ask').requestSubmit();
});
$('model').addEventListener('change', () => {
  showModel();
  if (session) showSnippet();
});

function openLimit(isOpen) {
  $('limit').classList.toggle('open', isOpen);
  $('change-limit').setAttribute('aria-expanded', isOpen);
  $('change-limit').textContent = isOpen ? 'Close' : 'Change limit';
}
$('change-limit').addEventListener('click', () => openLimit(!$('limit').classList.contains('open')));

onAction('copy-address', 'click', async () => {
  await navigator.clipboard.writeText(session.wallet.address);
  notify('Copied the address of your wallet.');
});

onAction('copy-token', 'click', async () => {
  await navigator.clipboard.writeText(session.token);
  notify('Copied. Treat it like a password: it can spend up to each cap that you allowed.');
});

function showTextsFor(method) {
  for (const element of document.querySelectorAll('[data-method]')) {
    element.hidden = element.dataset.method !== method;
  }
}

async function start() {
  meter = new Meter($('cap'), $('tape'));
  field = new Field($('field'), still);
  showSteps();
  sayWhySignedOut();
  try {
    config = await call('/config');
  } catch (error) {
    if (error instanceof GatewayUnreachable) return offerRemoval(error);
    throw error;
  }
  showTextsFor(config.payment_method);
  if (usesSmartAccount() && location.hostname === '127.0.0.1') return askForLocalhost();
  permission = await PERMISSION_MODULES[config.payment_method]();
  $('pay-in').replaceChildren(...config.assets.map(({ code }) => new Option(code)));
  $('pay-in-label').hidden = config.assets.length === 1;
  await chooseAsset();
  $('connect-throwaway').hidden = !config.demo_mode;
  $('throwaway-note').hidden = !config.demo_mode;
  $('add-test-money').hidden = !config.demo_mode;
  $('add-money').hidden = config.demo_mode;
  await showModels();
  $('connect').hidden = false;
  restoreSession();
  await refresh();
  setInterval(refresh, REFRESH_MS);
  await lookForOtherBudget();
}

start().catch((error) => notify(error.message, { problem: true }));
