"""The simulated customer of Layer 2: its money is in a smart account with a daily budget.

This scripted demo uses a software key in place of a passkey. The page uses a real passkey.

Like customer/simulated.py, it uses only the gateway's public API and Stellar. It borrows the
signing functions from the gateway's code, because the owner signs in the same format.
"""

import argparse
import json
import subprocess
import sys
from decimal import Decimal

import openai
import requests
from stellar_sdk import Account, Keypair, SorobanServer, TransactionBuilder, scval
from stellar_sdk.contract import AssembledTransaction, ContractClient
from stellar_sdk.contract.exceptions import SimulationFailedError

from customer.simulated import (
    EXPLORER,
    GRANT_UNITS,
    KEY_FILE,
    SEVEN_DAYS_IN_LEDGERS,
    ask,
    openai_client,
    post,
    say_if_still_open,
    show_paid_answers,
    show_refusal,
    show_shared_payment,
    sign_in,
    wait_until_paid,
)
from gateway.patient_client import PatientClient
from gateway.payments.allowance import INCLUSION_FEE_STROOPS, TRANSACTION_LIFETIME_SECONDS
from gateway.payments.smart_account import (
    SIGNATURE_LIFETIME_LEDGERS,
    ed25519_signer,
    smart_account_signer,
)
from gateway.plain_errors import plain_errors
from gateway.sending import submit
from gateway.settings import ROOT, load_settings
from tools.testnet import write_private_file

# What --cancel needs while the gateway is off: the account, its rule, its owner's key and the
# gateway's public settings. Gateway code never opens it.
ACCOUNT_FILE = ROOT / "data" / "demo_smart_account.json"
CONTRACT_EXPLORER = "https://stellar.expert/explorer/testnet/contract/"
ONE_DAY_IN_LEDGERS = 17_280
# 0.03 a day. The first payment of a new account takes about 0.012, and the gateway refuses when
# less than about 0.012 is left. What is between them pays for a few answers more.
RUNAWAY_BUDGET_UNITS = 300_000
RUNAWAY_MOST_ANSWERS = 30  # so that a fault in the limit cannot keep this demonstration going
RUNAWAY_QUESTION = "The tool failed. What should I try next?"
OWNER_RULE = 0  # the account's default rule, which only its owner can sign for


class SmartAccount:
    """A smart account and its owner. The customer's ordinary wallet pays the network fees."""

    def __init__(self, config: dict, address: str, owner: Keypair):
        self.address = address
        self._config = config
        self._owner = owner
        self._wallet = load_wallet()

    @classmethod
    def create(cls, config: dict) -> "SmartAccount":
        wallet, owner = load_wallet(), Keypair.random()
        first_signer = ed25519_signer(config["ed25519_verifier"], owner)
        no_policies = scval.to_map({})
        transaction = TransactionBuilder(
            Account(wallet.public_key, 0),  # simulate() reads the real sequence number
            config["network_passphrase"],
            base_fee=INCLUSION_FEE_STROOPS,
        ).set_timeout(TRANSACTION_LIFETIME_SECONDS)
        transaction.append_create_contract_op(
            config["account_wasm_hash"],
            wallet.public_key,
            [scval.to_vec([first_signer]), no_policies],
        )
        server = SorobanServer(config["rpc_url"], PatientClient())
        address = submit(AssembledTransaction(transaction, server, wallet).simulate())
        return cls(config, scval.from_address(address).address, owner)

    def add_gateway_rule(self, name: str, budget_units: int) -> tuple[int, str]:
        """Let the gateway take a budget a day of one token, for seven days, to one address."""
        server = SorobanServer(self._config["rpc_url"], PatientClient())
        latest = server.get_latest_ledger().sequence
        gateway = Keypair.from_public_key(self._config["gateway_address"])
        daily_budget = scval.to_struct(
            {
                "period_ledgers": scval.to_uint32(ONE_DAY_IN_LEDGERS),
                "spending_limit": scval.to_int128(budget_units),
            }
        )
        receiver = scval.to_address(self._config["receiver_address"])
        policies = {
            scval.to_address(self._config["spending_limit_policy"]): daily_budget,
            scval.to_address(self._config["recipient_policy"]): scval.to_struct(
                {"recipients": scval.to_vec([receiver])}
            ),
        }
        token = scval.to_address(self._config["assets"][0]["contract"])
        rule, link = self._call_as_owner(
            "add_context_rule",
            [
                scval.to_enum("CallContract", token),
                scval.to_string(name),
                scval.to_uint32(latest + SEVEN_DAYS_IN_LEDGERS),
                scval.to_vec([ed25519_signer(self._config["ed25519_verifier"], gateway)]),
                scval.to_map(policies),
            ],
        )
        return rule["id"], link

    def remove_rule(self, rule_id: int) -> str:
        _, link = self._call_as_owner("remove_context_rule", [scval.to_uint32(rule_id)])
        return link

    def save(self, rule_id: int) -> None:
        saved = {
            "account": self.address,
            "rule_id": rule_id,
            "owner_secret": self._owner.secret,
            "config": self._config,
        }
        write_private_file(ACCOUNT_FILE, json.dumps(saved, indent=2))

    def _call_as_owner(self, function: str, args: list) -> tuple:
        """Call the account with its owner's approval. Returns the answer and a link."""
        client = ContractClient(
            self.address,
            self._config["rpc_url"],
            self._config["network_passphrase"],
            PatientClient(),
        )
        call = client.invoke(
            function,
            args,
            source=self._wallet.public_key,
            signer=self._wallet,
            base_fee=INCLUSION_FEE_STROOPS,
        )
        owner_signer = smart_account_signer(
            self.address, OWNER_RULE, self._owner, self._config["ed25519_verifier"]
        )
        call.authorize(
            self.address, owner_signer, valid_for_ledger_count=SIGNATURE_LIFETIME_LEDGERS
        )
        call.prepare()  # simulate again, now with the owner's signature
        answer = scval.to_native(submit(call))
        return answer, EXPLORER + call.built_transaction.hash_hex()


def load_wallet() -> Keypair:
    return Keypair.from_secret(json.loads(KEY_FILE.read_text())["secret"])


def open_account(gateway: str, budget_units: int) -> tuple[dict, str, SmartAccount, int]:
    """Steps 1 to 5. Returns the gateway's config, the token, the account and its rule's id."""
    config = requests.get(f"{gateway}/config", timeout=60).json()
    wallet = load_wallet()
    asset = config["assets"][0]["code"]
    print(f"\nSimulated customer {wallet.public_key}")
    print("This scripted demo uses a software key in place of a passkey.")
    print("The page uses a real passkey.")

    token = sign_in(gateway, wallet)
    print("1. Signed in with the wallet and received a gateway token")

    account = SmartAccount.create(config)
    print(f"2. Created the smart account {account.address}")
    print(f"   {CONTRACT_EXPLORER}{account.address}")

    funded = post(f"{gateway}/demo/fund", {"address": account.address})
    print(f"3. Received 5 {asset} in the smart account\n   {EXPLORER}{funded['tx_hash']}")

    code = post(f"{gateway}/v1/permission/code", {}, token)
    rule_id, link = account.add_gateway_rule(code["rule_name"], budget_units)
    account.save(rule_id)
    budget = Decimal(budget_units) / 10_000_000
    print(f"4. Added a rule: the gateway may take up to {budget:.2f} {asset} a day for seven days,")
    print(f"   and only to its receiving address {config['receiver_address']}")
    print(f"   {link}")

    post(f"{gateway}/v1/permission/link", {"account": account.address, "rule_id": rule_id}, token)
    print("5. Linked the smart account to the wallet. The gateway checked every field of the rule")
    return config, token, account, rule_id


def run_demo(gateway: str, keep_grant: bool, shared_payment: bool = False) -> None:
    config, token, account, rule_id = open_account(gateway, GRANT_UNITS)
    asset = config["assets"][0]["code"]

    if shared_payment:  # steps 6 and 7 too: five answers, and one payment from the smart account
        show_shared_payment(gateway, token, config, first_step=6)
    else:
        show_paid_answers(gateway, token, asset, first_step=6)

    if keep_grant:
        print("8. Kept the rule open, as asked. The customer's gateway token is:")
        print(f"   {token}")
        return

    print("8. Can the gateway's key spend more than the budget?", flush=True)
    run_check("--cap")
    print("9. Can the gateway's key send the money to its own address?", flush=True)
    run_check("--recipient")

    link = account.remove_rule(rule_id)
    print(f"10. Removed the gateway's rule directly on Stellar\n   {link}")
    show_refusal(gateway, token, step=11)


def run_runaway_demo(gateway: str) -> None:
    """An agent with a fault asks without end, until the daily budget stops it.

    The gateway refuses the agent before it calls a model. Then Stellar refuses the gateway: a
    payment above the budget fails, although the gateway's own key signed it.
    """
    config, token, account, rule_id = open_account(gateway, RUNAWAY_BUDGET_UNITS)
    let_agent_run(gateway, token, config["assets"][0]["code"], step=6)

    print("8. Could the gateway itself go on and take more than the budget?", flush=True)
    run_check("--cap")
    link = account.remove_rule(rule_id)
    print(f"9. Removed the gateway's rule directly on Stellar\n   {link}")


def let_agent_run(gateway: str, token: str, asset: str, step: int) -> None:
    """Two steps: the agent asks until it is refused, and it keeps trying, which costs nothing."""
    print(f"{step}. Started an agent with a fault. It asks the same question again and again")
    client = openai_client(gateway, token)
    spent, answers, refusal = Decimal(0), 0, None
    while refusal is None:
        if answers == RUNAWAY_MOST_ANSWERS:
            raise SystemExit(f"Nothing stopped the agent after {answers} answers.")
        try:
            reply = ask(client, RUNAWAY_QUESTION)
        except openai.APIStatusError as error:
            refusal = refusal_of(error)
        else:
            answers += 1
            record = wait_until_paid(gateway, token, reply.id)
            spent += Decimal(record["total"])
            print(f"   Answer {answers}: paid {record['total']}, together {spent} {asset}")
            print(f"   {record['explorer_url']}")
    print(f"{step + 1}. The agent was stopped after {answers} answers: {refusal}")

    for _ in range(3):
        try:
            ask(client, RUNAWAY_QUESTION)
        except openai.APIStatusError as error:
            refusal_of(error)
        else:
            raise SystemExit("The gateway answered again after it had refused.")
    print("   It tried three more times. Each was refused before a model was called, and cost 0")


def refusal_of(error: openai.APIStatusError) -> str:
    """The gateway's sentence, if the limit is the reason. Any other error is raised again."""
    if error.code != "insufficient_permission":
        raise error
    return error.body["message"]


def run_check(option: str) -> None:
    """Run it as a separate program: it signs with the gateway's key, which this one never has."""
    prover = [sys.executable, "-m", "tools.prove_smart_account", option]
    if subprocess.run(prover, cwd=ROOT, check=False).returncode != 0:
        raise SystemExit("This check failed. The reason is above.")


def cancel() -> None:
    try:  # not exists(): Python 3.14 answers False for a file of another user
        saved = json.loads(ACCOUNT_FILE.read_text())
    except FileNotFoundError:
        raise SystemExit(
            "There is nothing to cancel. Run python3 demo.py --smart-account first."
        ) from None
    owner = Keypair.from_secret(saved["owner_secret"])
    account = SmartAccount(saved["config"], saved["account"], owner)
    with say_if_still_open():
        try:
            link = account.remove_rule(saved["rule_id"])
        except SimulationFailedError as error:
            if "Error(Contract, #3000)" not in str(error):
                raise
            raise SystemExit("The gateway's rule was already removed.") from error
    print(f"Removed the gateway's rule directly on Stellar, without the gateway:\n{link}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cancel", action="store_true")
    parser.add_argument("--keep-grant", action="store_true")
    parser.add_argument("--shared-payment", action="store_true")
    parser.add_argument("--runaway-agent", action="store_true")
    options = parser.parse_args()

    if options.cancel:
        cancel()
    else:
        address = f"http://localhost:{load_settings().port}"
        if options.runaway_agent:
            run_runaway_demo(address)
        else:
            run_demo(address, options.keep_grant, options.shared_payment)


if __name__ == "__main__":
    with plain_errors():
        main()
