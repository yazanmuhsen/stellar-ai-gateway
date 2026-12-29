"""How demo.py and the gateway start and stop, and when they refuse to start."""

import ast
import contextlib
import dataclasses
import os
import shutil
import signal
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.request
from types import SimpleNamespace

import pytest
import uvicorn
from fastapi.testclient import TestClient
from stellar_sdk import Keypair
from stellar_sdk.exceptions import ConnectionError as StellarNotReached

import demo
import tools.prove
import tools.testnet
from gateway.main import build_app, lock_folder, main, require_right_clock
from gateway.plain_errors import plain_errors
from gateway.settings import ROOT, load_settings
from gateway.store import BillingRecord, Store
from tests.conftest import ASSET
from tests.fake_rpc import FakeRpc


def test_an_older_python_can_read_demo_py():
    """There, demo.py has to say which Python is needed."""
    source = (ROOT / "demo.py").read_text(encoding="utf-8")
    first_import = next(
        node
        for node in ast.parse(source, feature_version=(3, 8)).body
        if isinstance(node, ast.ImportFrom)
    )
    assert (first_import.module, first_import.names[0].name) == ("__future__", "annotations")


HOLD_THE_LOCK = """
import sys, time
from pathlib import Path
from gateway.settings import lock_folder
lock_folder(Path(sys.argv[1]))
print("locked", flush=True)
time.sleep(60)
"""


def test_only_one_gateway_runs_in_a_folder(tmp_path):
    command = [sys.executable, "-c", HOLD_THE_LOCK, tmp_path]
    with subprocess.Popen(command, cwd=ROOT, stdout=subprocess.PIPE, text=True) as first:
        assert first.stdout.readline() == "locked\n"
        with pytest.raises(SystemExit, match="already running in this folder.*Ctrl.C.*gone"):
            lock_folder(tmp_path)
        first.kill()  # it cannot tidy up, as after a crash
    lock_folder(tmp_path)


@pytest.fixture
def project(tmp_path):
    """A copy of our programs. The tests must also pass while a gateway runs in the real folder."""
    for name in ("gateway", "tools"):
        shutil.copytree(ROOT / name, tmp_path / name)
    for name in ("demo.py", "requirements.txt", ".env.example"):
        shutil.copy(ROOT / name, tmp_path)
    return tmp_path


def run_in(project, *command):
    command = [sys.executable, *command]
    return subprocess.run(  # without check: the tests look at the exit code themselves
        command, cwd=project, capture_output=True, text=True, timeout=60, check=False
    )


ALL_INSTALLED = "import demo; demo.install_python_packages = lambda: None; demo.main()"


@pytest.mark.parametrize(
    ("lock", "command"),
    [
        ("demo.lock", ["demo.py", "--serve"]),  # in a new folder, where it would install first
        ("demo.lock", ["-c", ALL_INSTALLED, "--serve"]),
        ("gateway.lock", ["-m", "tools.testnet"]),
    ],
)
def test_a_second_start_in_a_folder_changes_nothing(project, lock, command):
    lock_folder(project / "data", lock)
    second = run_in(project, *command)
    assert second.returncode == 1
    assert second.stderr.startswith("A gateway is already running in this folder, or another start")
    assert not (project / ".venv").exists()
    assert not (project / "data" / "receiver.json").exists()


FIRST_START = """
import sys, demo
exit_code_of_the_account_step = int(sys.argv.pop())
demo.install_python_packages = demo.build_page = lambda: None
demo.is_in_use = lambda port: False  # another project on this computer may use the same port
demo.run = lambda *command: exit_code_of_the_account_step
demo.serve = lambda port, *rest: print("Port", port, *rest)
demo.main()
"""


@pytest.mark.usefixtures("others_may_read")
def test_a_first_start_uses_the_settings_in_the_example(project):
    example = project / ".env.example"
    example.write_text(example.read_text().replace("PORT=8000", "PORT=8042"))
    assert run_in(project, "-c", FIRST_START, "--serve", "0").stdout.endswith("Port 8042 [] None\n")
    if os.name != "nt":  # Windows has no such numbers
        assert (project / ".env").stat().st_mode & 0o777 == 0o600


# The gateway's options as demo.py passes them on.
LAYER_2 = "'--payment-method', 'smart_account'"
ONE_EACH = "'--answers-per-payment', '1'"


@pytest.mark.parametrize(
    ("options", "started"),
    [
        ([], f"[{ONE_EACH}] ['-m', 'customer.simulated']"),
        (["--smart-account"], f"[{LAYER_2}, {ONE_EACH}] ['-m', 'customer.smart_account']"),
        (
            ["--shared-payment"],
            "['--answers-per-payment', '5'] ['-m', 'customer.simulated', '--shared-payment']",
        ),
        (["--shared-payment", "--serve"], "['--answers-per-payment', '5'] None"),
        (
            ["--runaway-agent"],
            f"[{LAYER_2}, {ONE_EACH}] ['-m', 'customer.smart_account', '--runaway-agent']",
        ),
    ],
)
def test_each_layer_starts_its_own_gateway_and_customer(project, options, started):
    start = run_in(project, "-c", FIRST_START, *options, "0")
    assert start.stdout.endswith(f"Port 8000 {started}\n")


@pytest.mark.parametrize(
    ("options", "started"),
    [
        ([], f"[{ONE_EACH}] ['-m', 'customer.simulated']"),
        (
            ["--smart-account", "--keep-grant"],
            f"[{LAYER_2}, {ONE_EACH}] ['-m', 'customer.smart_account', '--keep-grant']",
        ),
        (
            ["--shared-payment"],
            "['--answers-per-payment', '5'] ['-m', 'customer.simulated', '--shared-payment']",
        ),
        (["--serve"], "[] None"),
    ],
)
def test_only_serve_keeps_the_answers_per_payment_of_the_settings(project, options, started):
    """The demonstrations show a fixed thing: every answer paid at once, or five together."""
    example = project / ".env.example"
    example.write_text(example.read_text().replace("PAYMENT=1", "PAYMENT=3"))
    start = run_in(project, "-c", FIRST_START, *options, "0")
    assert start.stdout.endswith(f"Port 8000 {started}\n")


def test_without_accounts_nothing_is_served(project):
    start = run_in(project, "-c", FIRST_START, "--serve", "1")
    assert start.returncode == 1
    assert "Could not set up the testnet accounts" in start.stderr
    assert "Port" not in start.stdout


ENV_OF_ANOTHER_USER = """
import runpy, gateway.settings
def refused():
    raise PermissionError(13, "Permission denied", "/project/.env")
gateway.settings.load_settings = refused
runpy.run_path("demo.py", run_name="__main__")
"""


def test_a_file_of_another_user_is_named(project):
    start = run_in(project, "-c", ENV_OF_ANOTHER_USER)
    assert start.returncode == 1
    assert start.stderr.startswith("Your user may not read or write /project/.env,")
    with pytest.raises(SystemExit, match="read or write /project/data") as end, plain_errors():
        raise PermissionError(13, "Permission denied", "/project/data")
    assert "sudo chown" in str(end.value)


# The real main(), with stand-ins for the installation and for the program that it runs.
RUN_DEMO = """
import sys, demo
program, run = sys.argv.pop(), demo.run
demo.install_python_packages = lambda: print("Installing")
demo.run = lambda *command: run(sys.executable, "-c", program)
demo.main()
"""
A_PROGRAM = """
import os, time
print(os.getpid(), os.environ["no_proxy"])
time.sleep(20)
"""


@pytest.mark.skipif(os.name == "nt", reason="Windows ends a program without telling it")
@pytest.mark.parametrize("name", ["SIGTERM", "SIGINT"])
def test_a_stopped_demo_leaves_no_program_behind(name):
    command = [sys.executable, "-c", RUN_DEMO, "--test", A_PROGRAM]
    # An empty value counts as not set, whatever this computer has.
    empty = dict.fromkeys(["no_proxy", "NO_PROXY", "PYTHONUNBUFFERED"], "")
    settings = os.environ | empty | {"http_proxy": "http://proxy.example"}
    pipes = {"stdout": subprocess.PIPE, "stderr": subprocess.DEVNULL, "text": True}
    started = time.monotonic()
    with subprocess.Popen(command, cwd=ROOT, env=settings, **pipes) as running:
        # Both lines come in order and long before the program ends, although this is a pipe.
        assert running.stdout.readline() == "Installing\n"
        number, exceptions = running.stdout.readline().split()
        assert time.monotonic() - started < 15
        assert "localhost" in exceptions
        running.send_signal(getattr(signal, name))
        running.wait(timeout=15)
    with pytest.raises(ProcessLookupError):
        os.kill(int(number), 0)


def test_an_environment_needs_a_new_python_and_a_whole_pip(tmp_path, monkeypatch):
    monkeypatch.setattr(demo, "PYTHON", tmp_path / "python")
    assert not demo.environment_works()  # there is no .venv yet
    monkeypatch.setattr(demo, "PYTHON", sys.executable)
    monkeypatch.setenv("PYTHONPATH", str(tmp_path))  # Python looks here before it looks in .venv
    pip = tmp_path / "pip-1.0.dist-info"
    pip.mkdir()
    (pip / "METADATA").write_text("Metadata-Version: 2.1\nName: pip\nVersion: 1.0\n")
    assert not demo.environment_works()
    (pip / "INSTALLER").write_text("pip\n")
    assert demo.environment_works()
    monkeypatch.setattr(demo, "MINIMUM_PYTHON", (99, 0))
    assert not demo.environment_works()


def test_an_environment_whose_python_is_gone_is_made_again(tmp_path, monkeypatch):
    steps = []
    (tmp_path / "installed.txt").write_text(demo.fingerprint([ROOT / "requirements.txt"]))
    monkeypatch.setattr(demo, "VENV", tmp_path)
    monkeypatch.setattr(demo, "PYTHON", tmp_path / "python")
    monkeypatch.setattr(demo, "lock_this_folder", lambda: steps.append("lock"))
    monkeypatch.setattr(demo, "create_environment", lambda: steps.append("create"))
    monkeypatch.setattr(demo, "run", lambda *command: steps.append("install") or 0)
    demo.install_python_packages()
    assert steps == ["lock", "create", "install"]


@pytest.mark.skipif(os.name == "nt", reason="Windows lets only administrators make links")
@pytest.mark.parametrize("kind", ["link", "link to nothing", "folder seen through a link", "file"])
def test_a_venv_that_is_not_ours_is_left_alone(tmp_path, monkeypatch, kind):
    shared, venv = tmp_path / "shared", tmp_path / ".venv"
    shared.mkdir()
    (shared / "notes.txt").write_text("mine")
    if kind == "file":
        venv.write_text("mine")
    elif kind == "folder seen through a link":  # as a junction of Windows: is_symlink() says False
        (tmp_path / "project").symlink_to(shared, target_is_directory=True)
        venv = tmp_path / "project" / ".venv"
        venv.mkdir()
    else:
        venv.symlink_to(shared if kind == "link" else tmp_path / "gone", target_is_directory=True)
    monkeypatch.setattr(demo, "VENV", venv)
    monkeypatch.setattr("venv.create", lambda *args, **options: pytest.fail("cleared it"))
    with pytest.raises(SystemExit, match="did not make, so remove it") as end:
        demo.create_environment()
    assert str(venv) in end.value.code
    assert (shared / "notes.txt").read_text() == "mine"


def test_an_interrupted_installation_is_repeated_in_full(tmp_path, monkeypatch):
    commands = []

    def run(*command):
        commands.append(command)
        if len(commands) == 1:
            raise KeyboardInterrupt
        return 0

    monkeypatch.setattr(demo, "run", run)
    monkeypatch.setattr(demo, "VENV", tmp_path)
    monkeypatch.setattr(demo, "lock_this_folder", lambda: None)
    monkeypatch.setattr(demo, "environment_works", lambda: True)
    monkeypatch.setattr(demo, "create_environment", lambda: pytest.fail("threw a good .venv away"))
    with pytest.raises(KeyboardInterrupt):
        demo.install_python_packages()
    demo.install_python_packages()
    demo.install_python_packages()  # has nothing left to do
    # pip would take a package that it had only begun to unpack for an installed one.
    assert ["--ignore-installed" in command for command in commands] == [False, True]


def test_a_program_that_does_not_speak_http_is_noticed():
    with socket.create_server(("127.0.0.1", 0)) as other:
        port = other.getsockname()[1]
        assert demo.is_in_use(port)
    assert not demo.is_in_use(port)


def test_our_own_gateway_is_recognised(settings, tmp_path):
    listener = socket.create_server(("127.0.0.1", 0))
    app = build_app(settings, FakeRpc(), tmp_path)
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    running = threading.Thread(target=server.run, args=([listener],))
    running.start()
    try:
        port = listener.getsockname()[1]
        assert demo.our_gateway_answers(port, settings.receiver_address)
        # The gateway of another folder is paid at another address.
        assert not demo.our_gateway_answers(port, Keypair.random().public_key)
    finally:
        server.should_exit = True
        running.join()


@pytest.fixture(params=[b"HTTP/1.0 200 OK\r\n\r\n<html>", b"SSH-2.0-OpenSSH_9.6\r\n", b""])
def another_program(request):
    """The port of a program that answers in its own way."""

    class Answer(socketserver.BaseRequestHandler):
        def handle(self):
            self.request.recv(1000)
            self.request.sendall(request.param)

    with socketserver.TCPServer(("127.0.0.1", 0), Answer) as server:
        threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
        yield server.server_address[1]
        server.shutdown()


@pytest.fixture
def serve(monkeypatch):
    """demo.serve() with another program in place of the gateway. It must never stay behind."""
    gateways = []

    def serve(program, port=8000):
        gateways.append(demo.start(sys.executable, "-c", program))
        monkeypatch.setattr(demo, "start", lambda *command: gateways[0])
        demo.serve(port, [], None)

    monkeypatch.setattr(demo, "is_in_use", lambda port: False)
    monkeypatch.setattr("signal.signal", lambda *args: None)  # leave Ctrl+C on for the tests
    yield serve
    assert gateways[0].poll() is not None


def test_a_port_that_is_in_use_is_left_alone(monkeypatch, another_program):
    monkeypatch.setattr(demo, "start", lambda *command: pytest.fail("started a gateway"))
    with pytest.raises(SystemExit, match="already running at .*window is gone.*another PORT"):
        demo.serve(another_program, [], None)


@pytest.mark.parametrize("options", [[], ["--serve"], ["--keep-grant"], ["--smart-account"]])
def test_a_port_that_is_in_use_is_noticed_before_any_set_up(project, another_program, options):
    """In a new folder, where the set-up would install, build and make testnet accounts."""
    example = project / ".env.example"
    example.write_text(example.read_text().replace("PORT=8000", f"PORT={another_program}"))
    start = run_in(project, "demo.py", *options)
    assert start.returncode == 1
    assert start.stderr.startswith(
        f"Something is already running at http://localhost:{another_program}."
    )
    assert not (project / ".venv").exists()
    assert not (project / "data" / "receiver.json").exists()


PORT_IN_USE = FIRST_START.replace("lambda port: False", "lambda port: True")


@pytest.mark.parametrize("step", ["--cancel", "--prove-cap", "--prove-cancelled"])
def test_a_step_that_starts_no_gateway_needs_no_port(project, step):
    assert run_in(project, "-c", PORT_IN_USE, step, "0").returncode == 0


def test_a_port_that_was_taken_after_we_looked(serve, another_program, monkeypatch, capsys):
    looks = iter([False])  # free the first time, and in use from then on
    monkeypatch.setattr(demo, "is_in_use", lambda port: next(looks, True))
    said = "The gateway did not start. The reason is above. Another program took port .* PORT"
    with pytest.raises(SystemExit, match=said):
        serve("raise SystemExit(1)", another_program)
    assert "The page is at" not in capsys.readouterr().out


def test_a_gateway_that_ends_by_itself_is_noticed(serve, monkeypatch, capsys):
    monkeypatch.setattr(demo, "our_gateway_answers", lambda port, receiver: True)
    with pytest.raises(SystemExit, match="The gateway has ended"):
        serve("")
    assert "The page is at" in capsys.readouterr().out


def test_a_gateway_that_localhost_does_not_reach_is_given_up(serve, monkeypatch):
    """Such as with another address of this computer as HOST in .env."""
    monkeypatch.setattr(demo, "our_gateway_answers", lambda port, receiver: False)
    monkeypatch.setattr(demo, "START_SECONDS", 1)
    with pytest.raises(SystemExit, match="HOST in .env"):
        serve("import time; time.sleep(30)")


@pytest.fixture
def proxies(monkeypatch):
    """The computer's own proxy variables, taken away for one test."""
    for name in os.environ:
        if name.lower().endswith("_proxy"):
            monkeypatch.delenv(name)
    return monkeypatch


def test_our_own_gateway_is_reached_without_the_proxy(proxies):
    proxies.setenv("http_proxy", "http://proxy.example:3128")
    proxies.setenv("NO_PROXY", ".example")
    demo.reach_ourselves_without_a_proxy()
    for host in ("localhost:8000", "127.0.0.1", "intranet.example"):
        assert urllib.request.proxy_bypass_environment(host), host
    assert not urllib.request.proxy_bypass_environment("friendbot.stellar.org")


@pytest.mark.parametrize("before", [{}, {"http_proxy": "http://proxy.example", "no_proxy": "*"}])
def test_other_proxy_settings_stay_as_they_are(proxies, before):
    for name, value in before.items():
        proxies.setenv(name, value)
    demo.reach_ourselves_without_a_proxy()
    assert urllib.request.getproxies_environment() == {
        name.removesuffix("_proxy").replace("no_proxy", "no"): value
        for name, value in before.items()
    }


@pytest.mark.parametrize(
    ("line", "allowed"),
    [
        ("PORT=abc", "a whole number from 1 to 65535"),
        ("PORT=99999", "a whole number from 1 to 65535"),
        ("DEMO_DELAY_SECONDS=x", "a whole number from 0 to 45"),
        ("DEMO_DELAY_SECONDS=60", "a whole number from 0 to 45"),
        ("PRICE_MAX_AGE_SECONDS=0", "a whole number from 1 to 3600"),
        ("DEMO_MODE=yes", "true or false"),
        ("PAYMENT_METHOD=smart-account", "allowance or smart_account"),
    ],
)
def test_a_wrong_value_in_the_env_file_is_named(tmp_path, line, allowed):
    env = tmp_path / ".env"
    env.write_text(line)
    with pytest.raises(SystemExit) as end:
        load_settings(env)
    assert end.value.code == f"{line} in .env is not allowed. It must be {allowed}."


def test_an_env_file_saved_by_a_windows_program(tmp_path):
    env = tmp_path / ".env"
    env.write_text("PORT=8010\nDEMO_MODE=False\n", encoding="utf-8-sig", newline="\r\n")
    settings = load_settings(env)
    assert (settings.port, settings.demo_mode) == (8010, False)
    env.write_bytes(b"PORT=8010\r\n" + "DEMO_MODE=false\r\n".encode("utf-16-le"))
    settings = load_settings(env)
    assert (settings.port, settings.demo_mode) == (8010, False)
    env.write_text("PORT=8010\n", encoding="utf-16")
    with pytest.raises(SystemExit, match="Save As.*UTF-8"):
        load_settings(env)


def test_an_env_file_that_is_also_read_by_a_shell(tmp_path):
    env = tmp_path / ".env"
    env.write_text("export PORT=8010\n  export  DEMO_MODE = false\n")
    settings = load_settings(env)
    assert (settings.port, settings.demo_mode) == (8010, False)


def test_without_internet_the_connection_is_named():
    with pytest.raises(SystemExit, match="Check .* internet connection") as end, plain_errors():
        raise StellarNotReached("Name or service not known")
    assert "Name or service not known" in str(end.value)


@pytest.mark.parametrize("slow_by", [31, 120])
def test_a_slow_clock_is_noticed(monkeypatch, slow_by):
    ledger = SimpleNamespace(close_time=1_000_000)
    monkeypatch.setattr("time.time", lambda: ledger.close_time - slow_by + 0.9)
    with pytest.raises(SystemExit, match=f"at least {slow_by} seconds slow.*Set the clock"):
        require_right_clock(SimpleNamespace(get_latest_ledger=lambda: ledger))


@pytest.mark.parametrize("ahead_by", [-30, 0, 3600])
def test_a_clock_that_is_right_or_seems_fast_is_accepted(monkeypatch, ahead_by):
    ledger = SimpleNamespace(close_time=1_000_000)
    monkeypatch.setattr("time.time", lambda: ledger.close_time + ahead_by)
    require_right_clock(SimpleNamespace(get_latest_ledger=lambda: ledger))


@pytest.fixture
def settings(tmp_path):
    """What demo.py writes to .env, with new keys."""
    env = tmp_path / ".env"
    env.write_text(
        f"GATEWAY_SECRET={Keypair.random().secret}\n"
        f"DEMO_ISSUER_SECRET={Keypair.random().secret}\n"
        f"RECEIVER_ADDRESS={Keypair.random().public_key}\n"
    )
    return load_settings(env)


def test_a_restart_finishes_the_payments_that_were_left_open(settings, tmp_path, wallet):
    user = wallet.public_key
    store = Store(tmp_path / "gateway.db")
    left_open = BillingRecord(
        id="req_1",
        created_at=int(time.time()),
        address=user,
        payer=user,
        model="demo-model",
        simulated=True,
        input_tokens=500,
        cached_input_tokens=0,
        output_tokens=300,
        price_version="2026-12-26",
        asset=ASSET,
        state="answered",
        ai_cost_units=2_000,
        total_units=2_000,
    )
    store.add_record(left_open)
    stellar = FakeRpc()
    build_app(settings, stellar, tmp_path)
    deadline = time.monotonic() + 5
    while store.record("req_1").state != "paid" and time.monotonic() < deadline:
        time.sleep(0.01)
    assert store.record("req_1").state == "paid"
    assert len(stellar.pulls) == 1


# Without a token, an endpoint that exists answers 401.
@pytest.mark.parametrize(("method", "status"), [("allowance", 404), ("smart_account", 401)])
@pytest.mark.parametrize("path", ["/v1/permission/code", "/v1/permission/link"])
def test_linking_is_only_for_smart_accounts(settings, tmp_path, method, status, path):  # A-STR-3
    settings = dataclasses.replace(settings, payment_method=method)
    app = build_app(settings, FakeRpc(), tmp_path)
    assert TestClient(app).post(path, json={}).status_code == status


@pytest.fixture
def others_may_read():
    """What a new file allows on most computers, unless our code says otherwise."""
    before = os.umask(0o022)
    yield
    os.umask(before)


@pytest.mark.usefixtures("others_may_read")
def test_main_checks_everything_before_it_opens_the_database(monkeypatch, settings, tmp_path):
    steps = []
    for name in ("lock_folder", "require_testnet", "require_right_clock", "build_app"):
        monkeypatch.setattr(f"gateway.main.{name}", lambda *args, name=name: steps.append(name))
    monkeypatch.setattr("uvicorn.run", lambda *args, **options: steps.append("serve"))
    monkeypatch.setattr("gateway.main.load_settings", lambda: settings)
    monkeypatch.setattr("gateway.main.DATA", tmp_path)
    monkeypatch.setattr("sys.argv", ["gateway"])
    main()
    assert steps == ["lock_folder", "require_testnet", "require_right_clock", "build_app", "serve"]


@pytest.mark.skipif(os.name == "nt", reason="Windows has no such numbers")
@pytest.mark.usefixtures("others_may_read")
def test_the_database_is_for_this_user_only(monkeypatch, settings, tmp_path):
    for name in ("require_testnet", "require_right_clock"):
        monkeypatch.setattr(f"gateway.main.{name}", lambda *args: None)
    monkeypatch.setattr("uvicorn.run", lambda *args, **options: None)
    monkeypatch.setattr("gateway.main.load_settings", lambda: settings)
    monkeypatch.setattr("gateway.main.DATA", tmp_path / "data")
    monkeypatch.setattr("sys.argv", ["gateway"])
    main()
    assert (tmp_path / "data" / "gateway.db").stat().st_mode & 0o777 == 0o600


def test_a_file_with_a_key_is_whole(tmp_path):
    file = tmp_path / "key.json"
    file.write_text("old")
    tools.testnet.write_private_file(file, "new")
    assert [(path.name, path.read_text()) for path in tmp_path.iterdir()] == [("key.json", "new")]


@pytest.mark.skipif(os.name == "nt", reason="Windows has no such numbers")
@pytest.mark.usefixtures("others_may_read")
def test_nobody_else_can_read_a_key_while_it_is_written(tmp_path):
    file, long_text = tmp_path / "key.json", "S" * 30_000_000  # so that writing takes a moment
    writing = threading.Thread(target=tools.testnet.write_private_file, args=(file, long_text))
    writing.start()
    seen = set()
    while writing.is_alive() or not seen:
        with contextlib.suppress(FileNotFoundError):  # it gets its final name in between
            seen |= {path.stat().st_mode & 0o777 for path in tmp_path.iterdir()}
    assert seen == {0o600}


def test_the_set_up_checks_the_clock_before_it_makes_accounts(monkeypatch, settings):
    def slow_clock(server):
        raise SystemExit("slow")

    monkeypatch.setattr(tools.testnet, "load_settings", lambda: settings)
    monkeypatch.setattr(tools.testnet, "require_testnet", lambda settings, server: None)
    monkeypatch.setattr(tools.testnet, "require_right_clock", slow_clock)
    monkeypatch.setattr(tools.testnet, "load_or_create_key", lambda path: pytest.fail("went on"))
    with pytest.raises(SystemExit, match="slow"):
        tools.testnet.main()


def test_the_proofs_refuse_the_main_network(monkeypatch, settings):
    main_network = "Public Global Stellar Network ; September 2015"
    settings = dataclasses.replace(settings, network_passphrase=main_network)
    monkeypatch.setattr(tools.prove, "load_settings", lambda: settings)
    with pytest.raises(SystemExit, match="testnet only"):
        tools.prove.Prover()
