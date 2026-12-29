# Details

What [README.md](../README.md) leaves out: more commands and settings, how each layer works, cancelling without the gateway, more proofs, costs, and every known limit. Everything runs on Stellar testnet.

On Windows, use `py` in place of `python3`.

## The demonstration

The first run took one to three minutes on our computers. It installs packages into `.venv`, builds the page, creates and funds testnet accounts, and starts the gateway. Then a simulated customer does eight steps, and the program keeps serving the page at <http://localhost:8000>. Press Ctrl+C to stop.

1. Signs in with its wallet.
2. Allows the gateway up to 0.10 DUSD for seven days.
3. Asks a question, paid in DUSD.
4. Asks a second one, paid in DUSD.
5. Allows the gateway up to 0.50 XLM for seven days. One answer needs a limit of about 0.11 XLM, nearly all of it for the highest possible network fee.
6. Asks a third question with the header `X-Payment-Asset: XLM`. It prints the price that was used and the time at which the price feed published it.
7. Cancels both permissions, the one in DUSD and the one in XLM, directly on Stellar.
8. Asks again and is refused.

It prints a link for each permission, payment and cancellation. If the gateway offers no payment in XLM, step 5 says so: "5. Left out the payment in XLM (steps 5 and 6): the gateway offers no payment in XLM now." If the price is refused at step 6, the demo prints the refusal. In both cases it goes on to step 7. If step 5 gave no permission in XLM, step 7 says that it cancelled the one in DUSD, and any in XLM that an earlier run left open. On 28 December 2026, 23:28 UTC, step 6 paid 0.0025862 XLM: [19b051b8…](https://stellar.expert/explorer/testnet/tx/19b051b8172aa6f66d4b5648e4a1f2e97a3e2d82ba702ecc27eef4719f9ba49a).

With `--smart-account` there is no step in XLM: a smart account pays in dollars only.

This is part of what `python3 demo.py --smart-account` printed on 28 December 2026. The links are [below](#more-on-testnet). DUSD is our own test dollar.

```
4. Added a rule: the gateway may take up to 0.10 DUSD a day for seven days,
   and only to its receiving address GAOGRJPKFGV3SMSJKZJN6ZW75QI2NIXS6W3GFCC7ZRGHR2QN7UTXFXW3
6. Asked: How do I pay for this answer?
   AI cost 0.0000227 + network fee 0.0116255 = 0.0116482 DUSD
   Credit from an earlier payment, which cost less than estimated, lowered this fee by 0.0001745
7. Asked: Who can stop the payments?
   AI cost 0.0000225 + network fee 0.0000000 = 0.0000225 DUSD
   Credit from an earlier payment, which cost less than estimated, lowered this fee by 0.0011499
8. Can the gateway's key spend more than the budget?
The policy refused it. The spending history and the balance did not change.
Reason: error 3221 (spending limit exceeded)
9. Can the gateway's key send the money to its own address?
The policy refused it. The spending history and the balance did not change.
Reason: error 3245 (recipient not allowed)
10. Removed the gateway's rule directly on Stellar
11. Asked again and was refused: Your remaining cap is 0.0000000 and this request could cost up to 0.0120649 DUSD …
```

## If something goes wrong

- **Testnet does not answer.** The demo stops and says so. Run the same command again.
- **After any stop,** also Ctrl+C in the middle, run the same command again. If the program was killed (`kill -9`), wait a minute first. The set-up goes on where it stopped, an unpaid answer is paid first, and the demonstration starts again.
- **`.venv` is broken,** for example after an upgrade of Python. The next run makes it again. If `.venv` is a link or a file, `demo.py` stops and asks you to remove it.
- **"A gateway is already running in this folder".** Only one start at a time works in a folder.
- **"Something is already running at http://localhost:8000".** Another program has the port. `demo.py` looks before it installs anything or creates accounts, in every mode that starts a gateway, and again just before the start. Stop that program, or choose another `PORT` in `.env`.
- **An answer in XLM or EURC is refused with 503 `price_unavailable`.** The gateway's log has the reason, in a line that starts with "No price to charge with:". The question is never logged.
- **You update from a version before commit `bc6a71e`.** Stop the old gateway first. On Linux and macOS, also run `chmod 700 data` once.
- **A step on the page is "not confirmed".** It may still go through. Wait three minutes and look at the numbers before you try again.

## More commands

| Command | What it does |
|---|---|
| `python3 demo.py --serve` | Starts the gateway and the page without the simulated customer. Alone, it keeps `ANSWERS_PER_PAYMENT` of `.env`. `python3 demo.py` and `python3 demo.py --smart-account` start their gateway with one answer per payment whatever `.env` says, because they show each answer paid at once |
| `python3 demo.py --keep-grant` | Runs the customer, leaves the permission open, and prints the customer's gateway token. That is by design: it is the token of a throwaway testnet wallet, shown so that `examples/chat.py` can be tried. Stop it with Ctrl+C before you run the next command |
| `python3 demo.py --prove-cap` | Sends a payment one unit above the limit. It is about the dollar only. Run `--keep-grant` first |
| `python3 demo.py --smart-account --prove-recipient` | Sends a payment to another address. Run `--smart-account --keep-grant` first |
| `python3 demo.py --runaway-agent` | Always uses a smart account, with a budget of 0.03 DUSD a day. An agent asks the same question until the gateway refuses it, then tries three more times. After that a payment one unit above the budget, signed with the gateway's own key, is sent, and Stellar refuses it. On 29 December 2026 the agent was stopped after 10 answers and 0.0187912 DUSD ([last payment](https://stellar.expert/explorer/testnet/tx/c5ee937b10d09cc7708079ab66c8557f3b68b7c9ce74c60121bea763dfe644df), [refused payment](https://stellar.expert/explorer/testnet/tx/10da0cc3bf09c50603732e1a2d7a857494f3af8810e70539a6ac0d744fb28267)). It stops before the whole budget is used, because the gateway reserves the highest network fee for each request |
| `python3 demo.py --shared-payment` | Starts the gateway with five answers per payment, whatever `.env` says: the customer asks five questions, and one payment takes them. Then it ends like `python3 demo.py`. [What it prints](#the-shared-payment-demonstration) |
| `python3 demo.py --cancel` | Cancels the simulated customer's permissions, always both: in dollars and in XLM. Works with the gateway off |
| `python3 demo.py --prove-cancelled` | After a cancel, asks Stellar whether an ordinary payment would work. Sends nothing |
| `python3 demo.py --test` | Runs the automated tests. Works offline once installed |

Add `--smart-account` to use the smart account in place of the allowance.

### The shared-payment demonstration

`python3 demo.py --shared-payment` ends like `python3 demo.py`: the customer cancels, and the next request is refused. It asks no sixth question and leaves nothing owed. It prints the payment's network fee as it is before any fee credit, then the credit from earlier payments, if the folder has one, and the fee for each answer before and after that credit (since `d8fd381`; before, on a folder used before, only the fee after the credit, which made the one payment look cheaper than it is). In the release manager's run on 29 December at 03:53 UTC: "one network fee 0.0002848, less a credit of 0.0001745 from earlier payments", and for each answer 0.00005696 DUSD before that credit and 0.00002206 after it ([9e13c16b…](https://stellar.expert/explorer/testnet/tx/9e13c16bde94ec89cf5820c4f1836a85e1632294fcd4af3e509aebb8cf66c7ab)). It also prints what Stellar charged for the one payment and, worked out from that, what five payments would have cost. Also works with `--serve` and `--keep-grant`. With `--smart-account` it shows the same in Layer 2: five answers, one payment from the smart account, then the usual steps of `--smart-account` (the two payments that Stellar refuses, the rule removed, the next request refused), without the fee comparison. The first payment of a new smart account costs most whatever it carries ([the README's table](../README.md#what-is-unfinished-mocked-or-untested))

## Settings

`demo.py` creates `.env` from `.env.example` and fills in new testnet keys. You can change:

| Name | Example | Meaning |
|---|---|---|
| `PAYMENT_METHOD` | `allowance` | `smart_account` does the same as adding `--smart-account` |
| `OPENAI_API_KEY` | `your-openai-key` | Optional. Adds `gpt-6-luna` |
| `ANTHROPIC_API_KEY` | `your-anthropic-key` | Optional. Adds `claude-haiku-5-5` |
| `DEMO_MODE` | `true` | `true` pays in DUSD, our test dollar. `false` pays in Circle's testnet USDC |
| `DEMO_DELAY_SECONDS` | `0` | Testing only. The demo model waits this long, 0 to 45 seconds |
| `PRICE_MAX_AGE_SECONDS` | `900` | A price for XLM or EURC that the feed published longer ago than this is refused. 1 to 3600 |
| `ANSWERS_PER_PAYMENT` | `1` | One payment covers this many answers of a wallet in one asset, so the network fee is paid once for all of them. 1 to 20, and 1 gives every answer its own payment. A wallet can take up to this many answers in each asset without paying, so the number is your risk: keep it small. [More](#one-payment-for-several-answers) |
| `PAY_AFTER_SECONDS` | `60` | Fewer answers are paid together when the oldest has waited this long. 5 to 3600. It has no effect while `ANSWERS_PER_PAYMENT` is 1 |
| `PORT` | `8000` | Port on this computer. If you change it, change it in `examples/chat.py` too |

`.env` also holds the gateway's testnet key, and is never committed.

## Switch to real models and Circle's USDC

Each works without the other. After changing `.env`, stop the gateway with Ctrl+C and start it again.

- **Real models:** put your own key after `OPENAI_API_KEY=` or `ANTHROPIC_API_KEY=`. One is enough. The company bills you for its use.
- **Circle's testnet USDC:** set `DEMO_MODE=false` and run `python3 demo.py --serve`. The simulated customer and the throwaway wallet are not available in this mode. You need a testnet wallet with a trustline for USDC and funds from [Circle's faucet](https://faucet.circle.com). [WALLET_TEST.md](project/WALLET_TEST.md) has the steps.

## Use it from your code

Text questions work through OpenAI's library. Copy your gateway token from the page, then:

```
GATEWAY_TOKEN=your-gateway-token .venv/bin/python examples/chat.py
```

In PowerShell on Windows: `$env:GATEWAY_TOKEN="your-gateway-token"; .venv\Scripts\python examples\chat.py`

[examples/chat.py](../examples/chat.py) is ordinary code for OpenAI's Python library. Only the address and the key differ.

[examples/agent.py](../examples/agent.py) is an agent with a limit that it cannot pass: it holds only the gateway token, and its limit is the permission that the wallet gave on Stellar. Run it in the same way, with `examples/agent.py` in place of `examples/chat.py`. It asks `demo-model` one short question after another until the gateway refuses with 402, because the permission no longer covers a request, or until it has asked 20. Then it prints how many answers it got, what `/v1/usage` says was paid for them so far (the payment for the newest answer can still be on its way), what is left of the permission, and the gateway's sentence.

With the demonstration's permission of 0.10 DUSD it is not refused: it stops by itself after 20 answers. To see the refusal, give a small permission on the page, for example 0.0125, before you run it.

The engineer ran it on testnet on 29 December 2026, against a copy of the gateway on another port, on Linux only. With the permission of 0.10 DUSD it got 20 answers and stopped by itself with 0.0980353 DUSD of the permission left. With a permission of 0.0125 DUSD ([approve](https://stellar.expert/explorer/testnet/tx/3f8d379b2b473a93fc5adc7f84127a00acfb3fe9f8342e03c1470964e3c7b2c4)) it got 4 answers, paid 0.0005312 DUSD and was refused with: "Your remaining cap is 0.0119688 and this request could cost up to 0.0120657 DUSD, of which 0.0118000 is the network fee. Grant a higher cap. A shorter answer lowers only the rest." This is the engineer's result. The release manager did not run the file; it read the approve from Stellar's RPC server: it succeeded at 03:54:41 UTC and gives 125000 units, which is 0.0125 DUSD.

How many answers a small permission gives depends on the wallet's fee credit, because a credit lowers what a payment takes ([what a request costs](#what-a-request-costs)): in the second outside review of 29 December a wallet with no credit got 2 answers from a permission of 0.0125 DUSD, against the 4 of the engineer's run (the lead's report of that review). Both examples use port 8000, as written in each file, so with another `PORT` change it in both. For a wrong token `examples/chat.py` shows Python's own error, a traceback from OpenAI's library, and no sentence of ours.

**Limits of the API.** They are constants in the code:

| Limit | Where |
|---|---|
| A request may hold only `model`, `messages`, `max_completion_tokens` or `max_tokens`, and `stream` set to false. Anything else, such as `tools` or `temperature`, is refused with 400. Streaming is refused | `ALLOWED_FIELDS` in `gateway/chat.py` |
| A message is a role (system, user or assistant) and a `content`: a string, or a list of text parts such as `[{"type": "text", "text": "Hello"}]`, joined with a line break. Any other part, such as an image, is refused with 400, naming its type. 1 to 50 messages, the last one from the user | `_text`, `MAX_MESSAGES` in `gateway/chat.py` |
| An answer has at most 1,024 output tokens, and 512 if you name no limit | `MAX_OUTPUT_TOKENS`, `DEFAULT_OUTPUT_TOKENS` in `gateway/chat.py` |
| A request body has at most 16 KB (16 × 1,024 bytes). A larger one gets 413 `request_too_large` | `MAX_BODY_BYTES` in `gateway/main.py` |
| An address that is asked with a method it does not take, such as `GET /v1/chat/completions` or `POST /v1/usage`, answers 405 `method_not_allowed`: "This address does not take this method." The answer has no `Allow` header | `http_error` in `gateway/main.py` |
| In demo mode, `POST /demo/fund` needs no sign-in and sends nothing to an address that holds 5 DUSD or more: 409 `already_funded`, "This address already holds 5 DUSD or more, so no test money was sent. It can get more when it holds less than 5 DUSD." The page's **Get 5 test dollars** and **Add 5 test dollars** call it | `FUND_UNITS` in `gateway/demo_fund.py` |
| One request of a wallet is answered at a time, because its payment must finish first. Up to three more wait, each for at most 15 seconds. Another one, or one that waited too long, is refused | `MAX_WAITING`, `WAIT_FOR_LAST_CHARGE_SECONDS` in `gateway/chat.py` |

**Pay in another asset (allowance only).** Send the header `X-Payment-Asset` with `XLM` or `EURC`. With OpenAI's library that is `default_headers={"X-Payment-Asset": "XLM"}` in `OpenAI(...)`, as the code on the page shows, or `extra_headers` with the same value in one `create(...)`. Without the header, the gateway takes its dollar. `GET /v1/usage?asset=XLM` gives the balance, the limit and the unpaid amount in that asset, and its `records` list the answers in every asset. <http://localhost:8000/config> lists the assets that the gateway offers now. A name that is not in that list gets 400 `invalid_request`, before anything else happens. Each asset needs its own permission: `approve` on that asset's contract.

## How each layer works

**Layer 1, an allowance**

1. **Sign in.** Your wallet signs one message, and you get a gateway token. There is no password, and the gateway never sees your key.
2. **Allow.** Your wallet calls `approve` on the token contract: this gateway may take up to 0.10, for seven days.
3. **Ask.** Your app calls `POST /v1/chat/completions`, as OpenAI's Python library does. Before a model is called, the gateway reads your balance and limit from Stellar, and refuses if they could not cover the highest possible cost.
4. **Pay.** You get the answer. Then the gateway calls `transfer_from` for the exact amount. Each answer has its own transaction, unless `ANSWERS_PER_PAYMENT` is above 1 ([below](#one-payment-for-several-answers)).
5. **Cancel.** Your wallet calls `approve` with 0. This goes straight to Stellar.

**Layer 2, a smart account with a daily budget**

1. **Sign in** as above.
2. **Create a smart account.** It is a small program on Stellar that holds your money. Only your passkey (fingerprint, face or device PIN) controls it.
3. **Add money** to it.
4. **Allow.** Your passkey approves one rule for the gateway's key: `transfer` of this token only, up to 0.10 in any 24 hours, only to our receiving address, for seven days.
5. **Ask** and **pay** as above. The gateway's key signs one `transfer` for each answer.
6. **Remove access.** Your passkey removes the rule, straight on Stellar.

**Layer 3, payment in EURC or XLM (allowance only)**

1. **Choose** the asset: **Pay in** on the page, or the header `X-Payment-Asset`. The balance, the limit and the permission are then in that asset. EURC needs a trustline, which the page can add, and EURC in the wallet. XLM needs neither. The XLM balance shown is what you can spend: the part that Stellar keeps locked in every account is left out.
2. **Price.** One feed gives the price of XLM and of EURC in dollars: Reflector's on testnet, [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63). The gateway refuses a price that is older than `PRICE_MAX_AGE_SECONDS` (900), more than 60 seconds in the future, or not above zero. For every XLM price that it uses, also one that only converts the network fee of a EURC payment, it also reads RedStone's feed (since `a3eea5b`; at the tested commit `4952b6e`, only when XLM pays), [`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`](https://stellar.expert/explorer/testnet/contract/CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3): the two must be within 2% of the lower one, and RedStone's price at most 25 hours old. So the second price can be up to 25 hours older than the first: RedStone writes a new price when it has moved by 0.5%, or else once a day (`REDSTONE_MAX_AGE_SECONDS` in `gateway/rates.py`). RedStone's price is never charged. If a price is refused, you get 503 `price_unavailable` before a model is called, and nothing is charged.
3. **Cover.** The price is fixed when the request is accepted. Your balance and limit must cover the highest possible cost plus 5%, because the price can move before the charge.
4. **Pay.** The price is saved with the answer and read again at the charge. At the charge the new price is used only if neither the asset's price nor the XLM price is more than 5% away from the one saved when the request was accepted; otherwise the saved price is used, as when the feed fails. 5% is counted as a part of the lower of the two prices. A debt collected later uses its saved price if the market moved more. This is built in `971e26f`. Each record keeps the asset, its price, the XLM price and the time of the price.

The dollar asks no feed. Its network fee is always converted with the fixed XLM price in `config/prices.json`, as before Layer 3. This is built in `a3eea5b`. At the tested commit `4952b6e` the dollar's fee used the feed's XLM price when that was fresh: the tester showed that a wrong price at that one feed then set the fee unchecked, and that a slow feed cost each dollar request 2 seconds. For EURC and XLM, the gateway asks for prices through a separate client with a limit of 2 seconds.

![The page with one receipt in DUSD and one in XLM](page.png)

*Stellar testnet, 29 December 2026, 14:53 UTC, as `python3 demo.py --serve` shows the top of the page on port 8000, taken by `tests/browser` (suite `assets`) in Chromium. Simulated: the model's answer, which is fixed text, and DUSD, our test dollar; the wallet is a throwaway one that the page made. Real testnet transactions: the payments of [0.0025888 XLM](https://stellar.expert/explorer/testnet/tx/2b948eb9ae99a275275a8f751d5f448e134e815c5e0a8781f4c37da851559d89) and [0.0003075 DUSD](https://stellar.expert/explorer/testnet/tx/d314762050460d7d2cca7668dccd53163ec6945171700ae8c8030ab8561f9737), both read from Stellar's RPC server at 14:54 UTC. The receipt in XLM, when opened, shows the price used and its time.*

| | Allowance | Smart account |
|---|---|---|
| What limits the gateway | One total, until a date | An amount in any 24 hours, one address to pay, until a date |
| The most it could take in seven days, with the 0.10 above | 0.10 | About 0.80, because the budget renews |
| What a thief with the gateway's key could do | Send what is left of every allowance to any address | Move money only to our receiving address, within each budget |
| What you need | A Stellar wallet, or the page's throwaway one | The same, and a browser with passkeys |

```mermaid
flowchart LR
  App["Your app"] -->|"question and token"| GW["Gateway (Python)"]
  GW -->|"answer"| App
  GW --> AI["OpenAI, Anthropic or the demo model"]
  GW -->|"read the limit, then take the payment"| ST["Stellar testnet"]
  You["Your wallet or passkey"] -->|"allow or cancel"| ST
```

If a payment fails after an answer was given, that wallet gets no more answers until the amount is paid. One answer is not charged twice, even after a crash: the transaction's hash is saved before it is sent, and a new payment is made only when the old one can no longer happen.

### One payment for several answers

By default every answer has its own payment. With `ANSWERS_PER_PAYMENT` above 1 in `.env`, the answers of a wallet in one asset wait, and one payment takes them together:

- when that many answers wait,
- when the oldest has waited `PAY_AFTER_SECONDS`, which the gateway looks at every 5 seconds,
- when the gateway starts,
- or before a request that your limit or balance does not cover together with what waits: the gateway pays what waits, which is owed in any case, and checks again.

In dollars that second check never passes, because the payment lowers your limit and balance by what waits plus a fee. So the request is refused right after a payment, and the refusal, true in its numbers, does not mention that payment. In XLM and EURC it can pass, because the first check counts what waits with 5% added and the payment does not. [DECISIONS.md](project/DECISIONS.md#after-the-independent-test-of-the-shared-payment) has a run on testnet.

The payment is the sum of the answers' AI costs and one network fee. In the usage rows, each answer keeps its AI cost, the rows of one payment share its transaction, and the fee and the fee credit stand on the newest row. `GET /v1/usage` has `waiting`: the AI costs that wait in the chosen asset, or null. The page says, for example, "3 answers wait to be paid together: … plus one network fee", shows such a receipt as "Waits to be paid together", and writes "on the receipt above" as the network fee of the receipts that share a payment with a newer one. If the payment fails, all its answers stay unpaid, and the wallet gets no more answers until they are paid: "5 earlier answers wait to be paid: …". The hash is saved on all rows before the payment is sent, so no answer is charged twice.

What an operator and a user meet with more than one answer per payment:

- **A wallet can take up to N answers in each asset it has a permission for without paying,** where the default takes one: N − 1 that wait, and the N-th if the payment then fails. An independent tester took 4 answers in DUSD and 4 in XLM with N at 5, cancelled both permissions, and paid none. That is why the default is 1, and why the setting is the operator's risk. Choose a small N.
- **The timer does not try a failed payment again.** As with one answer per payment, it is collected before the wallet's next request and at the next start. A wallet that cancelled would otherwise be tried every five seconds for ever. So a user who does not come back after a failed payment is not charged before the next start.
- **The timer pays one wallet after another,** and each payment takes about 5 seconds. Three wallets that were due together were paid 12.9, 18.6 and 23.0 seconds after their answers, with `PAY_AFTER_SECONDS=5`. A start pays what waits in the same way.
- **A refusal names the debt in the asked asset only.** A wallet that owes in DUSD and in XLM learns of the second debt after it paid the first.
- **`waiting` and `unpaid` in `/v1/usage` are AI costs without the network fee.** The payment takes them plus one fee, as the refusal says. In XLM and EURC `waiting`, and so the page's line, is the plain sum, without the 5% that the check before a request counts for each answer, and the payment prices each answer again: what is taken can differ from the line. With the default, an answer shows under `waiting` for the moment before its payment is sent.
- **The fee credit belongs to the wallet,** in each asset, also across smart accounts and across both payment methods: a new smart account of the same wallet uses the credit that the old one earned, and a payment by allowance uses the credit that a smart account's payment left. The same user gets it.
- **On the page, the line that answers wait can be out of date.** After **Remove access** or **Cancel permission** while answers wait, the page says "Cancelled" and still shows the line that they wait, until the timer has tried their payment: up to `PAY_AFTER_SECONDS`, 60 by default.
- **After a failed payment for several answers the page says only "Not paid yet" on their receipts,** with no network fee. The sum owed, and that a fee is added, is shown only by the refusal of the next request and by `/v1/usage`.

`python3 demo.py --shared-payment` shows it with five answers. What it saves is measured under [what a request costs](#what-a-request-costs). What it costs in trust: a wallet can owe that many answers in each asset, not one. The reasons are in [DECISIONS.md](project/DECISIONS.md#one-payment-for-several-answers).

## Try the page with a passkey

```
python3 demo.py --serve --smart-account
```

Open <http://localhost:8000>, not `http://127.0.0.1:8000`: a passkey belongs to a name, not to a number. Choose **Use a throwaway test wallet** and follow the numbered steps on the page. [L2_PASSKEY_TEST.md](project/L2_PASSKEY_TEST.md) says what you should see.

## Cancel without the gateway

**Layer 1** needs none of our code, only the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) with your wallet added to it as `mywallet`. <http://localhost:8000/config> shows the contract and gateway addresses. Note them while the gateway runs.

```
stellar contract invoke --id TOKEN_CONTRACT --source-account mywallet --network testnet -- \
  approve --from YOUR_ADDRESS --spender GATEWAY_ADDRESS --amount 0 --live_until_ledger 0
```

**Layer 2** needs our page, because a passkey works only at the address where it was made. Stop the gateway, and serve the page on its own from the project folder:

```
python3 -m http.server 8000 --bind 127.0.0.1 --directory web/dist
```

On Windows, start it with `py` in place of `python3`. Open <http://localhost:8000> in the browser that made the account and press **Remove access**.

## More on testnet

| What it shows | What Stellar recorded | Transaction | UTC, 2026 |
|---|---|---|---|
| The key's limits | `add_context_rule`: one token, 1000000 units (0.10) in 17280 ledgers (about a day), one recipient, until ledger 6612927 | [0f6ee91e…](https://stellar.expert/explorer/testnet/tx/0f6ee91e855ee3d115cbb4db89da38581499abad7ce7744b3bb627a0ef9d39ba) | 28 Dec, 18:45 |
| Payment from a smart account | `transfer` of 0.0116482 DUSD from `CBVV…P5M7` to our receiving address `GAOG…FXW3` | [e87fbf22…](https://stellar.expert/explorer/testnet/tx/e87fbf2217f2ad0cefcb777296970e33c8bffd6535e5e5c4770f78e2830bca4d) | 28 Dec, 18:45 |
| Over the daily budget | **Failed**, error 3221: `transfer` of 0.0883294 when 0.0883293 was left | [5f795214…](https://stellar.expert/explorer/testnet/tx/5f795214fd423206bebf0ace13a9372157744016320276b5e1a110519c58cee5) | 28 Dec, 18:45 |
| To another address | **Failed**, error 3245: `transfer` of 0.0005000 to the gateway's own address `GCDO…WMNG` | [78bf961b…](https://stellar.expert/explorer/testnet/tx/78bf961be1e9ddb5307050a221667c5f8ee7b5793aa95deba917a30561af01f5) | 28 Dec, 18:45 |
| Access removed | `remove_context_rule` | [36d8df29…](https://stellar.expert/explorer/testnet/tx/36d8df2936ea34bc347ec0b53897d356814a03fcf1579244c8509f2372508590) | 28 Dec, 18:45 |
| Layer 1: payment | `transfer_from` of 0.0003075 DUSD | [3e89a184…](https://stellar.expert/explorer/testnet/tx/3e89a184b04e661d2768bb6adf5dbe6e188d6bdee066aa70deb1599a56647d5a) | 28 Dec, 18:43 |
| Layer 1: over the allowance | **Failed**, error 9: `transfer_from` of 0.0996019 when 0.0996018 was left | [670ad8dd…](https://stellar.expert/explorer/testnet/tx/670ad8dd48fdf57cbc38f91b00631d9135fc702755a5883c35e75efd7ad0d5a9) | 28 Dec, 18:44 |
| Layer 1: Circle's USDC, for an answer from Claude Haiku 5.5 ([details](project/VERIFICATION.md#3-circles-test-usdc)) | `transfer_from` of 0.0001991 USDC | [28a44452…](https://stellar.expert/explorer/testnet/tx/28a44452d363795729e19c545cfa635f11452eb3f9fe5018fe1b4e7778ace62a) | 26 Dec, 22:35 |
| Layer 3: payment in XLM | `transfer_from` of 0.0025858 XLM: 0.0002051 for the AI and 0.0023807 for the fee, at $0.1107096534293 for 1 XLM | [4cd10128…](https://stellar.expert/explorer/testnet/tx/4cd101280c14f5d3af3c554d82e58d5c450a4740d4118b59a1e4e69e072c57d9) | 28 Dec, 22:44 |
| Layer 3: payment in EURC | `transfer_from` of 0.0002717 EURC, at $1.0672336710734 for 1 EURC | [8971bcb1…](https://stellar.expert/explorer/testnet/tx/8971bcb123810a5b691e53770bdcc30edf4fcec5eb6575f2f7ed65e5433737ad) | 28 Dec, 22:44 |
| Layer 3: payment in DUSD from the same wallet | `transfer_from` of 0.0002899 DUSD | [16965424…](https://stellar.expert/explorer/testnet/tx/169654249368a08fa661acf420d2facb6a97c54b4d1887aa403adff88163863e) | 28 Dec, 22:44 |
| Layer 3: charged at the saved price after the feed was cut off | `transfer_from` of 0.0011081 XLM | [be66dff8…](https://stellar.expert/explorer/testnet/tx/be66dff8b294ca531c196b35b95f7e5f1047c9d8431cf8c6793aaa9d30c3e721) | 28 Dec, 22:49 |
| Layer 3: the demo's step 6 | `transfer_from` of 0.0025862 XLM | [19b051b8…](https://stellar.expert/explorer/testnet/tx/19b051b8172aa6f66d4b5648e4a1f2e97a3e2d82ba702ecc27eef4719f9ba49a) | 28 Dec, 23:28 |
| Layer 3: paid in XLM from the page | `transfer_from` of 0.0025856 XLM | [c0a26e1b…](https://stellar.expert/explorer/testnet/tx/c0a26e1bd811c3411ec495e4d217ebc0f60b08c7c9e13cdc155fdf19b4ee41b2) | 28 Dec, 23:19 |
| Layer 3: paid in EURC from the page | `transfer_from` of 0.0001185 EURC | [f47bb9d3…](https://stellar.expert/explorer/testnet/tx/f47bb9d3b2f67ce8287efd5460445618681dfefaf209aa93baef5d9d1a06a0b7) | 28 Dec, 23:20 |
| Layer 3: how the test wallet got its EURC | Path payment on testnet's own exchange: 0.10 EURC for 43.8008698 XLM, through USDC | [ba66e4c6…](https://stellar.expert/explorer/testnet/tx/ba66e4c6199f1cfde22cc9312521a83495daf69a2c362018315a87e6dee2f10d) | 28 Dec, 22:43 |

The amounts in the Layer 3 rows are what Stellar recorded. The prices are from the gateway's own records. No tester has repeated these rows yet.

An explorer may not show the error number. For about seven days after a transaction, the Stellar CLI does: `stellar tx fetch events --network testnet --hash HASH`.

These contracts were on testnet on 28 December 2026:

| Contract | Address | Deployed by |
|---|---|---|
| Recipient policy: pay only listed addresses | [`CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS`](https://stellar.expert/explorer/testnet/contract/CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS) | Us |
| Daily budget policy | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) | Smart Account Kit team |
| Passkey verifier | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) | Smart Account Kit team |
| Verifier for the gateway's key | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) | Smart Account Kit team |
| The smart account in the table above. Each user gets a copy of the same program | [`CBVV…P5M7`](https://stellar.expert/explorer/testnet/contract/CBVVOE43DF2JSQNVFJ7DFRSQZ5DPQRFGXB7ZAYKPAAKDLOFT65JSP5M7) | Program: Smart Account Kit team. Copy: the user |
| DUSD in the table above. Each fresh clone makes its own | [`CBON…JI5U`](https://stellar.expert/explorer/testnet/contract/CBON4UDEY6LUG2BQNTWB4OJVHGTU77IESME3WQBLU7DVZB25353PJI5U) | `demo.py` |

## Other ways to pay

As their sources described them on 28 December 2026:

| | How it pays | Better than ours at |
|---|---|---|
| [x402 on Stellar](https://developers.stellar.org/docs/build/agentic-payments/x402) | The client signs a [fixed amount](https://github.com/x402-foundation/x402/blob/main/specs/schemes/exact/scheme_exact_stellar.md), settled before the answer. A scheme for [metered amounts](https://github.com/x402-foundation/x402/tree/main/specs/schemes/upto) exists, with no Stellar version yet | An open protocol for any seller. The facilitator pays the network fee |
| [MPP charge](https://developers.stellar.org/docs/build/agentic-payments/mpp/charge-guide) | One transfer per request | An open protocol. The server can pay the fee |
| [MPP session](https://developers.stellar.org/docs/build/agentic-payments/mpp/channel-guide) | A deposit in a channel, then signed amounts off the chain | Many small payments: no transaction for each |
| [x402 LLM gateway](https://github.com/mallonepay/pay-per-token-llm-gateway) | For prices per token, a deposit first | No API key or sign-in |

Limits on a smart account also work [with x402](https://github.com/JoseCToscano/stellar-x402-policies). Ours differs in charging the counted tokens after the answer, without a signature or deposit for each request.

## Credits

We wrote no smart contract.

- **OpenZeppelin** wrote the smart account and all the policies and verifiers above, in [stellar-contracts](https://github.com/OpenZeppelin/stellar-contracts). The account and the daily budget are from v0.8.0, the verifiers from an earlier commit, [`1e513890`](https://github.com/OpenZeppelin/stellar-contracts/commit/1e513890ecf79833c9d6e7ef38a9358001c0b111), and the recipient policy from commit [`bb10b0a`](https://github.com/OpenZeppelin/stellar-contracts/tree/bb10b0a51dd331e6cacb6adf7bf87b706e413a12/examples/multisig-smart-account/recipient-guard-policy).
- **The Smart Account Kit team** deployed all of these except the recipient policy on testnet, and wrote [the kit](https://github.com/stellar/smart-account-kit) that our page uses. Their records are [here](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md) and, for the verifiers, [here](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-protocol-27-2026-07-09.md).
- **We** deployed the recipient policy, unchanged. [DECISIONS.md](project/DECISIONS.md#the-recipient-limit-fr-16) has the commands to build it again and compare.
- **Stellar's** token contract is built into the network.
- **The prices of XLM and EURC are not ours.** [Reflector](https://github.com/reflector-network/reflector-contract) publishes the ones that we charge with, in its contract [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63), which follows [SEP-40](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md). [RedStone](https://github.com/redstone-finance/redstone-oracles-monorepo/tree/main/packages/stellar-connector/deployments/stellarMultiFeed) publishes the second price of XLM that we compare with, in [`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`](https://stellar.expert/explorer/testnet/contract/CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3). We only read both.
- **EURC** on testnet is Circle's, as is the USDC.

## What a request costs

`AI cost + network fee`, each rounded up to 0.0000001. The AI cost is the token counts the provider reports, at the provider's list price in [config/prices.json](../config/prices.json), with no markup.

**At today's model prices and limits, the network fee is a large part of every bill.** The arithmetic, in dollars:

| | Amount | From |
|---|---|---|
| AI cost of the largest answer that the gateway allows from `claude-haiku-5-5` | 1,024 output tokens × 0.50 / 1,000,000 = 0.000512. The question's tokens come on top, at 0.10 per million | `MAX_OUTPUT_TOKENS` in `gateway/chat.py`, [config/prices.json](../config/prices.json) |
| AI cost of one demo answer | (7 × 0.10 + 44 × 0.50) / 1,000,000 = 0.0000227 | The row in the README's picture |
| Network fee charged for a wallet's first Layer 1 payment | 0.0003075 − 0.0000227 = 0.0002848, which is the estimate of 24,130 stroops × 0.118. Stellar took 9,333 stroops, 0.00011; the rest became credit. A wallet's second payment was charged 0.0001328 − 0.0000227 = 0.0001101 (row I-4a of TEST_CASES.md) | [3e89a184…](https://stellar.expert/explorer/testnet/tx/3e89a184b04e661d2768bb6adf5dbe6e188d6bdee066aa70deb1599a56647d5a), "Measured fee, Layer 1" in [STATUS.md](project/STATUS.md#on-testnet) |
| Network fee charged for a first Layer 2 payment | 0.0116482 − 0.0000227 = 0.0116255, which is 0.1 XLM × 0.118 = 0.0118 less a credit of 0.0001745. Stellar took 896,945 stroops, 0.0106 | [e87fbf22…](https://stellar.expert/explorer/testnet/tx/e87fbf2217f2ad0cefcb777296970e33c8bffd6535e5e5c4770f78e2830bca4d), the Layer 2 smoke test in [TEST_CASES.md](../requirements/TEST_CASES.md#11-run-log) |

So for the largest Claude Haiku answer, a first Layer 1 payment would be 36% network fee (0.0002848 of 0.0007968) and a later one about 18% (0.00011 of 0.00062). A first Layer 2 payment would be 96% network fee (0.0116255 of 0.0121375), and a later one about 64% (0.0009 of 0.0014). These shares are worked out, not measured: no answer of that size was paid. The design fits larger answers than the gateway allows today, or several answers per payment, which is built and switched off by default ([below](#five-answers-one-payment-each-or-one-payment-for-all)).

One demo answer has an AI cost of 0.0000227 test dollars. The network fee for it is about:

| | Allowance | Smart account |
|---|---|---|
| Usual payment | 0.00011 | 0.0009 |
| First payment of a new wallet or smart account | 0.00028 | up to 0.0118 |
| First payment after you change the budget | 0.00011 | 0.006 |

You are charged the most that Stellar could take for the payment, because the amount must be fixed before the payment is sent. What Stellar does not take is a credit that lowers your next charges. It is never paid out, so whoever leaves loses it. In the run above, the first payment from the smart account was charged a fee of 0.1 XLM and Stellar took 0.0896945, which left a credit of 0.0012160 test dollars. The first payment of a new wallet has no credit yet. With a smart account, a first payment also pays rent for storage on Stellar, and so does the next one after you removed access and allowed a new budget. That amount contains 10,000 stroops (0.001 XLM) for getting into a full ledger. In a quiet one, Stellar takes 100 of them. The network fee for one answer is never more than 0.1 XLM. That is 0.0118 test dollars at the fixed price in `config/prices.json`, which a smart account always uses. With the allowance, the runs of 28 December that are recorded here converted the fee at the feed's price of XLM, about $0.111. Since the decision of 29 December, built in `a3eea5b`, a payment in dollars uses the fixed price again. In the run above, the first payment was charged that much, less a credit of 0.0001745 from Layer 1. [DECISIONS.md](project/DECISIONS.md#the-recipient-limit-fr-16) has more measurements.

### Five answers: one payment each, or one payment for all

The engineer measured this on testnet on 29 December 2026, 01:47 to 01:52 UTC, with the demo model and DUSD: the same five questions each time, with an AI cost of 0.0001127 together. "Each" is `ANSWERS_PER_PAYMENT=1`, the default, and "together" is 5. The release manager read all 18 payments from Stellar's RPC server: each succeeded, and the fees and amounts below are the sums of what Stellar recorded. One stroop is 0.0000001 XLM.

| | Payments | Fee the network charged | Fee the user paid | The user paid in all | Transactions |
|---|---|---|---|---|---|
| Layer 1, each | 5 | 46,665 stroops | 0.0007260 | 0.0008387 | [6d312f4a…](https://stellar.expert/explorer/testnet/tx/6d312f4ad03d07a94bcdca4c8a1c779d9733fa9e00c638bac08816e766873599) [da2ed83d…](https://stellar.expert/explorer/testnet/tx/da2ed83d02a0e578b52f01454f66e2e818e90263d9cb34b24a47ad3678a4580c) [878d9299…](https://stellar.expert/explorer/testnet/tx/878d929954f5857a1f428e9dbb9f01232c1946232e284a45ab5387883383a9a2) [ac94423a…](https://stellar.expert/explorer/testnet/tx/ac94423a4e946577371d52baadc616cf33af46d5a59364c5af93549afdfbc82e) [dcaa42e7…](https://stellar.expert/explorer/testnet/tx/dcaa42e74ffec0f4dafedafacb06fa54f9ca0f1a04723e790d3802feeca77350) |
| Layer 1, together | 1 | 9,333 stroops | 0.0002848 | 0.0003975 | [b3c33517…](https://stellar.expert/explorer/testnet/tx/b3c33517ff0b68c67d1a367586068849161d2d6fda01a5247362f2aaf65d8b1a) |
| Layer 2, new account, each | 5 | 1,191,543 stroops | 0.0143421 | 0.0144548 | [d0ab786a…](https://stellar.expert/explorer/testnet/tx/d0ab786a160f226b724b6b4400431ed6cafe46f71f55359ceabd0d132f854af7) [3b16c288…](https://stellar.expert/explorer/testnet/tx/3b16c28890962267c71ad6217c190f26863e2dafe7dc62025914c53b1702b107) [52634048…](https://stellar.expert/explorer/testnet/tx/5263404813a105d22bb73758da6f9cbeb57c569e5b51d88048210bf7e05cfbfb) [bb43bff3…](https://stellar.expert/explorer/testnet/tx/bb43bff32abdadac1106c3d0733e40af2e52b9a10547ab496882c38a17e1ef79) [2b8fa478…](https://stellar.expert/explorer/testnet/tx/2b8fa478fc624f8533bdc8e00effba3f59149215955383101303e7ca6f39374d) |
| Layer 2, new account, together | 1 | 896,945 stroops | 0.0118000 | 0.0119127 | [a135c7f8…](https://stellar.expert/explorer/testnet/tx/a135c7f84c32cdb22d760e37f5219ff4913f36c26e0fbb838ee259ab228f925c) |
| Layer 2, account used before, each | 5 | 369,091 stroops | 0.0043559 | 0.0044686 | [16b97d7f…](https://stellar.expert/explorer/testnet/tx/16b97d7f79e86f3fa23bc552302c4737f82fdb5290a33b04f158193a23bbd8f1) [5827e17c…](https://stellar.expert/explorer/testnet/tx/5827e17c266ea254d80f0080f320ee9e654a2b313ba06a33b1bd189202e6a8d8) [2ed8e1ca…](https://stellar.expert/explorer/testnet/tx/2ed8e1ca11be64e8684313175450caaee6b94147e979991705b24dec28b121b1) [a1fb9623…](https://stellar.expert/explorer/testnet/tx/a1fb9623c020af99c37b1d608b9b54516c12a2877b9ff69b8759e5992c1fa18b) [ed89901f…](https://stellar.expert/explorer/testnet/tx/ed89901fd61e244cfb8e1254da4ace45cada2faeb392bbc2b75ff5ba570e4a91) |
| Layer 2, account used before, together | 1 | 73,591 stroops | 0, covered by a fee credit of 0.0011498 | 0.0001127 | [f19c6544…](https://stellar.expert/explorer/testnet/tx/f19c6544d37726bffbd89a32b8da39cac437faebed1660affab839506d049912) |

How to read it:

- **The first payment of a new smart account costs 896,945 stroops, about 0.09 XLM, whatever it carries.** So on a new account five answers in one payment save 25% of the network fee (896,945 against 1,191,543), and on an account used before four fifths (73,591 against 369,091). With the allowance it is also four fifths (9,333 against 46,665).
- **"Fee the user paid" is not the fee the network charged.** The user is charged the highest fee that the payment could cost, and the rest comes back as a credit on the next payment. That is why the last row shows no fee: the credit from that account's first payment covered it. "Account used before" is the same account as in the row "new account", five answers later.
- The fee the user paid is the amount paid less the AI cost of 0.0001127. The AI cost and the credit of 0.0011498 are the engineer's figures from the gateway's records. On the ledger we see the amounts only.

## What is unfinished, mocked or manual

**Simulated or done by hand**
- **The demo model is fake.** It returns fixed text, calls no AI and has an invented price. The model list, its answers and the page call it simulated. Its payments are real testnet transactions.
- **DUSD is our own test dollar**, issued by `demo.py`. It is not Circle's USDC.
- **The customer in the demo is a script** with a throwaway wallet. For the smart account, it uses a software key in place of a passkey. The page uses a real passkey.
- **By hand,** we copy the prices of the models and one price of XLM into `config/prices.json`, and top up our accounts at the AI companies. That XLM price converts the network fee of every payment in dollars (since `a3eea5b`; at `4952b6e`, with the allowance, only when no feed gave a fresh one). It is 0.118 dollars, copied on 26 December. Reflector's feed said 0.110777 on 29 December at 01:05 UTC, which is 6.1% lower, so the fee part of a dollar payment is converted 6.5% too high (0.118 / 0.110777 = 1.065) until someone updates the file. The AI cost is not affected.

**Not tested**
- **A passkey on a real device**, such as a fingerprint reader or a phone. We checked the page with Chrome's simulated one.
- **Safari, Firefox and Edge**, and the **Varial** wallet extension.
- **Windows and macOS.** GitHub runs the automated tests there for every push, on Windows with Python 3.11 and 3.13, and on macOS with 3.13 only since `39b28a8` (with both before; [`tests.yml`](../.github/workflows/tests.yml)): at `78c9589`, 398 passed on macOS, as on Ubuntu, and 390 on Windows, where 8 that need Unix signals, links or file modes are skipped. These tests are offline: no demonstration, page or testnet payment has run on macOS. On Windows, only Layer 1 has run, as it was on 27 December. Interruptions, a second start and the repair of `.venv` were tried on Linux only.
- **A smart account with a real AI model or with Circle's USDC.**
- **One payment for several answers: what came after its independent test.** A tester who wrote none of the code ran 42 rows at `9601b72` on 29 December: 38 passed and 4 failed. Three of the four are accepted and stated ([above](#one-payment-for-several-answers)). One, the default demonstration, was repaired after the test in `167f005`, and a second tester ran that repair, the command `--shared-payment` and the page with answers that wait at `178e718` on 29 December: 28 of 29 rows passed. Its one Fail, a demo run that collected an owed sixth answer without saying so, was repaired after it in `0915d53` (the demonstration leaves nothing owed now), and no tester has run that. Neither tester used a real model or a real passkey, or ran anything on Windows or macOS. Run by the engineer only: 19 answers in XLM paid before a request, which was answered then. Not run by anyone: a payment for several answers in EURC on testnet, and more than five answers per payment on testnet. [TEST_CASES.md](../requirements/TEST_CASES.md#shared-payment-the-independent-test) has the rows.
- **The OpenAI model.** Its adapter is tested only against sample replies written from OpenAI's documented format. Of the real models, only Claude Haiku 5.5 has answered: three questions, and each charge was checked against Anthropic's own token counts.
- **The repair after the independent test of Layer 3: in EURC by anyone but its engineer, and after a restart or for a debt collected later by anyone.** A tester who wrote none of the code tested Layer 3 at `4952b6e` on 28 and 29 December: 54 of 56 rows passed, one failed (H-13: a wrong XLM price at one feed set the fee of a dollar payment) and one was blocked. The repair and the three decisions of 29 December are built in `a3eea5b`, `971e26f` and `7890e10`. The engineer ran 382 automated tests (H-13 as the tester described it, and twelve cases around 5%), one answer each in DUSD and XLM on testnet with the amounts worked out by hand ([a338a906…](https://stellar.expert/explorer/testnet/tx/a338a9069772f88a829cb5426b10db00e9ba6c170afc6567749b6ea62996ab7c), [0093c1ed…](https://stellar.expert/explorer/testnet/tx/0093c1ed161e67064b7fe1b9ad6dbcd59ed815c525f2b75c01547b5f13934f66)), and the browser suites `assets`, `allowance`, `stale-price` and `eurc`. The engineer did not run a wrong feed live after the repair, nor Layer 2's page suites after these commits. A second tester who wrote none of the code ran both at `489404d` on 29 December, 00:27 to 00:40 UTC: 20 of 20 rows passed, H-13 among them, without a payment in EURC. The earlier commits after `4952b6e` were tested by the tester only with `python3 demo.py --test` and the browser suites `assets` and `allowance`. The Layer 3 transactions in this file are the engineers' own.
- **In Layer 3:** allowing and cancelling EURC from the page; a debt in EURC, and an EURC price that is old or has moved at the charge; a comparison of the feed's price with a public price site (FR-19c: not done, no public price site can be opened from our machine); on the page, a wallet with little more XLM than its account must keep (FR-19e); the Varial wallet; `DEMO_MODE=false`; and whether [Circle's faucet](https://faucet.circle.com) gives EURC on Stellar. The EURC in our tests came from testnet's own exchange.

**Limits**
- **You trust us for two things that Stellar cannot check:** the token counts, and an honest page. A changed page could ask your passkey to approve something else.
- **We trust each wallet for one answer,** or with `ANSWERS_PER_PAYMENT` above 1 for that many answers in each asset it has a permission for (measured: 8 answers with 5 per payment in two assets). Someone who cancels before we collect gets that answer free, and can do it again with a new wallet, because wallets are free to make. A free answer can cost us a network fee too. If the cancellation is already on Stellar when the gateway prepares the pull, Stellar's simulation refuses it and nothing is sent. If it arrives after that, the pull is sent, fails, still enters the ledger, and the gateway's account pays its network fee: the failed `transfer_from` of `--prove-cap` in [More on testnet](#more-on-testnet) cost its sender 8,717 stroops, about 0.0001 dollars. The answer stays as a debt, and it is collected first when the wallet asks again.
- **Unused credit is not paid back.** See [what a request costs](#what-a-request-costs).
- **The owner of a smart account can take the recipient limit off the rule after linking.** Neither the gateway nor the page notices. [DECISIONS.md](project/DECISIONS.md#layer-2) has this and other limits of Layer 2, and [those of the page](project/DECISIONS.md#layer-2-the-page).
- **A smart account can be managed only in the browser that made it**, and the page cannot move money back out of it.
- **The receiving account's key is on the same computer as the gateway**, in `data/receiver.json`. The gateway never opens it, but someone who takes over the computer could. In real use, it must be kept elsewhere.
- **The gateway sends one payment at a time, for all users together:** roughly one every five to ten seconds. Stellar numbers the transactions of the gateway's account in order, so they cannot overtake each other ([ARCHITECTURE.md, section 9](../requirements/ARCHITECTURE.md#9-design-decisions)). A wallet's next request waits for its own payment ([limits of the API](#use-it-from-your-code)), so with many users at once each waits longer, and a request that has waited 15 seconds is refused.
- **It is for one computer, not for the open internet.** There are no rate limits, and only one gateway runs in a folder.
- **The sign-in message names no site.** It holds the address, the network, a random number and an expiry, so a wallet cannot tell which site asks: it is for local use.
- **`/auth/challenge` and `/demo/fund` have no rate limit.** The limit of `/demo/fund` is per address: a new address is funded again, and an address that holds just under 5 DUSD gets 5 more, so it can hold just under 10 DUSD.
- **"Used" and "Limit" on the page come from this browser,** which remembers the limit that was set in it. The gateway reports only what is left. In another browser the page shows a dash for both.
- **The page cannot name the highest cost of a question before it is sent.** The gateway names it only when it refuses.
- **The gateway is one process.** It keeps a lock and the places for waiting requests of each wallet in memory and never removes them, so both tables grow with every new wallet until the next start.
- **Without an AI key only `demo-model` answers,** and its text is simulated. A real model needs [your own key](#switch-to-real-models-and-circles-usdc).
- **`stream` set to true, `temperature` and tools are refused** with 400, like every field outside the [limits of the API](#use-it-from-your-code).
- **The check before a request reserves the highest network fee, 0.1 XLM,** which is 0.0118 DUSD at the fixed price. A request is refused when less than that plus its highest AI cost is left of your limit, so about 0.012 DUSD of a limit stays unused.
- **The first payment of a new smart account costs about 0.09 XLM** of network fee, whatever it carries ([measured](#five-answers-one-payment-each-or-one-payment-for-all)).
- **`expires_ledger` in `/v1/usage` is always null with the allowance.** The token interface has no call that returns it.
- **The network fee of a payment in dollars is converted at a fixed XLM price,** 0.118 dollars, copied by hand into `config/prices.json` on 26 December ([above](#what-is-unfinished-mocked-or-manual)).
- **Testnet can be busy.** A step can then take over a minute. One that is "not confirmed" may still go through, so wait three minutes and look at the numbers first.
- **Testnet is reset two to four times a year** ([Stellar's page](https://developers.stellar.org/docs/networks) on 28 December: none left in 2026, no dates yet for 2027). After a reset the links here stop working, and the shared contracts are gone until their owners deploy them again.
- **Open faults and corrections that no tester has repeated yet:** [STATUS.md](project/STATUS.md#open-faults) lists them. Some are known limits of the page: a sentence can be out of date after a change in another tab or browser, and each new budget starts its own 24 hours.
- **EURC and XLM work with the allowance only.** With a smart account only the dollar can be paid. The page's code for budgets removes every other rule of the gateway, so a budget in XLM would close the one in dollars, and changing that would mean repeating the passkey tests. A rule per asset, which the plan asked for, is not built.
- **No feed at the start means dollars only until the next start.** If Reflector does not answer when the gateway starts, it offers only the dollar, and does not look again, also when the feed answers a second later. The gateway then does not show a wallet its open XLM permission. `python3 demo.py --cancel` and the page of a gateway with prices still close it.
- **The highest cost in EURC and XLM has 5% added,** so your limit and balance must be that much higher than the answer can cost. You are charged the cost at the price that the charge uses, without the 5%. At the charge the new price is used only if neither the asset's price nor the XLM price is more than 5% away from the one saved when the request was accepted; otherwise the saved price is used, as when the feed fails. 5% is counted as a part of the lower of the two prices. A debt collected later uses its saved price if the market moved more. At the tested commit `4952b6e` the new price was used whatever it was; the rule is built in `971e26f`. For EURC the network fee part can be up to 10.25% above the accepted one, when XLM rises and EURC falls by 5% each. The total passes the stated highest cost only if the fee is near its maximum of 0.1 XLM.
- **The price of EURC is the feed's,** $1.067 on 28 December, whatever a euro costs elsewhere. Testnet's feeds may differ from real prices. EURC has a single price source: RedStone has a price for XLM only, so nothing checks EURC's.
- **A row in dollars shows no price on the page.** The API returns it (`xlm_usd`).
- **The header `X-Payment-Asset` sent twice** is read as its first value, not refused.
- **A wallet that owes XLM is blocked** if the same `data` folder is then run with a smart account.
- **A stranger cannot try EURC.** Testnet has almost no EURC to buy: our test wallet got 0.10 EURC for 43.8 XLM on testnet's own exchange, and we did not test whether Circle's faucet gives EURC on Stellar. So the demo pays in XLM, and the simulated customer never pays in EURC. We paid answers in EURC on testnet on 28 December: the two rows in [More on testnet](#more-on-testnet). `--prove-cap` is about the dollar only.

**To settle before any real use**
- **The smart account contracts have not been audited in the versions used here.** [The kit's security page](https://github.com/stellar/smart-account-kit/blob/main/SECURITY.md) says that OpenZeppelin's audit covers an earlier version and that the kit itself has had none. The recipient policy is newer still: it is in OpenZeppelin's release candidate v0.9.0-rc.1, not in a full release.
- **Reselling model access.** [Anthropic's terms](https://www.anthropic.com/legal/commercial-terms?facet2=pdf) forbid it without approval, and [OpenAI's](https://openai.com/policies/business-terms) forbid reselling access to an account. A real service would need an agreement with each AI company, or serve models that it hosts itself. This project has neither.

## Code

| Path | What is in it |
|---|---|
| `gateway/` | The server. `chat.py` runs a request, `billing.py` does prices and charge states, `rates.py` reads the price feeds |
| `gateway/payments/` | `base.py` is the payment interface, `allowance.py` is Layer 1, `smart_account.py` is Layer 2, and `linking.py` connects a wallet to its smart account |
| `web/` | The page, in plain JavaScript. Allowing and cancelling are in `src/permission/` |
| `customer/` | The simulated customers. The gateway never imports them |
| `tools/` | Testnet setup, and the checks that Stellar enforces the limits |
| `tests/` | Automated tests. `fake_payment.py` is the payment in memory that they use. `browser/` drives the page in Chrome |
| `requirements.in`, `requirements.txt` | The six direct Python packages with their versions, and the exact versions of all packages, compiled from the first with the command in its first lines |
