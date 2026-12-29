# Working on this project

For anyone who changes the code, with or without a coding agent. [README.md](README.md) says what the project does.

## Set up, run and test

You need Python 3.11 or later, Node.js 22.12 or later and an internet connection. On Windows, write `py` in place of `python3`.

| Command | What it does |
|---|---|
| `python3 demo.py` | The first run installs everything, creates testnet accounts and writes `.env`. Every run starts the gateway and a simulated customer who pays from an allowance |
| `python3 demo.py --smart-account` | The same, paid from a smart account |
| `python3 demo.py --runaway-agent` | A smart account with a small daily budget, and an agent that asks the same question until the budget stops it |
| `python3 demo.py --shared-payment` | The first, with five answers in one payment |
| `python3 demo.py --serve` | The gateway and the page at <http://localhost:8000>, without the customer. Add `--smart-account` for the page with a passkey |
| `python3 demo.py --test` | The 459 automated tests, in about 30 seconds on Linux and about two minutes on Windows. They need no network after the first run |

`tests/browser` checks the page in Google Chrome against testnet. The first lines of `page.mjs` say how to run it. It reads these variables:

| Variable | Meaning |
|---|---|
| `PAGE` | The gateway's address, if its `PORT` is not 8000 |
| `WALLET` | For the suite `eurc`: a file `{"address", "secret"}` of a testnet wallet that holds EURC and allows the gateway some. It holds a key, so keep it in `data/` |
| `SCREENSHOT` | A file for a picture of the page with receipts in two assets, taken by the suite `assets` |
| `CHROME`, `CHROME_FLAGS` | The browser's path, and extra flags separated by spaces |

`PRICE_MAX_AGE_SECONDS` in `.env` (900, from 1 to 3600) is the oldest price of EURC or XLM that the gateway charges with. The suite `stale-price` needs it at 1.

`ANSWERS_PER_PAYMENT` in `.env` (1, from 1 to 20) is how many answers of a wallet in one asset one payment covers. `PAY_AFTER_SECONDS` (60, from 5 to 3600) is how long the oldest answer waits before fewer are paid together. With 1, every answer has its own payment and no timer runs: keep that path as it is. The functions for several answers have "group" in their name, in `gateway/billing.py` and `gateway/store.py`, and their tests are in `tests/test_shared_payment.py`.

## Where things are

- `demo.py` sets up, starts and stops everything.
- `gateway/chat.py` runs one question from start to finish. `gateway/billing.py` has prices and charges. `gateway/rates.py` reads the prices of XLM and EURC from the price feeds on Stellar.
- `gateway/payments/` has one class for each layer. Both follow the interface in `base.py` and send a payment again while testnet is busy. The payment that the tests use in memory is `tests/fake_payment.py`. `gateway/sending.py` does the same for every transaction that does not pay for an answer.
- `web/src/` is the page. `web/src/permission/` has one file for each layer.
- `requirements.in` names the six direct Python packages and their versions. `requirements.txt` is compiled from it, and its first lines give the command.
- `examples/` has two programs that call the gateway with OpenAI's library: `chat.py` asks one question, and `agent.py` asks until the gateway refuses or 20 questions are done.
- `customer/` has the simulated customers. `tools/` creates the testnet accounts and checks that Stellar enforces the limits.
- `docs/DETAILS.md` has what README.md leaves out: more commands, proofs, costs and every known limit.
- `requirements/` says what to build and how to test it. `docs/project/DECISIONS.md` has the choices we made and why. Add yours.
- `docs/project/` is the record of the project: the plan, the status, the decisions, the checks and the text of the submission. Nothing there is needed to run or change the code.

## Rules

1. Stellar testnet only. The gateway refuses to start on another network.
2. Money is an `int` in units of 0.0000001, or a `Decimal`. Never a float.
3. Secrets stay in `.env` and `data/`, which Git ignores. Never print, log or commit one.
4. The gateway never opens `data/receiver.json`, and never imports `customer/`.
5. Only `gateway/main.py` names a payment class. `tests/test_structure.py` checks rule 1, this rule and the file in rule 4.
6. Use `demo-model` in tests. The other models cost real money.
7. Every command must work on Windows, macOS and Linux.
8. Format and check Python with ruff 0.16.9, which the project does not install: `ruff format .`, then `ruff check .`. `ruff.toml` has the settings: lines of 100 columns and ruff's default rules. GitHub runs `ruff format --check .`, `ruff check .` and the tests for every push: `.github/workflows/tests.yml`. A newer push to the same branch cancels the run of the older one.
