# Submission

The final text, written on 29 December 2026 at 01:16 UTC for `main` with all three layers (`ec98fc2`, since 01:02 UTC). The description was brought up to date on 29 December 2026 after one payment for several answers was merged into `main` (`6cf938b`). Nothing has been submitted. The two founders fill in the form on DoraHacks themselves. Nobody else touches it.

## Project name

PerAnswer

The founders chose this name on 29 December 2026. The page and the title of [README.md](../../README.md) use it too. The requirements documents keep the working title, "Pay-as-you-go AI gateway on Stellar".

## One-line summary

One address for several AI models, with each answer paid from the user's own Stellar account after it arrives, in dollars, EURC or XLM, within a limit that Stellar enforces.

## Description

AI agents can run up a bill before anyone notices, and the limit usually sits in a provider's dashboard or in the app's own code. PerAnswer puts it on Stellar.

Each AI answer is paid on Stellar, from the user's own smart account, for the tokens it used. The user sets a daily budget once, under a passkey. After that no answer needs another signature, and Stellar itself refuses a payment above the budget or to another address. Billing comes after the answer, when its price is known. There is no deposit, only a small fee credit.

The gateway is one address for models of several AI companies, with no account or card at each. Layer 1: the wallet approves a total on the token contract, and the gateway pulls each cost. Layer 2: the smart account, where the gateway's key may only transfer one token to one address, within the budget, until a date. Layer 3: an allowance also pays in EURC or XLM, at a price from feeds on Stellar. With one setting, one payment covers several answers: for five, testnet charged a fifth of the network fee, or three quarters on a new smart account. The default is one payment per answer.

Stellar testnet only, with a demo model and a test dollar. We wrote no smart contract: the smart account and its policies are OpenZeppelin's, unaudited in these versions. The network fee is a large part of every bill. No real passkey device or Varial wallet has been tried.

## Repository

<https://github.com/yazanmuhsen/stellar-ai-gateway>, branch `main`, MIT licence.

## Contracts and key transactions

All on Stellar testnet. They are the ones in [README.md](../../README.md#what-each-layer-does), and the two token contracts of Layer 3.

| Contract | Address |
|---|---|
| Recipient policy | [`CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS`](https://stellar.expert/explorer/testnet/contract/CDG4KCV4A7WEV4RKGJMYCCBCGX7WMQN3H5VOT5UV4IMYJBPYYQE2SKIS) |
| Daily budget policy | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) |
| Passkey verifier | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| Gateway key verifier | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |
| Reflector's price feed: XLM and EURC in dollars | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| RedStone's price feed: the second price of XLM | [`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`](https://stellar.expert/explorer/testnet/contract/CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3) |
| EURC token, Circle's on testnet | [`CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ`](https://stellar.expert/explorer/testnet/contract/CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ) |
| XLM token, built into the network | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

OpenZeppelin wrote the first four programs. The Smart Account Kit team deployed all but the recipient policy, which we deployed unchanged. The feeds are Reflector's and RedStone's own.

| What | Transaction | On Stellar, UTC |
|---|---|---|
| Layer 1: payment for one answer, 0.0003075 test dollars | [3e89a184…](https://stellar.expert/explorer/testnet/tx/3e89a184b04e661d2768bb6adf5dbe6e188d6bdee066aa70deb1599a56647d5a) | Succeeded, 28 December, 18:43:11 |
| Layer 1: payment above the limit | [670ad8dd…](https://stellar.expert/explorer/testnet/tx/670ad8dd48fdf57cbc38f91b00631d9135fc702755a5883c35e75efd7ad0d5a9) | Failed as intended, error 9, 28 December, 18:44:21 |
| Layer 2: payment for one answer, 0.0116482 test dollars | [e87fbf22…](https://stellar.expert/explorer/testnet/tx/e87fbf2217f2ad0cefcb777296970e33c8bffd6535e5e5c4770f78e2830bca4d) | Succeeded, 28 December, 18:45:06 |
| Layer 2: payment above the daily budget | [5f795214…](https://stellar.expert/explorer/testnet/tx/5f795214fd423206bebf0ace13a9372157744016320276b5e1a110519c58cee5) | Failed as intended, error 3221, 28 December, 18:45:21 |
| Layer 2: payment to another address | [78bf961b…](https://stellar.expert/explorer/testnet/tx/78bf961be1e9ddb5307050a221667c5f8ee7b5793aa95deba917a30561af01f5) | Failed as intended, error 3245, 28 December, 18:45:31 |
| Layer 2: access removed | [36d8df29…](https://stellar.expert/explorer/testnet/tx/36d8df2936ea34bc347ec0b53897d356814a03fcf1579244c8509f2372508590) | Succeeded, 28 December, 18:45:36 |
| Layer 3: payment for one answer in XLM | [4cd10128…](https://stellar.expert/explorer/testnet/tx/4cd101280c14f5d3af3c554d82e58d5c450a4740d4118b59a1e4e69e072c57d9) | Succeeded, 28 December, 22:44:01 |
| Layer 3: payment for one answer, 0.0002717 EURC, through the API | [8971bcb1…](https://stellar.expert/explorer/testnet/tx/8971bcb123810a5b691e53770bdcc30edf4fcec5eb6575f2f7ed65e5433737ad) | Succeeded, 28 December, 22:44:06 |
| Layer 3: payment for one answer, 0.0001185 EURC, from the page | [f47bb9d3…](https://stellar.expert/explorer/testnet/tx/f47bb9d3b2f67ce8287efd5460445618681dfefaf209aa93baef5d9d1a06a0b7) | Succeeded, 28 December, 23:20:21 |
| The README's picture: 0.0025888 XLM | [2b948eb9…](https://stellar.expert/explorer/testnet/tx/2b948eb9ae99a275275a8f751d5f448e134e815c5e0a8781f4c37da851559d89) | Succeeded, 29 December, 14:53:36 |
| The README's picture: 0.0003075 test dollars | [d3147620…](https://stellar.expert/explorer/testnet/tx/d314762050460d7d2cca7668dccd53163ec6945171700ae8c8030ab8561f9737) | Succeeded, 29 December, 14:53:46 |

**How these were checked.** On 29 December between 01:09 and 01:16 UTC, each of the eleven transactions was read again from Stellar's RPC server with `getTransaction`, and each of the eight contracts with `getLedgerEntries`. The last column is what the server answered, and all eight contracts exist. On 29 December at about 16:30 UTC every transaction linked here and in the README was read once more, with the two of the README's new picture. The server keeps transactions for about seven days. The links themselves were not opened: the computer that wrote this file cannot reach stellar.expert.

## What the founders do by hand

Do them in this order. Only you can do them: each needs your computer, a browser, a device, a key or your account.

1. **Update your computer.** In the project's folder: `git checkout main`, then `git pull`. `git log -1` must show the commit that the lead names as the last one.
2. **Run it from a fresh clone on Windows.** The three lines under "How to run" in the README, with `py demo.py`, then `py demo.py --smart-account`, then `py demo.py --test`. `py demo.py` has eight steps, and step 6 pays one answer in XLM and prints the price used and its time. If it says "Left out the payment in XLM (steps 5 and 6): the gateway offers no payment in XLM now.", write that down. Layer 2 has never run on Windows. Write down what failed, word for word.
3. **Open every explorer link in a browser:** the eight contracts and eleven transactions above. Each must open and show the result in the table. Our computer could not open stellar.expert. Every hash and contract was confirmed on Stellar's own RPC server instead.
4. **Test a passkey on a real device:** [L2_PASSKEY_TEST.md](L2_PASSKEY_TEST.md), about 15 minutes. Nobody has done it. So far only a software key and Chrome's simulated device were used.
5. **Test the Varial wallet** with Circle's testnet USDC: [WALLET_TEST.md](WALLET_TEST.md), about 15 minutes. Nobody has done it either.
6. **Compare the feed's prices with a public price site (FR-19c).** Run `py demo.py --serve`, open <http://localhost:8000>, choose XLM under **Pay in**, allow 1.00 and ask once. The row shows the price of 1 XLM and when it was published. Compare it with the XLM price on a public price site at that time. For EURC, compare the euro's price in dollars with what the feed said on 28 December at 22:44 UTC: 1.0672 dollars for 1 EURC. More than about 5% apart is worth a note to the lead. No public price site opens from our computer, so nobody has compared them.
7. **Ask a real model through Layers 2 and 3.** Put your Anthropic key into `.env` as `ANTHROPIC_API_KEY`, start again, and ask `claude-haiku-5-5` once from a smart account (`py demo.py --serve --smart-account`) and once paid in XLM (`py demo.py --serve`). This costs real money at Anthropic, well under a cent. We had no key in this session, so no paid call was made here. With a real model only Layer 1 has run ([VERIFICATION.md](VERIFICATION.md)).
8. **OpenAI's adapter, if you get a key.** Put it into `.env` as `OPENAI_API_KEY` and ask `gpt-6-luna` once. This adapter has never run against the real service.
9. **Check the pages that we could not open.** OpenAI's [business terms](https://openai.com/policies/business-terms): that they still forbid reselling access to an account, as the README says. Anthropic's [terms](https://www.anthropic.com/legal/commercial-terms?facet2=pdf) opened here, so only look again. [Circle's faucet](https://faucet.circle.com): whether it gives EURC on Stellar testnet, which we do not know. If it does, tell the lead: the README says that a stranger cannot try EURC.
10. **Open the repository in a private browser window:** <https://github.com/yazanmuhsen/stellar-ai-gateway>. It must open without signing in, and show the README with its picture and the MIT licence.
11. **Decide on a video.** Our digest of the hackathon's pages says that a demo video is optional. Read the rules on DoraHacks once more. If you make one, show `py demo.py` and the page, and keep `.env`, the folder `data/` and any token that starts with `sgw_` off the screen.
12. **Tell the lead what steps 2 to 9 found,** so that the README's sentences on what is untested can be corrected before you submit. If a step was not done, its sentence stays as it is.
13. **Fill in the DoraHacks form.** Paste the name, the summary, the description and the repository address from this file. Compare the project name that DoraHacks shows with the README's title. If they differ, tell the lead which one stays before you submit.
14. **Submit before 1 January 2027, 17:00 UTC,** which is 20:00 in Amman. The first deadline was 29 December, 20:00 UTC, and DoraHacks shows the extension. The countdown on DoraHacks is the official clock, and late submissions are not taken.
15. **Open the submission and click every link in it.** Then tell the lead, who records it as SUB-8.
16. **Push nothing after the deadline.** The repository is judged as it stands then.
