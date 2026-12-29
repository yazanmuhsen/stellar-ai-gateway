# PerAnswer: pay-as-you-go AI gateway on Stellar

One address for several AI models, each answer paid from your own Stellar account. **Stellar testnet only:** nothing in it has real value.

**Who it is for**
- Builders of apps or agents that call AI models, who want a spending limit that the network enforces.
- Developers who want one address for several models, paid from their own wallet, with no account or card at each AI company.

**What happens**
1. Sign in with a wallet.
2. Set a limit once: an allowance, or a daily budget in your own smart account under your passkey.
3. Every answer is charged for the tokens it used, after it arrives, without another signature.
4. The gateway checks your limit before it calls a model. Stellar refuses a payment above it, or from the smart account to another address.
5. Cancel on Stellar, [without us](docs/DETAILS.md#cancel-without-the-gateway).

**What is new here for Stellar**
- **A smart account that pays by the token, after the answer.** The gateway is a limited signer on OpenZeppelin's smart account ([`smart_account.py`](gateway/payments/smart_account.py)). Stellar itself enforces a daily budget and one recipient: it refused a payment [above the budget](https://stellar.expert/explorer/testnet/tx/5f795214fd423206bebf0ace13a9372157744016320276b5e1a110519c58cee5) and one [to another address](https://stellar.expert/explorer/testnet/tx/78bf961be1e9ddb5307050a221667c5f8ee7b5793aa95deba917a30561af01f5). Each answer is billed after it arrives, by its tokens ([payment](https://stellar.expert/explorer/testnet/tx/e87fbf2217f2ad0cefcb777296970e33c8bffd6535e5e5c4770f78e2830bca4d), [`gateway/chat.py`](gateway/chat.py)), with no deposit, only a small [fee credit](#what-is-unfinished-mocked-or-untested).
- **How that differs.** [x402 on Stellar](https://developers.stellar.org/docs/build/agentic-payments/x402) pays a fixed price before the answer; here the price is known only after it. x402 and [MPP](https://developers.stellar.org/docs/build/agentic-payments/mpp/charge-guide) are open protocols, which ours is not: [comparison and sources](docs/DETAILS.md#other-ways-to-pay).
- **The prices of XLM and EURC read from price feeds on Stellar at the charge** ([`gateway/rates.py`](gateway/rates.py), [payment in XLM](https://stellar.expert/explorer/testnet/tx/4cd101280c14f5d3af3c554d82e58d5c450a4740d4118b59a1e4e69e072c57d9)).
- **OpenAI's API for plain text questions,** so existing code changes only the address and the key: [`examples/chat.py`](examples/chat.py) asks one question, and [`examples/agent.py`](examples/agent.py) asks until the gateway refuses or 20 questions are done ([how](docs/DETAILS.md#use-it-from-your-code)). `content` may be a string or a list of text parts. `temperature`, `stream`, tools and images are refused, and an answer is at most 1,024 tokens.

## How to run

**You need** Python 3.11 or later, Node.js 22.12 or later, Git and internet. Debian and Ubuntu need `python3-venv`. No wallet, AI key or account.

```
git clone https://github.com/yazanmuhsen/stellar-ai-gateway.git
cd stellar-ai-gateway
python3 demo.py
```

| Command | What it shows |
|---|---|
| `python3 demo.py` | An allowance, paid in dollars and XLM |
| `python3 demo.py --smart-account` | A smart account with a daily budget |
| `python3 demo.py --runaway-agent` | An agent that asks without end, stopped by its daily budget |
| `python3 demo.py --shared-payment` | Five answers in one payment |
| `python3 demo.py --test` | The 459 automated tests |

On Windows, write `py`, not `python3`. The first run takes one to three minutes. In the first command a simulated customer signs in, sets a limit, asks two questions, pays for a third in XLM, cancels and is refused. The page stays at <http://localhost:8000> until Ctrl+C. Stop one demo before starting another.

![The page with two paid answers](docs/page.png)

*Testnet, 29 December 2026, 14:53 UTC. Simulated: the model's answer and DUSD, our test dollar. Real: the payments in [XLM](https://stellar.expert/explorer/testnet/tx/2b948eb9ae99a275275a8f751d5f448e134e815c5e0a8781f4c37da851559d89) and [DUSD](https://stellar.expert/explorer/testnet/tx/d314762050460d7d2cca7668dccd53163ec6945171700ae8c8030ab8561f9737).*

`demo.py` writes `.env` with new testnet keys. You can change:

| Variable | Meaning |
|---|---|
| `PAYMENT_METHOD=allowance` | Or `smart_account` |
| `OPENAI_API_KEY=your-openai-key` | Optional, adds `gpt-6-luna` |
| `ANTHROPIC_API_KEY=your-anthropic-key` | Optional, adds `claude-haiku-5-5` |

[All settings](docs/DETAILS.md#settings).

**Limits.** A wallet gets one answer at a time; three more wait. The gateway sends one payment at a time for everyone, about every five to ten seconds, so with several wallets a request can wait 15 seconds, then get 429 `previous_charge_pending`.

## What each layer does

**Layer 1.** Your wallet approves a total until a date on the token contract, and the gateway pulls each cost with `transfer_from`.

**Layer 2.** The gateway's key may only `transfer` one token from your smart account to our receiving address, within a daily budget, until a date.

**Layer 3.** With the allowance you can pay in EURC or XLM: choose it under **Pay in**, or send `X-Payment-Asset`. The price comes from Reflector's feed ([`CCYOZJCO…`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63)), and every XLM price used must be within 2% of RedStone's ([`CBIHT4HV…`](https://stellar.expert/explorer/testnet/contract/CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3)). Your limit must cover 5% more than the highest cost. [How](docs/DETAILS.md#how-each-layer-works).

**A stranger cannot try EURC:** testnet has almost none to buy. We paid in EURC on 28 December, [through the API](https://stellar.expert/explorer/testnet/tx/8971bcb123810a5b691e53770bdcc30edf4fcec5eb6575f2f7ed65e5433737ad) and [from the page](https://stellar.expert/explorer/testnet/tx/f47bb9d3b2f67ce8287efd5460445618681dfefaf209aa93baef5d9d1a06a0b7).

| On testnet, 28 December 2026 | Layer 1 | Layer 2 |
|---|---|---|
| Payment | [3e89a184…](https://stellar.expert/explorer/testnet/tx/3e89a184b04e661d2768bb6adf5dbe6e188d6bdee066aa70deb1599a56647d5a) | [e87fbf22…](https://stellar.expert/explorer/testnet/tx/e87fbf2217f2ad0cefcb777296970e33c8bffd6535e5e5c4770f78e2830bca4d) |
| Above the limit, **refused by Stellar** | [670ad8dd…](https://stellar.expert/explorer/testnet/tx/670ad8dd48fdf57cbc38f91b00631d9135fc702755a5883c35e75efd7ad0d5a9) | [5f795214…](https://stellar.expert/explorer/testnet/tx/5f795214fd423206bebf0ace13a9372157744016320276b5e1a110519c58cee5) |
| To another address, **refused by Stellar** | no such limit | [78bf961b…](https://stellar.expert/explorer/testnet/tx/78bf961be1e9ddb5307050a221667c5f8ee7b5793aa95deba917a30561af01f5) |
| Access removed | [1f6db51e…](https://stellar.expert/explorer/testnet/tx/1f6db51e66c71b1b9daca8ea9c55b6950279e197d4fa90e8b9a77bd12e2a2433) | [36d8df29…](https://stellar.expert/explorer/testnet/tx/36d8df2936ea34bc347ec0b53897d356814a03fcf1579244c8509f2372508590) |

| Contract on testnet, 28 December 2026 | Address |
|---|---|
| Recipient policy | [`CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS`](https://stellar.expert/explorer/testnet/contract/CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS) |
| Daily budget policy | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) |
| Passkey verifier | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| Gateway key verifier | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |

**We wrote no smart contract.** OpenZeppelin wrote [these programs](https://github.com/OpenZeppelin/stellar-contracts) and the smart account. The [Smart Account Kit](https://github.com/stellar/smart-account-kit) team deployed all but the recipient policy, which we deployed unchanged. [Versions and sources](docs/DETAILS.md#credits).

## What is unfinished, mocked or untested

**Costs and trust**

**The network fee is a large part of every bill.** Five short answers, 0.0001127 DUSD of AI together, on testnet, 29 December 2026:

| | Network fee, five payments | one payment | User paid, five payments | one payment |
|---|---|---|---|---|
| Layer 1 | 46,665 stroops ([first](https://stellar.expert/explorer/testnet/tx/6d312f4ad03d07a94bcdca4c8a1c779d9733fa9e00c638bac08816e766873599)) | 9,333 ([b3c33517…](https://stellar.expert/explorer/testnet/tx/b3c33517ff0b68c67d1a367586068849161d2d6fda01a5247362f2aaf65d8b1a)) | 0.0008387 DUSD | 0.0003975 |
| Layer 2, new account | 1,191,543 ([first](https://stellar.expert/explorer/testnet/tx/d0ab786a160f226b724b6b4400431ed6cafe46f71f55359ceabd0d132f854af7)) | 896,945 ([a135c7f8…](https://stellar.expert/explorer/testnet/tx/a135c7f84c32cdb22d760e37f5219ff4913f36c26e0fbb838ee259ab228f925c)) | 0.0144548 | 0.0119127 |
| Layer 2, account used before | 369,091 ([first](https://stellar.expert/explorer/testnet/tx/16b97d7f79e86f3fa23bc552302c4737f82fdb5290a33b04f158193a23bbd8f1)) | 73,591 ([f19c6544…](https://stellar.expert/explorer/testnet/tx/f19c6544d37726bffbd89a32b8da39cac437faebed1660affab839506d049912)) | 0.0044686 | 0.0001127 |

A new smart account's first payment costs about 0.09 XLM whatever it carries. So one payment for five saves 25% of the network fee there, and four fifths otherwise. In the last cell an earlier credit covered the fee. The default is one payment per answer (`ANSWERS_PER_PAYMENT=1`). [Arithmetic](docs/DETAILS.md#what-a-request-costs).

- **We charge the highest possible fee, up to 0.1 XLM, and credit the difference to your next charge.** If you leave, you lose that credit: 0.0012 test dollars after a first Layer 2 payment. So "no deposit" is not wholly exact.
- **The gateway adds no margin today:** [`config/prices.json`](config/prices.json) is the operator's own price table, so a service would set its margin there.
- **You trust us** for the token counts and an honest page. In Layer 1, whoever steals the gateway's key could send what is left of each allowance anywhere.
- **The contracts are [unaudited](https://github.com/stellar/smart-account-kit/blob/main/SECURITY.md)** in these versions.
- **Reselling model access** needs approval by [Anthropic](https://www.anthropic.com/legal/commercial-terms?facet2=pdf), and [OpenAI](https://openai.com/policies/business-terms) forbids reselling access to an account. We have no agreement.
- **One answer per wallet can stay unpaid,** and wallets are free to make. With N answers per payment it is up to N in each asset. [More](docs/DETAILS.md#one-payment-for-several-answers).

**Mocked or manual**
- The demo model returns fixed text. Its payments are real.
- DUSD is our own test dollar. We copy the model prices and one XLM price by hand. On 29 December that price, and so the fee part of a dollar payment, was about 6% above the feed's.
- The scripted Layer 2 customer uses a software key, not a passkey.

**Not tested or not built**
- **A real passkey and the Varial wallet.** The page's checks used Chrome's virtual authenticator.
- **The OpenAI adapter against the real service.** Claude Haiku 5.5 answered three questions, in Layer 1.
- **Layer 3 with a smart account:** allowance only. EURC has one price source, nobody compared the feed with a public price site, and no independent tester paid in EURC after Layer 3's last repair.
- **One payment for several answers** in EURC, with a real model or with a real passkey. No independent tester ran its last repair, to the demonstration.
- **Windows and macOS:** only the automated tests run there, on GitHub [for every push](.github/workflows/tests.yml). No demo, page or testnet on macOS; on Windows only Layer 1, on 27 December.

## Map

- **For developers:** [docs/DETAILS.md](docs/DETAILS.md) with [every limit](docs/DETAILS.md#what-is-unfinished-mocked-or-manual), [AGENTS.md](AGENTS.md), [requirements/ARCHITECTURE.md](requirements/ARCHITECTURE.md).
- **The project's record:** [status and open faults](docs/project/STATUS.md#open-faults), [decisions](docs/project/DECISIONS.md), [tests](requirements/TEST_CASES.md).

[MIT licence](LICENSE). The page's two fonts, Bricolage Grotesque and JetBrains Mono, are under the [SIL Open Font License](web/src/fonts).
