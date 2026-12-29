"""The one command: set everything up, start the gateway, and show a paid answer.

    python3 demo.py                    full demonstration, then keep serving the page
    python3 demo.py --serve            only set up and serve
    python3 demo.py --keep-grant       demonstration without the cancel at the end
    python3 demo.py --shared-payment   demonstration of one payment for five answers
    python3 demo.py --runaway-agent    an agent that asks without end, stopped by a daily budget
    python3 demo.py --cancel           cancel the simulated customer's permissions
    python3 demo.py --prove-cap        show that Stellar refuses a payment above the cap
    python3 demo.py --prove-recipient  show that Stellar refuses a payment to another address
    python3 demo.py --prove-cancelled  show that Stellar would refuse a payment after a cancel
    python3 demo.py --test             run the automated tests

Add --smart-account to any of them for Layer 2, where the money is in a smart account with a
daily budget. Without it, PAYMENT_METHOD in .env decides. --prove-recipient exists only there.

--shared-payment starts the gateway with five answers per payment, whatever .env says, also with
--serve and --keep-grant. The other commands do the same with it as without it.

The demonstrations without --shared-payment start the gateway with one answer per payment, whatever
.env says, because they show each answer paid at once. With --serve alone, ANSWERS_PER_PAYMENT in
.env decides.

--runaway-agent always uses a smart account, because only that has a daily budget.

Uses only Python's standard library, because it runs before anything is installed.
"""

# An older Python must be able to read this file, because it tells people which one they need.
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
VENV = ROOT / ".venv"
PYTHON = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
MINIMUM_PYTHON = (3, 11)
MINIMUM_NODE = (22, 12)
START_SECONDS = 60
STOP_SECONDS = 10
SHARED_ANSWERS = "5"  # the questions that the customers ask for one payment
SINGLE_ANSWER = "1"  # what the other demonstrations show: every answer paid at once


def main() -> None:
    parser = argparse.ArgumentParser(description="Pay-as-you-go AI gateway on Stellar testnet")
    choice = parser.add_mutually_exclusive_group()
    for name in ("serve", "keep-grant", "runaway-agent", "cancel", "test"):
        choice.add_argument(f"--{name}", action="store_true")
    for name in ("cap", "recipient", "cancelled"):
        choice.add_argument(f"--prove-{name}", action="store_true")
    parser.add_argument("--smart-account", action="store_true", help="use Layer 2")
    parser.add_argument("--shared-payment", action="store_true", help="five answers per payment")
    options = parser.parse_args()
    if options.runaway_agent and options.shared_payment:
        parser.error("--runaway-agent shows each answer paid at once: leave out --shared-payment")

    if sys.version_info < MINIMUM_PYTHON:
        sys.exit(
            "Python 3.11 or later is needed. Install it from https://www.python.org/downloads/"
        )
    stop_on_signals()
    write_lines_at_once()
    reach_ourselves_without_a_proxy()
    os.umask(0o077)  # our programs write keys: every new file is for this user only

    if options.test:
        install_python_packages()
        sys.exit(run(PYTHON, "-m", "pytest", "-q"))

    from gateway.settings import ENV_FILE, load_settings  # standard library only, like this file

    if not ENV_FILE.exists():
        shutil.copyfile(ROOT / ".env.example", ENV_FILE)
    settings = load_settings()  # first, so that a mistake in .env is reported at once
    one_step = options.cancel or options.prove_cap or options.prove_recipient
    if not (one_step or options.prove_cancelled):  # every other mode starts a gateway
        lock_this_folder()  # first: a second start in this folder is told about the first one
        # Before the set-up, which takes minutes and makes accounts that nobody would use.
        require_free_port(settings.port)
    install_python_packages()

    smart_account = (
        options.smart_account or options.runaway_agent or settings.payment_method == "smart_account"
    )
    customer = "customer.smart_account" if smart_account else "customer.simulated"
    prover = "tools.prove_smart_account" if smart_account else "tools.prove"
    if options.cancel:
        sys.exit(run(PYTHON, "-m", customer, "--cancel"))
    if options.prove_cap:
        sys.exit(run(PYTHON, "-m", prover, "--cap"))
    if options.prove_recipient:
        if not smart_account:
            sys.exit(
                "An allowance limits how much the gateway takes. It cannot limit where the money "
                "goes. A smart account can. Run: python3 demo.py --smart-account --prove-recipient"
            )
        sys.exit(run(PYTHON, "-m", prover, "--recipient"))
    if options.prove_cancelled:
        sys.exit(run(PYTHON, "-m", prover, "--cancelled"))

    build_page()
    print("Checking testnet accounts")
    if run(PYTHON, "-m", "tools.testnet") != 0:
        sys.exit("Could not set up the testnet accounts. The reason is above.")
    gateway_options = ["--payment-method", "smart_account"] if smart_account else []
    demo = None if options.serve else ["-m", customer]
    if demo and not settings.demo_mode:
        print("The demonstration needs DEMO_MODE=true, so only the gateway will be started.")
        demo = None
    if options.shared_payment:
        gateway_options += ["--answers-per-payment", SHARED_ANSWERS]
        if demo:
            demo.append("--shared-payment")
    elif demo:
        # Its steps wait for the payment of each answer, so the setting in .env must not count.
        gateway_options += ["--answers-per-payment", SINGLE_ANSWER]
    if demo and options.keep_grant:
        demo.append("--keep-grant")
    if demo and options.runaway_agent:
        demo.append("--runaway-agent")
    serve(settings.port, gateway_options, demo)


def stop_on_signals() -> None:
    """Let `kill` and a closed window do what Ctrl+C does, so that no gateway stays behind."""
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    # A script that starts us in the background has switched Ctrl+C off.
    signal.signal(signal.SIGINT, signal.default_int_handler)
    window_closed = getattr(signal, "SIGHUP", None)  # Windows has no such signal
    if window_closed and signal.getsignal(window_closed) != signal.SIG_IGN:  # nohup ignores it
        signal.signal(window_closed, signal.default_int_handler)


def write_lines_at_once() -> None:
    """Python would keep them back when they go to a file or a pipe."""
    sys.stdout.reconfigure(line_buffering=True)
    os.environ["PYTHONUNBUFFERED"] = "1"  # for the programs we start


def reach_ourselves_without_a_proxy() -> None:
    """A proxy cannot reach our gateway, because "localhost" means another computer there."""
    proxies = urllib.request.getproxies_environment()
    exceptions = proxies.get("no", "")
    # Without any proxy variable, Python uses the proxy in the system's settings. It would stop
    # doing so if we set no_proxy. And "*" already means: never use a proxy.
    if proxies and exceptions != "*":
        exceptions = ",".join(filter(None, [exceptions, "localhost", "127.0.0.1"]))
        os.environ["no_proxy"] = os.environ["NO_PROXY"] = exceptions


def start(*command: str | Path, folder: Path = ROOT) -> subprocess.Popen:
    """Start a program that does not see Ctrl+C. We do, and then stop it without a traceback.

    For that it gets a session of its own. Windows has none: every program sees Ctrl+C there.
    """
    return subprocess.Popen(command, cwd=folder, start_new_session=True)


def run(*command: str | Path, folder: Path = ROOT) -> int:
    """Run a program to its end and return its exit code."""
    program = start(*command, folder=folder)
    try:
        return program.wait()
    except KeyboardInterrupt:
        end_at_once(program)
        raise


def end_at_once(program: subprocess.Popen) -> None:
    """End it and the programs that it started. The next run repeats what was not finished."""
    if program.poll() is not None:
        return
    if os.name == "nt":
        program.kill()
    else:
        os.killpg(program.pid, signal.SIGKILL)  # its session has the same number
    program.wait()


def lock_this_folder() -> None:
    """Let no second start install, build or serve here as long as we run."""
    from gateway.settings import DATA, lock_folder  # not at the top: an older Python cannot read it

    lock_folder(DATA, "demo.lock")


def install_python_packages() -> None:
    stamp = VENV / "installed.txt"
    wanted = fingerprint([ROOT / "requirements.txt"])
    found = stamp.read_text() if stamp.exists() else ""
    works = environment_works()
    if works and found == wanted:
        return
    lock_this_folder()
    print("Installing Python packages into .venv")
    if not works:
        create_environment()
    install = ["-m", "pip", "install", "--quiet", "--disable-pip-version-check"]
    if found == "unfinished":
        # pip takes a package that it was still unpacking for an installed one.
        install.append("--ignore-installed")
    stamp.write_text("unfinished")
    if run(PYTHON, *install, "-r", "requirements.txt") != 0:
        sys.exit("Installing the Python packages failed. The reason is above.")
    stamp.write_text(wanted)


def environment_works() -> bool:
    """Does .venv have a Python that runs and is new enough, and a whole pip?

    Its Python can be gone after an upgrade of the computer. A start that was interrupted leaves
    a part of pip, or nothing: the file INSTALLER is written after all files of a package.
    """
    check = (
        "import importlib.metadata, sys;"
        f"sys.exit(sys.version_info < {MINIMUM_PYTHON} or "
        "not importlib.metadata.distribution('pip').read_text('INSTALLER'))"
    )
    try:
        found = subprocess.run([PYTHON, "-c", check], capture_output=True, check=False)
        return found.returncode == 0  # without check: the exit code is the answer
    except OSError:
        return False  # there is no Python in it either


def create_environment() -> None:
    # clear=True would empty the folder that a link leads to. resolve() also follows Windows'
    # junctions, which is_symlink() does not know. ROOT, and so VENV, has no other link in it.
    if VENV.is_symlink() or VENV.resolve() != VENV or VENV.is_file():
        sys.exit(
            f"{VENV} is a link or a file that this project did not make, so remove it (only the "
            "link, not the folder it leads to) and run the same command again."
        )
    try:
        venv.create(VENV, with_pip=True, clear=True)
    except (subprocess.CalledProcessError, SystemExit):  # Ubuntu's Python 3.12 exits by itself
        sys.exit(
            "Python could not install pip in .venv. On Debian and Ubuntu, the package python3-venv "
            "is probably missing. Install it, then run the same command again:\n"
            "    sudo apt install python3-venv"
        )


def build_page() -> None:
    sources = [WEB / "index.html", WEB / "package-lock.json", *(WEB / "src").rglob("*.*")]
    stamp = WEB / "dist" / "built.txt"
    wanted = fingerprint(sources)
    if stamp.exists() and stamp.read_text() == wanted:
        return
    npm = require_node()
    print("Building the page")
    for arguments in (["ci", "--no-audit", "--no-fund"], ["run", "build"]):
        if run(npm, *arguments, "--loglevel=error", folder=WEB) != 0:
            sys.exit("Building the page failed. The reason is above.")
    stamp.write_text(wanted)


def require_node() -> str:
    how_to_fix = "Install Node.js 22.12 or later from https://nodejs.org/ and try again."
    node, npm = shutil.which("node"), shutil.which("npm")
    if not node or not npm:
        sys.exit(f"Node.js was not found. {how_to_fix}")
    # Without check: a Node that cannot say its version gets the sentence for one that is too old.
    answer = subprocess.run([node, "--version"], capture_output=True, text=True, check=False)
    version = answer.stdout.strip()
    if tuple(int(part) for part in re.findall(r"\d+", version)[:2]) < MINIMUM_NODE:
        sys.exit(f"Node.js {version} is too old. {how_to_fix}")
    return npm


def fingerprint(files: list[Path]) -> str:
    """Changes when any of the files changes, so we know when to install or build again."""
    digest = hashlib.sha256()
    for file in sorted(files):
        digest.update(file.read_bytes())
    return digest.hexdigest()


def serve(port: int, gateway_options: list[str], demo: list[str] | None) -> None:
    """Run the gateway until Ctrl+C. First run the demonstration, if there is one."""
    address = f"http://localhost:{port}"
    require_free_port(port)  # again: another program can have taken it during the set-up
    from gateway.settings import load_settings  # read now: the set-up has just made the accounts

    receiver = load_settings().receiver_address
    gateway = start(PYTHON, "-m", "gateway.main", *gateway_options)
    try:
        give_up_at = time.monotonic() + START_SECONDS
        while not our_gateway_answers(port, receiver):
            if gateway.poll() is not None:
                reason = "The gateway did not start. The reason is above."
                if is_in_use(port):  # taken after we looked, as when two folders start at once
                    reason += (
                        f" Another program took port {port} in the meantime, perhaps this "
                        "gateway in another folder. Stop it, or choose another PORT in .env."
                    )
                sys.exit(reason)
            if time.monotonic() > give_up_at:
                sys.exit(
                    f"After {START_SECONDS} seconds the gateway does not answer at {address}. "
                    "Check HOST in .env: localhost must reach it, as it does with HOST=127.0.0.1."
                )
            time.sleep(0.5)
        if demo and run(PYTHON, *demo) != 0:
            sys.exit("The demonstration did not finish. The reason is above.")
        print(f"\nThe page is at {address}\nPress Ctrl+C to stop.")
        gateway.wait()
        sys.exit("The gateway has ended. If it gave a reason, it is above.")
    except KeyboardInterrupt:
        print("\nStopping")
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)  # a second Ctrl+C must not interrupt this
        gateway.terminate()
        try:
            gateway.wait(STOP_SECONDS)  # it may be in the middle of an answer
        except subprocess.TimeoutExpired:
            gateway.kill()


def require_free_port(port: int) -> None:
    """Stop here if a program listens on the port that our gateway needs."""
    if is_in_use(port):
        sys.exit(
            f"Something is already running at http://localhost:{port}. If it is this gateway, "
            "stop it with Ctrl+C in its window, or restart the computer if that window is gone. "
            "If it is another program, choose another PORT in .env."
        )


def is_in_use(port: int) -> bool:
    """Does any program listen on this port? It need not be ours, or speak HTTP."""
    try:
        socket.create_connection(("localhost", port), timeout=2).close()
        return True
    except OSError:
        return False


def our_gateway_answers(port: int, receiver: str) -> bool:
    """Another program can take the port after we looked, so listening is not enough.

    It can be the gateway of another folder. That one is paid at another address, and the
    customer of this folder would ask it, while our own gateway could not start.
    """
    connection = http.client.HTTPConnection("localhost", port, timeout=2)  # never uses a proxy
    try:
        connection.request("GET", "/config")
        config = json.loads(connection.getresponse().read())
        return isinstance(config, dict) and config.get("receiver_address") == receiver
    except (OSError, http.client.HTTPException, ValueError):
        return False
    finally:
        connection.close()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nStopped. To go on, run the same command again.")
    except PermissionError as error:
        from gateway.settings import no_permission

        raise no_permission(error) from None
