# Decisions

Made while building Layer 1, 26 December 2026. ARCH is `ARCHITECTURE.md`, DEV is `DEVELOPER_REQUIREMENTS.md`.

## Where the documents disagree

ARCH won each time.

| Topic | Other document | What we built, from ARCH |
|---|---|---|
| Who receives payments | DEV 6.2 and 9 (until 28 December): the gateway's own address, one key for everything | A separate address. Its secret is in `data/receiver.json`, which gateway code never opens |
| Highest network fee | DEV leaves the number open | 0.1 XLM. We absorb the rest |
| Where price code lives | DEV 13: `payments/prices.py` | `gateway/rates.py`, beside billing |
| Payment interface | DEV 3 has no way to say "this would fail" | `PaymentRefused` added |
| `/config` | DEV 4.3 has no receiving address | `receiver_address` added |
| Known "no permission" errors (6 and 13) | DEV: only says `status` returns zeros | Read as zero. Any other error means "cannot read", so the request is refused |
| Archived contract data | DEV does not say | No separate repair transaction. Stellar does it inside the payment |

DEV 6.2 also said that the gateway account needs a trustline. A testnet run showed it does not, because it only moves money between two others. Only the user and the receiving account get one.

## Choices made while building

| Decision | Reason |
|---|---|
| After a payment is signed, only the ledger or its expiry decides the outcome. The reply to "send" decides nothing | A lost reply, or an error on a repeated send, can hide a payment that worked. The cost is that a payment that really was rejected blocks the wallet for about a minute before it is retried |
| "Not found" does not count as expired if Stellar's server no longer keeps every ledger since the payment was signed (it keeps about seven days) | Otherwise, a gateway switched off for over a week could charge twice. That wallet stays blocked until someone checks by hand |
| The payment runs in its own thread, started as the answer is returned | It happens even if the app disconnects. It may begin a few milliseconds before the app has the whole answer |
| Requests per wallet run one at a time, and the wallet stays locked until its payment finishes | This is what limits unpaid answers to one |
| Three requests of one wallet may wait. The next one gets 429 at once | Each waiting request keeps a thread busy, and all wallets share 40. 45 questions at once from one wallet stopped the gateway for everybody for 14 seconds |
| A refusal for too little money names the paying account by its first and last four characters | With a smart account, the message spoke of the wallet, which was not empty. The account that pays was |
| On expiry, the log names the first reason that Stellar gave for refusing the payment | A payment that is sent again after its expiry is refused as too late, which would hide the real reason, such as no XLM for the fee |
| The payment offers up to 10,000 stroops to enter a ledger, on top of the resource fee | In a quiet ledger, 100 is enough. But on 28 December, from 15:52 to 16:18 UTC, every testnet ledger was full. We found no transaction that got in with less than 1,000. Most that got in offered exactly 1,000, and two payments of ours that offered the same never did. Offers of 10,000 or more got in every time. Stellar takes only the lowest offer that got in, and the rest of ours comes back as credit (FR-11) |
| The page asks for a signature once per browser tab, and keeps the token in that tab's session storage | A reload does not need another signature. Closing the tab forgets the token |
| The last message must have the role `user` | Claude Haiku 5.5 rejects anything else. A clear 400 is better than a failed model call |
| Real model calls are never retried automatically | A retry could cost us twice for one answer |
| `/config` also gives the Friendbot address | The page needs it to fund a throwaway wallet |
| Sign-in refusals use the code `invalid_token` | DEV 4.5 lists no other code for it |
| `.env` is the only source of our settings. The libraries still read the variables for a proxy from the shell | A key exported in someone's shell cannot switch on a paid model by surprise |
| The addresses of the AI companies are fixed in the code. The gateway ignores the shell's `OPENAI_...` and `ANTHROPIC_...` variables | The companies' libraries would take an address, headers or a key from them, and send questions and our key somewhere else |
| The log level of the companies' libraries is always WARNING | `OPENAI_LOG=debug` or `ANTHROPIC_LOG=debug` in the shell would put every question in the log |
| An AI company's answer that is not JSON gives 502, a failed record and no charge | It is a fault of the company like any other. It has no token counts, so nothing can be charged |
| `expires_ledger` is always null in Layer 1 | The token interface has no call that returns it |
| `requirements.txt` pins indirect packages too | A fresh clone gets exactly what we tested |
| Python code is formatted with ruff at 100 columns, set in `ruff.toml` since `998e952`. Ruff is not a project dependency | Consistent style without another package |
| When Stellar's server is too busy to run a simulation (error -32004), our programs and the page ask again, for about 15 seconds at most. No other error from it is treated this way | That simulation did not run, and a simulation changes nothing, so asking again is safe. After other errors that is not certain |
| A payment that is not on the ledger yet is sent again every five seconds. So is everything that the demonstration, the test money and the page send | A busy server can refuse a transaction or lose it, and the SDK sends only once. It stays the same transaction with the same sequence number, so it can enter the ledger only once |
| Setup asks Friendbot up to four times, and looks for the account before each new try | A request that timed out may have worked, and Friendbot refuses to fund an account twice |
| The demo prints a step such as "Cancelled" only after Stellar has confirmed it | Printed earlier, the line would stay on the screen when the step fails, and would be false |
| `--prove-cap` accepts only the token contract's own error 9, read from the payment it sent | A payment can also fail for another reason, such as an approval that names another amount. Such a failure says nothing about the cap |
| `--prove-cancelled` also requires the allowance to be 0 | If a little is left, an ordinary payment is refused with error 9 too, but access is still open |
| The proofs that send a payment first wait for the payments that the gateway had sent when it was stopped | Such a payment changed the cap during the proof, or took the sequence number of the proof's own payment. In 2 of 8 tries `--prove-cap` then stopped and blamed Stellar |
| Only one start works in a folder. `demo.py` holds `data/demo.lock` as long as it runs. The gateway, and before it the step that makes the accounts, hold `data/gateway.lock` | Two gateways charged one answer twice, and two set-ups broke each other's files. Two locks, because the programs that `demo.py` starts can go on after a `kill -9` of it. The system frees a lock when its process ends |
| After an update from a version before commit `bc6a71e`, stop the old gateway before you start the new one | The old one does not know the lock. With another `PORT`, both would run on one database |
| A `data/` that an older version made keeps its old rights until you run `chmod 700 data` (Linux, macOS). A new one is closed to other users from the start | Until then, other users of the computer can read the wallets, amounts and times in the database |
| Only `demo.py` reacts to Ctrl+C, `kill` and a closed window. The programs it starts run in a session of their own | One line instead of several tracebacks, and no gateway stays behind. Windows has no sessions, so there each program reacts by itself |
| After Ctrl+C, installation and account set-up end at once. The gateway gets ten seconds | Every set-up step can be repeated. The gateway may be in the middle of an answer, and open payments are finished at the next start |
| `.venv` is made again only if it has no whole pip, which the file `INSTALLER` shows, or if its Python does not start or is older than 3.11. After an interrupted installation, pip gets `--ignore-installed` | A `.venv` that works may be the user's own. pip takes a half-unpacked package for an installed one |
| A `.venv` that is a link or a file is never made again. `demo.py` stops and asks to remove it | Making it again would empty the folder that the link leads to, which can be anywhere on the computer |
| The set-up asks Stellar whether the customer has money, not whether it just made the trustline | An interruption between the two left the customer without money in every later run |
| Key files and `.env` are written to a second file, which then replaces the first. The new file is closed to other users from the start | We can be stopped at any moment |
| The start stops if our clock is more than 30 seconds behind the latest ledger. A clock that is ahead is accepted | A payment is valid for 60 seconds by our clock. A ledger cannot come from the future, but a server that lags makes a right clock look fast |
| `localhost` is added to `no_proxy` only if a proxy variable is set | Otherwise Python would stop using the proxy in the settings of macOS or Windows |
| `build_app(settings, server, folder)` in `gateway/main.py` puts the parts together | A test can start a whole gateway without a network |
| The workflow on GitHub, `.github/workflows/tests.yml`, runs only the test command, `python demo.py --test`, and the two lint commands, `ruff format --check .` and `ruff check .`. It builds, deploys and publishes nothing, has no secret and does not reach testnet | The second review found that nothing ran the tests on Windows or macOS. REQUIREMENTS section 6 has the non-goal "a CI pipeline beyond the test command": we read it as allowing a workflow that runs that command on the three systems, with the format check of AGENTS.md, rule 8 |

No Stellar skill or MCP server was connected to the build session. Contract calls were checked against the Markdown pages of [developers.stellar.org](https://developers.stellar.org/docs/tokens/token-interface), the installed SDK source, and a throwaway testnet script.

## How the work after Layer 1 was organised

Made on 28 December 2026. [PLAN.md](PLAN.md) has the steps and the times.

| Decision | Reason |
|---|---|
| The lead briefs each engineer, the quality manager, the release manager and the independent reviewer directly. The plan had managers with their own workers | In this session an agent cannot start another agent. The roles and the checks are the same |
| The verified Layer 1 is marked by the branch `layer1-verified`, not by a tag | This session's access to GitHub accepts branches and refuses tags |
| `python3 demo.py` still shows Layer 1. `--smart-account` shows Layer 2 | Layer 1 works with any wallet and is the fallback (ARCH 10). An `.env` made before Layer 2 keeps working |
| Transactions were looked up through Stellar's RPC server (`getTransaction`) | This session cannot reach stellar.expert or Horizon. The RPC server keeps transactions for about seven days |
| Layer 2 was run only with the demo model | The Anthropic key is on the founders' computer and was not copied to this session. The code that calls a model is the same in both layers |
| The scores of our own reviews before submission are reported to the founders and are not published in the repository. What each review found, and what was corrected, stays in [PLAN.md](PLAN.md). Decided on 29 December 2026; the scores of the first review were in PLAN.md until then, and stay in Git's history | A reader could take published scores of a self-assessment as an attempt to influence the evaluation |

No Stellar skill or MCP server was connected here either. On-chain calls were checked against OpenZeppelin's source at v0.8.0, the source of smart-account-kit 0.11.1 and of the installed SDKs, Stellar's documentation, and transactions on testnet.

## Layer 2

Made on 28 December 2026. "The account" is the user's smart account.

| Decision | Reason |
|---|---|
| `SmartAccountPayment` extends `AllowancePayment` and replaces two steps: reading the permission and preparing the transaction | Sending, waiting and the crash rules are the same code in both layers, and Layer 2 needed no change in `allowance.py` |
| A payment is simulated twice, without and with the account's signature | The first simulation does not run the account's checks. It accepts a payment over the budget, and reports a much lower fee |
| The gateway does not look at why the account refused a payment | The number (such as 3221) is only in the diagnostic details. The next request reads the cap again and explains it |
| A wallet with no linked account has balance 0 and cap 0 | The user gets a 402 that says what to do, not a server error |
| The program hash is checked before anything else when linking | Another program could give any answer to the other questions |
| A rule must have exactly the two policies in `/config`: the daily budget and the recipient limit | An unknown policy could block a payment we already earned. Without one of ours, a limit we promise the user would be missing |
| A rule is linked only if its budget counts 17,280 ledgers, about 24 hours | We call it a daily budget. A rule with 24 ledgers would allow the whole budget again every two minutes |
| The code in the rule's name is used up in the same database step that saves the link | It can only work once. Linking again replaces the earlier link, so a user can recover after removing a rule |
| Refused links use the code `invalid_request`, and the message names the field | DEV 4.5 lists no other code for it |
| `demo.py --smart-account` starts the gateway with `--payment-method smart_account` | `.env` stays the source of settings, and the demonstration does not rewrite it |
| The scripted demonstration signs as the account's owner with a software key in place of a passkey | A script cannot press a fingerprint reader. The page uses a real passkey. DEV 10.4 planned no Layer 2 script at first; the founders changed that |
| The demonstration makes a new smart account each time | Every run starts from the same state and shows every step |
| `--prove-cap` and `--prove-recipient` borrow the resource settings and the approval's one-time number from an allowed payment | A payment that the account refuses would stop at simulation. This way it reaches the network and fails there, where anyone can look it up |
| `--prove-cancelled` accepts only "no such rule" and "expired, or for another token" as proof. The account gives the last two the same number, 3002 | A used-up budget also refuses payments, but access would still be open |

**Known limits.** The program hash, the budget's period and the list of allowed recipients are checked only when linking.
- The owner can replace the account's program later. Stellar still protects the owner's money, but such a program could make payments fail or cost the gateway more in network fees.
- The owner can also change the list later. Without our address on it, Stellar refuses our payments, as it does after a cancel.
- If the owner takes the recipient limit off the rule, payments go on, and neither the gateway nor the page notices. Whoever stole the gateway's key could then send the rest of the daily budget anywhere. We tried this on testnet. More than the budget was still refused.
- Someone who is tricked into signing a rule that carries another person's code pays for that person's questions, up to the budget. The money can go only to our receiving address.

### The recipient limit (FR-16)

The gateway's rule can pay only `RECEIVER_ADDRESS`. A small policy contract from OpenZeppelin checks this on Stellar. We deployed it once, unchanged, and every copy of this project uses the same one.

| | |
|---|---|
| Contract | [`CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS`](https://stellar.expert/explorer/testnet/contract/CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS) on testnet |
| Program hash | `656aeb159a229521ea1aee731bae2ae4dfdaeea51a0896ce85dde9d627082b91` |
| Source | OpenZeppelin's [`recipient-guard-policy`](https://github.com/OpenZeppelin/stellar-contracts/tree/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/examples/multisig-smart-account/recipient-guard-policy) example, at commit `bb10b0a51dd331e6cacb6adf7bf87b706e413a12` |
| Built with | Rust 1.101.0 and Stellar CLI 30.0.1 |
| Deployed | By us on 28 December 2026, with a throwaway testnet key ([transaction](https://stellar.expert/explorer/testnet/tx/c9db89a5ad0cc2230955925162157eb62a29d30183dc5b1f9708eee75f1f9cf5)) |
| Stays on testnet until | Ledger 9,598,708, about 26 June 2027. That is the longest testnet allows. A testnet reset would remove it earlier |

To build the same program again:

```
git clone https://github.com/OpenZeppelin/stellar-contracts
cd stellar-contracts
git checkout bb10b0a51dd331e6cacb6adf7bf87b706e413a12
rustup toolchain install 1.101.0 --profile minimal --target wasm32v1-none
rustup override set 1.101.0
stellar contract build --locked --optimize=true --package multisig-recipient-guard-policy-example
stellar contract info hash --contract-id CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS --network testnet
```

The build prints the hash of the file it made. The last command prints the hash on testnet. Both must match the table. The Rust and CLI versions are written into the program, so another version gives another hash. We tested these commands on Linux only.

| Decision | Reason |
|---|---|
| The rule allows `RECEIVER_ADDRESS`, not the gateway's address as DEV 6.3 first said | Whoever steals the gateway's key could otherwise pay the money to the gateway and send it on (ARCH 7) |
| One contract serves everyone | Nobody controls it and nobody can change it. It keeps a separate list for each account and rule. A fresh clone needs neither Rust nor the Stellar CLI |
| There is no setting to switch the limit off, so `/config` always names the contract. DEV 4.3 allowed null at first | Nobody needs one. Layer 1 does not use the contract, and an empty `RECIPIENT_POLICY=` in an older `.env` means ours |
| Linking also reads the rule's list of recipients | The contract's address does not say whom the rule may pay |
| `--prove-recipient` accepts only the policy's own error, 3245 | The gateway's account cannot hold the test dollar, so this payment would fail without the limit too, with another error |

**What it costs.** Network fees in stroops, measured side by side on testnet on 28 December 2026. In brackets is the most Stellar could have taken.

| Step | Daily budget only | With the recipient limit |
|---|---|---|
| Adding the rule. The gateway does not pay this | 537,590 (621,194) | 630,881 (727,625) |
| First payment from a new account | 648,976 (750,261) | 854,514 (986,501) |
| First payment under a new rule, same account | 416,094 (482,448) | 522,829 (605,065) |
| Every later payment | 69,119 (83,423) | 70,826 (85,258) |

We offered 1,000 stroops to enter a ledger then. With 10,000, the numbers in brackets are 9,000 higher.

We charge the number in brackets, but never more than 1,000,000 stroops (0.1 XLM). What Stellar did not take comes back as credit (FR-11). Nearly all of a first payment is rent for storage, and testnet's price for that was rising: by 3.6% in the 90 minutes we watched it. At 17:33 UTC that day, a first payment from a new account cost 913,819 (1,063,701). If Stellar takes more than 0.1 XLM, we absorb the rest.

"Under a new rule" means that the budget was changed while the old rule was still there. We measured that again at 18:51 UTC: 546,031 (640,746). After **Remove access**, the first payment under the next rule costs as much as one from a new account. At 18:50 UTC, both cost 896,945 (1,044,299).

**Known limit.** The policy is new. It is in OpenZeppelin's release candidate v0.9.0-rc.1, but not yet in a full release or in a published audit.

## Layer 2, the page

Made on 28 December 2026. "The kit" is smart-account-kit 0.11.1.

| Decision | Reason |
|---|---|
| The smart account code is a separate file, loaded only with `PAYMENT_METHOD=smart_account` or when the gateway does not answer | The kit adds 202 KB. The Layer 1 page grew by 3 KB |
| `index.html` holds the words for both methods, marked with `data-method`. The script shows one set | The two texts sit side by side, and `main.js` does not have to build sentences |
| A new budget is added and linked first. Then the earlier rules are removed, with one more passkey approval | Declining the first approval changes nothing. For a few seconds both budgets are open |
| The page finds the gateway's rules by reading the account on Stellar, not from the rule number it saved | It also finds a rule whose confirmation the browser never saw, so no forgotten budget stays open |
| The kit's online index is switched off | We know our own accounts, so removing access does not depend on another company |
| The kit prepares the new account and each change of its rules, and collects the passkey's signature. The page then puts them into a transaction of its own and sends that | The kit offers only the minimum fee of 100 stroops, for which it has no setting, and sends once. The passkey signs the call, its one-time number and an expiry, not the transaction around them |
| Each server object of the SDK and of the kit that the page can reach is made to ask again by itself while Stellar is busy. Connecting and preparing a new account, for which the kit makes its own server, are repeated as a whole | The kit has no setting for this. With a third of the simulations refused, "Remove access" worked in 4 of 90 tries |
| The page's transactions are valid for 180 seconds. After sending one, the page waits up to 60 seconds | A person needs time to read the wallet's window and to type a password |
| If a step is still not on the ledger then, the page says that it is not confirmed. It asks to wait three minutes and to look at the numbers before trying again | The transaction can still arrive until its 180 seconds are over, so "nothing was granted" could be false |
| Before "Remove access" says that there was nothing to remove, it waits until the last transaction of this browser is on the ledger or can no longer enter one. The page writes the hash down before it sends, so a reload does not lose it. The ledger's clock decides, not the computer's | It can be an "Allow" that is still on its way. The budget would then open seconds after the page had said that there is none |
| The passkey's approval of a change is valid for 36 ledgers (180 seconds), like the transaction that carries it. The kit's default is an hour | Whoever has seen a transaction that never arrived could use the approval in one of their own. That could open a budget after the page had said that there is none |
| Until an account is linked, the page reads its balance from Stellar and shows a budget of 0. After signing in and after each step it looks on Stellar for the gateway's rules on our account. If one is open that the number leaves out, the page says so | The gateway knows only the rule it is linked to. A rule can be open without a link, for example after a reload in the middle of "Allow". We do not look every five seconds, because it takes several simulations |
| A browser keeps one smart account for each wallet and never replaces it. The page looks for it when the button is pressed, and again just before it saves a new one | Only the browser that made an account can remove the gateway's access to it. A second tab once replaced the first tab's account. Nobody could close that budget any more |
| "Cancelled" is said only after Stellar confirmed the removal, and only about the account or wallet that was used. In Layer 2 a rule was then removed. In Layer 1 the allowance was set to 0, and Stellar confirms that also for a wallet that never had one: "Cancelled" then means that nothing is open now, not that something was. If the gateway is linked to an account of another browser, the page names it | The page once said "The gateway can take nothing more" while the gateway was paid from the other account |
| With a smart account, the throwaway wallet gets no money | It only signs in. The money goes to the smart account |
| In both layers, "cannot be reached" stands beside the numbers, not in the notice | In the notice it covered the message that access was removed, which works without the gateway |
| Signing out loads the page again | A step that was still running showed its result to the next wallet, and the question and the answer stayed on the page |
| "Nothing was granted" is not said while an earlier step of this browser is not confirmed | That step can open a budget seconds later |
| `tests/browser` drives a real Chrome with Chrome's own simulated passkey device | It signs like a real one, and Stellar checks the signature. "Declining" means the device reports that it did not recognise its user |

**Known limits.**
- An account can be managed only in the browser that made it. Any other browser shows its address and says so. It can make an account of its own; then each browser removes the access to its own account.
- The gateway remembers one smart account for each wallet, the one that got a budget last. If an earlier account still has its budget, the page says so once, when the new budget is allowed. After that, only the browser that made the earlier account says so, after signing in and after each step there.
- A second browser can go on naming an access that the first one has removed, or whose days are over. The gateway can take nothing through it any more.
- Before each change, the kit looks up the transaction that created the account. Stellar's RPC server keeps it for about seven days. After that the kit asks Stellar's Horizon server. We tested that only with a simulated answer.
- The page cannot move money back out of the smart account. The documents do not ask for it.
- When testnet is busy, a step on the page can take a minute or longer, and may then have to be repeated. "Remove access" can take three minutes more. The page offers up to 10,000 stroops, like our own programs. Transactions that offer more go first.
- If the creation of an account is not confirmed in time, the page never shows that account, even if it arrives later. Trying again makes a second passkey and a second account. The first one is empty, and nothing uses it.
- The page looks for rules with numbers up to 500, and each new budget takes the next number. After more than 500 budgets, "Remove access" fails and says that it did not find every rule.
- If two tabs of a browser send a step at the same moment, only one of the two can enter the ledger. The other tab still waits a minute, and then says that its step is not confirmed.
- A notice can become out of date when another tab changes something. The numbers follow within five seconds.
- After a new `GATEWAY_SECRET`, the page does not find the rules of the old key, and "Remove access" does not remove them. They can only pay our receiving address, up to their budget, until their days are over.
- Each new budget starts a new 24 hours. Whoever allows a budget again on the same day can therefore pay more than one budget that day.
- The page believes the Stellar server it asks. If that server answered from an older state, the page could say that there is nothing to remove. In 264 questions to the public server, this never happened.
- On testnet, Stellar keeps the account's own entry for about seven days from the day the account was made, even if it is used. It keeps the rule and the balance for about 30 days after their last use. Then it archives them; they are not lost. The next transaction that needs them restores them first and pays for that, if it was simulated before, as all of ours are ([state archival](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival#contract-data-automatic-restoration)). We read these times on testnet. We have not tested the restoring.

## Layer 3

Made on 28 December 2026. Layer 3 was built on the branch `layer3`, and is on `main` since 29 December, 01:02 UTC. A tester who wrote none of the code tested it at `4952b6e` on 28 and 29 December ([TEST_CASES.md](../../requirements/TEST_CASES.md#11-run-log)). Three decisions of 29 December [change three rows of this table](#layer-3-three-decisions-after-the-independent-test). The prices are Reflector's and RedStone's, not ours.

| Decision | Reason |
|---|---|
| Layer 3 was started on 28 December | Its condition was the risk test D1 (DEV 12): the price feeds on testnet must be updating. At 22:03 UTC both gave fresh prices |
| Layer 2 stays with the dollar. EURC and XLM can be paid only with `PAYMENT_METHOD=allowance` | The page's code for budgets removes every other rule of the gateway, so a budget in XLM would close the one in dollars. Changing that would mean repeating the tests with passkeys. DEV 6.4 asked for a rule per asset. It is not built |
| The age of a price is measured by this computer's clock, not by the ledger's | If the server that we ask were stuck, its ledger time would stand still together with its prices, and an old price would look new. The gateway does not start with a slow clock, and a fast one only makes prices look older |
| Prices are not cached | A read took 0.06 to 0.15 seconds |
| RedStone checks only XLM, and only when XLM is the asset that pays. **Changed on 29 December:** every XLM price that is used is compared, see below | RedStone's adapter on testnet has no price for EURC. For EURC and the dollar, the XLM price converts only the network fee. RedStone's own price is never charged |
| The two XLM prices may differ by 2% of the lower one | FR-21 does not say 2% of what. Of the lower price is the stricter reading |
| The price is fixed when a request is accepted and saved with the answer. At the charge it is read again, and the saved one is used if the feed fails then | Before, the price was asked only after the model had answered. A price that had turned stale by then would have lost the answer with a 503. The founders chose the earlier price for this case (ARCH 3.5), and it also holds after a restart |
| A payment in dollars never waits for a feed (**since 29 December it asks none,** see below). Prices are asked through a client of their own, with a limit of 2 seconds and no second try | In dollars only the small network fee needs a price, and the fixed XLM price of `config/prices.json` can take its place. A user is waiting |
| If no feed answers when the gateway starts, it offers only the dollar until the next start | `OracleRates` asks Reflector at the start how to read its prices. Without that answer there is no price that is safe to charge with |
| `FixedRates` refuses EURC and XLM | It would call every asset one dollar |
| `/v1/usage?asset=` gives balance, cap and unpaid amount in one asset, and its records list all assets | A permission belongs to one asset. The history of a wallet is one list, and the page shows it in one table |
| `python3 demo.py` pays one answer in XLM, after two in DUSD, and prints the price used and its time. Without a price it says so and goes on | The one command should show Layer 3, and a feed that is late must not end the demonstration |
| That step allows 0.5 XLM | One answer needs a limit of about 0.11 XLM, nearly all of it for the highest possible network fee of 0.1 XLM |
| The demo's cancel always closes both permissions, in dollars and in XLM | A permission in XLM from an earlier run can still be open. XLM's contract has one address on a network, so the cancel needs no gateway to name it |
| On the page, the cap offered first for XLM is 1.00 | The network fee of one answer alone can be 0.1 XLM, so the 0.10 offered for the dollar would not cover one question |
| EURC is not in the demo | Nobody gives EURC to a script. Testnet's pool for it is tiny: 0.10 EURC cost 43.8 XLM ([ba66e4c6…](https://stellar.expert/explorer/testnet/tx/ba66e4c6199f1cfde22cc9312521a83495daf69a2c362018315a87e6dee2f10d)), and each purchase makes the next one dearer. Swapping currencies is a non-goal |

### Layer 3: three decisions after the independent test

The lead made these on 29 December 2026, 00:15 UTC, after the sixth round of tests (tester H, at `4952b6e`). They are built: the first two in `a3eea5b`, the third in `971e26f`, and four texts in `7890e10`. The engineer tested them (382 automated tests, one answer each in DUSD and XLM on testnet, four browser suites); [STATUS.md](STATUS.md#layer-3) says what was run and what was not. An independent tester repeated them at `489404d` on 29 December, 00:27 to 00:40 UTC (seventh round): 20 of 20 rows passed, H-13 among them, without a payment in EURC. The merge into `main` followed on 29 December, 01:02 UTC.

| Decision | Reason |
|---|---|
| Dollars (USDC and DUSD) always use the fixed XLM price of `config/prices.json` for the network fee, as before Layer 3, and ask no feed | The tester showed that a wrong XLM price at one feed set the fee of a dollar payment unchecked: with Reflector's price five times too high, 11,966 units were taken where about 1,175 were due (H-13). A slow feed cost each dollar request 2 seconds (H-10). And Layers 1 and 2 must behave as before Layer 3 (FR-18c) |
| Every XLM price that is used is compared with RedStone, also when it only converts the network fee of a EURC payment | One wrong feed must not set the price of XLM. Before, the comparison ran only when XLM was the asset that paid |
| At the charge the new price is used only if neither the asset's price nor the XLM price is more than 5% away from the one saved when the request was accepted; otherwise the saved price is used, as when the feed fails. 5% is counted as a part of the lower of the two prices. A debt collected later uses its saved price if the market moved more. | EURC has one feed, and one wrong price at the charge could otherwise take up to the wallet's whole cap. The refusal text promises "up to …, with 5% added in case the price moves" |
| The two prices are compared one by one, and their joint effect on the fee of a EURC payment is not compared a third time. Known limit: for EURC the network fee part can be up to 10.25% above the accepted one, when XLM rises and EURC falls by 5% each. The total passes the stated highest cost only if the fee is near its maximum of 0.1 XLM. | The lead accepted this rather than a third comparison: the rule is simpler, and the user's own cap on the token contract still bounds every payment |

What stays as it is: EURC has a single price source, Reflector. RedStone's testnet adapter has no price for EURC, so nothing compares it.

## Where the documents are

Decided by the lead on 29 December 2026.

| Decision | Reason |
|---|---|
| `PLAN.md`, `DECISIONS.md`, `STATUS.md`, `VERIFICATION.md`, `SUBMISSION.md`, `L2_PASSKEY_TEST.md` and `WALLET_TEST.md` are in `docs/project/`. The founders' brief asked for these files in the root, and they are one folder down now. `README.md`, `AGENTS.md` and `LICENSE` stay in the root, and `requirements/` stays where it is | Two outside reviews said that the documents about how the project was run bury what a developer needs. The root now shows the code and the three files a developer opens first. Nothing was removed: the README's last section says where each document is, and every link was repaired and checked |

## One payment for several answers

The lead decided this on 29 December 2026, after the founders asked for whatever makes the product more convincing within the schedule. It lifts the argued non-goal "collecting several small charges in one payment" ([REQUIREMENTS](../../requirements/REQUIREMENTS.md#out-of-scope-argued-for), section 6, and section 11, item 1). It was built on 29 December, 01:32 to 01:58 UTC, in `a1b7376`, `ec3b919` and `10a420c` on the branch `shared-payment`. The demo command, the page's part and two repairs followed in `19575cd`, `113b0d5`, `fe58df9` and `4733c69`. Who ran what is in [TEST_CASES](../../requirements/TEST_CASES.md#shared-payment-one-payment-for-several-answers). A tester who wrote none of it tested it at `9601b72`: the lead's decisions on that result are [below](#after-the-independent-test-of-the-shared-payment).

Why: the network fee is larger than the AI cost of an answer. In the engineer's measurement on testnet, five answers cost 0.0001127 DUSD of AI together and, each paid on its own with the allowance, 0.0007260 DUSD of network fees. An outside review named this the main weakness twice.

| Decision | Reason |
|---|---|
| `ANSWERS_PER_PAYMENT` (1 to 20) is 1 unless the operator changes it | With 1 the gateway runs the same statements in the same order as before, so what the seven rounds of tests verified stays as it was. `gateway/chat.py` asks "is it 1" in three places and takes the old path; the timer is not started |
| The functions for several answers stand beside those for one: `settle_group`, `pay_group`, `_charge_group`, `_save_group_result`, `collect_group_debts` and `require_cover_with_waiting` in `gateway/billing.py`, and `mark_group_submitted`, `mark_group_paid`, `mark_group_unpaid` and `waiting_since` in `gateway/store.py`. `settle`, `_charge` and `collect_debts` are unchanged. `require_cover` got one argument, `waiting`, which is 0 for one answer. `_save_result` got one condition in `19575cd`: a row without a fee estimate gets no real fee. That happens only when the setting goes back to 1 while a payment for several answers is sent, and the real fee is then written once, on the newest row | The path for one answer is the verified one. Two short paths are easier to read and to explain than one path with a condition in every step |
| The payment's hash is saved on all rows of the group, in one statement, before the payment is sent | As for one answer (NFR-5). After a crash the gateway asks Stellar about that hash, and pays again only when the old payment can no longer happen. Because the rows change together, none can be paid twice or left out |
| A timer pays what waits. Every 5 seconds it looks for a wallet and an asset whose oldest waiting answer is older than `PAY_AFTER_SECONDS` (60, from 5 to 3600), and pays these answers under the wallet's lock. It starts and stops with the server, and only when `ANSWERS_PER_PAYMENT` is above 1 | A user who asks fewer questions than that and leaves must still pay |
| What a user can take without paying grows from one answer to `ANSWERS_PER_PAYMENT` answers in each asset | Accepted by the lead. The operator chooses the number, and it is at most 20. A request is accepted only if the cap and the balance cover it and what waits, but the user can still cancel before the payment |
| Each row keeps its own AI cost. The network fee and the fee credit are written on the newest row of the group only | One fee was paid, so it is shown once, and the totals of the rows add up to the payment. The rows of a group share one transaction hash |

Known limits, read in the code and named in the engineer's report:

- The timer does not try again a payment that failed. The wallet's next request does, or a restart.
- A start pays everything that waits, whatever the number, one wallet after the other.
- At the payment each row asks for its price on its own. What waits in EURC or XLM is counted with 5% added and each answer rounded up, as the payment rounds them (since `19575cd`; before, the sum was rounded once and could be a few units too low).

## After the independent test of the shared payment

Tester J ran 42 rows at `9601b72` on 29 December 2026, 02:03 to 02:25 UTC: 38 passed and 4 failed ([TEST_CASES](../../requirements/TEST_CASES.md#shared-payment-the-independent-test)). In every run the money was right to the last unit, and nothing was paid twice. The lead decided this on the four Fails and on the tester's other findings. J7 was tested again and passed ([below](#after-the-second-independent-test-of-the-shared-payment)); the three others stay Fails in the run log.

| Finding | Decision | Reason |
|---|---|---|
| J4.19: answers taken and never paid. With N answers per payment a wallet can take up to N answers in each asset it has a permission for without paying: N − 1 that wait, and the N-th if the payment then fails. The default takes one. Measured: 8 answers with N at 5 in two assets, none paid | Accepted and stated | It is the price of sharing a payment, and it is why the default is 1 and why the setting is the operator's risk. We recommend a small N. The tester's one try to take the N-th answer as well failed |
| J4.17: the timer does not try a failed payment again | Accepted and stated. As with one answer per payment, a failed payment is collected before the wallet's next request and at the next start, not by the timer | A wallet that cancelled would be tried every five seconds for ever |
| J3.5: paying what waits before a request that is not covered | Kept as built, and accepted. Four things start a payment: N answers wait; the oldest has waited `PAY_AFTER_SECONDS`; the gateway starts; and a request that the cap or the balance does not cover together with what waits. For the last, the gateway pays what waits, which is owed in any case, and checks again. The row stays a Fail: weight low, no money wrong | In XLM and EURC that payment can let the request through ([below](#j35-why-the-payment-before-a-request-stays)). One rule for all assets is simpler to read than two, and the money it takes is owed |
| J7: the default demonstration stopped at step 3 when `.env` had `ANSWERS_PER_PAYMENT` above 1 | Repaired in `167f005`: `python3 demo.py` and `python3 demo.py --smart-account` start their gateway with one answer per payment whatever `.env` says. `--shared-payment` keeps its five, and `--serve` keeps `.env` | In the words of `demo.py`: "The demonstrations without --shared-payment start the gateway with one answer per payment, whatever .env says, because they show each answer paid at once. With --serve alone, ANSWERS_PER_PAYMENT in .env decides." |

Stated as limits, where a user or an operator meets them (README, [DETAILS](../DETAILS.md#one-payment-for-several-answers)):

- The timer pays one wallet after another, and each payment takes about 5 seconds. Three wallets due together were paid 12.9, 18.6 and 23.0 seconds after their answers, with `PAY_AFTER_SECONDS=5`.
- A refusal names the debt in the asked asset only. A wallet that owes in two assets learns of the second debt after it paid the first.
- `waiting` and `unpaid` in `/v1/usage` are AI costs without the network fee. With the default, an answer shows under `waiting` for the moment before its payment is sent.
- The fee credit belongs to the wallet and the asset, also across smart accounts: a new smart account of the same wallet uses the credit that the old one earned.

Tester K ran the repair of J7 at `178e718` and it passed (K3.1 to K3.3). The three accepted rows stay Fails.

### J3.5: why the payment before a request stays

**In dollars** the second check can never pass: the payment lowers the cap and the balance by what waits plus a fee, and the first check asked only for what waits. So the request is refused right after a payment, and the refusal's sentence, true in its numbers, does not mention that payment. This is what tester J found, and it stays a Fail.

**In XLM and EURC** the first check counts each waiting answer with 5% added, and the payment takes the costs without that 5%, plus one fee. So paying first lets the request through when 5% of what waits is more than the fee. The engineer ran this on testnet on 29 December at 02:40 UTC. 19 long answers waited in XLM: their AI costs were 1,310,506 units, and 1,376,037 with the 5%. The cap was 2,429,989, which is 20,862 short of the first check. The gateway paid the 19 with [29a4c6fe…](https://stellar.expert/explorer/testnet/tx/29a4c6fe376363bc01fb619a38448d14cf1394e688c574965df4fd87d1e82fc2) (1,319,538 units, fee 9,032 stroops) and answered the request: the allowance afterwards was 1,110,451 against a highest cost of 1,074,814. This is the engineer's result, and no tester has repeated it. The release manager looked the hash up on Stellar's RPC server on 29 December at 02:53 UTC: SUCCESS, 02:40:26, a `transfer_from` of 1,319,538 units, 9,032 stroops taken. The 19 answers, the cap and the answer to the request cannot be seen on the ledger.

**Why it was not removed for dollars only:** one rule for all assets is simpler to read than two, and the money it takes is owed.

## After the second independent test of the shared payment

Tester K ran 29 rows at `178e718` (code `167f005`) on 29 December 2026, 02:52 to 03:10 UTC: 28 passed and 1 failed ([TEST_CASES](../../requirements/TEST_CASES.md#shared-payment-the-second-independent-test)). The money was right in every run, and the repair of J7 passed. The lead decided this on the one Fail. No tester has run the change, so the row stays a Fail in the run log.

| Finding | Decision | Reason |
|---|---|---|
| K1.7: `python3 demo.py --shared-payment` left a sixth answer owed, and the next demo run collected it without saying so. A new smart account paid 0.0116477 DUSD for the old answer while the output named only 0.0002470 | Repaired in `0915d53`: the demonstration no longer asks a sixth question. It ends like `python3 demo.py`, with the cancel and the refusal of the next request, and leaves nothing owed. The same commit shortens the 405 message to "This address does not take this method.", because its hint "such as POST" was wrong for the addresses that take only GET | A demonstration must leave the account explainable by its own output: a judge who compares the printed numbers with the account must find every payment named in the run that caused it |

## After the first outside review of `main`

The review ran on 29 December 2026, 04:14 to 04:30 UTC, at `dc7e8d3`. What it ran and confirmed is in [STATUS.md](STATUS.md), as the lead reported it; its scores are not recorded ([above](#how-the-work-after-layer-1-was-organised)). The lead decided what the last round of changes to the code takes. It is on the branch `last-docs`.

| Finding | Decision | Reason |
|---|---|---|
| The faults that the review named | Repaired, three things. A message's `content` may be a list of text parts, as OpenAI's API allows and many client libraries send: the gateway joins them with a line break into one text, and refuses a part of another type with 400 and a sentence that names the type (`9e60510`). `POST /demo/fund`, which needs no sign-in, sends nothing to an address that holds 5 DUSD or more and answers 409 `already_funded`; before, every call sent 5 DUSD and cost our account a network fee (`ff6bc88`). And the function that reads a contract's error code from Stellar's message has a public name, `contract_error_code` in `gateway/payments/allowance.py`, so the smart account's payment class imports no private name (`bc61fdf`, no change of behaviour). Left as they are, and stated under "Limits" in [DETAILS.md](../DETAILS.md#what-is-unfinished-mocked-or-manual): without a key only the simulated model answers; `stream`, `temperature` and tools are refused; one payment at a time; the check before a request reserves the highest network fee (0.1 XLM), so about 0.012 DUSD of a cap stays unused; the first payment of a new smart account costs about 0.09 XLM; `expires_ledger` is null in Layer 1's `/v1/usage`; the per-wallet lock tables never shrink, and the design is one process; the fixed XLM price for the fee part of a payment in dollars | No change to what a payment takes this close to the deadline. None of the repairs changes that |

## A demonstration of an agent that does not stop

Developers who run agents ask for a limit that holds before the money is spent, for example on [OpenAI's forum](https://community.openai.com/t/how-are-you-handling-runaway-agent-costs/1383593) and [Hugging Face's](https://discuss.huggingface.co/t/how-do-you-put-a-hard-cap-on-runaway-agent-spend/190925). `python3 demo.py --runaway-agent` shows ours at work. It adds no payment or billing code: it is one more simulated customer. The budget is 0.03 DUSD, so that the agent gets several answers and the run ends within about two minutes. The demonstration ends by itself after 30 answers if nothing stops the agent, so that a fault in the limit is seen.

## Mistakes

- **29 December 2026, the shared payment.** A mistake of the lead: the documents announced that the payment before a request that is not covered was removed (`491bc37`, `178e718`) before the engineer had confirmed it. The code was never changed, because the engineer found, and ran on testnet, a case in which that payment lets the request through ([above](#j35-why-the-payment-before-a-request-stays)). The documents were corrected within the hour.
- **28 December 2026, Layer 3.** An engineer's first test purchase of EURC took about 1.2 of the 1.7 EURC in a public testnet pool, and the keys of the wallet that received it were not kept. That EURC is lost to our tests, and other people on testnet found the pool smaller. Since then: buy an exact small amount (0.05 to 0.10 EURC, with a path payment that fixes what is received), only for the test wallet, and keep its keys.

## Proposed, not built

- **Refuse the `X-Payment-Asset` header until Layer 3.** Layer 1 ignores it, so a user who sends `XLM` is still charged in the default asset. Built with Layer 3: an asset that is not offered gets 400.
- **Pay for several answers in one payment.** Built on 29 December 2026, switched off by default: see [above](#one-payment-for-several-answers).
- **A limit on `/demo/fund`.** Built on 29 December 2026 (`ff6bc88`), per address: an address that holds 5 DUSD or more gets no more test money. A limit on sign-in attempts is not built: see the rate limits below.
- **Show when the permission expires on the page.** It needs a direct read of the contract's stored data.
- **A command that lists wallets stuck because of the seven-day rule above.**
- **Several sending accounts, so that payments need not go one at a time.** Today one account sends every payment, in order ([ARCHITECTURE.md, section 9](../../requirements/ARCHITECTURE.md#9-design-decisions)). Named by the second outside review of `main` on 29 December 2026, like the five below.
- **Reserve the simulated fee in the cover check, not the highest fee.** Today the check reserves 0.1 XLM, so about 0.012 DUSD of a limit stays unused.
- **A sign-in message that names the site.** Today it names the address and the network, which is enough for local use only.
- **Rate limits on the open addresses,** `/auth/challenge` and `/demo/fund`, and on sign-in attempts. Needed before the gateway is reachable from outside this computer.
- **The same charge offered as an x402 or MPP endpoint.** Today only our own API takes it ([other ways to pay](../DETAILS.md#other-ways-to-pay)).
- **Streaming, with the billing after the last piece.** Today `stream` set to true is refused with 400.
