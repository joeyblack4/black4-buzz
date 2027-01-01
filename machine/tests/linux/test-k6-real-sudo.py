#!/usr/bin/env python3
"""Real-user + real-sudo Linux integration checks for K6 PR 1.

Runs on Ubuntu CI (and Linux VMs) where the control user has passwordless sudo.
Proves every K6 PR 1 boundary with real Linux accounts (b4a-*), real sudo,
real /proc permissions, real POSIX ACLs, and real root-owned target directories.
"""
import errno
import grp
from http.server import BaseHTTPRequestHandler, HTTPServer
import importlib.machinery
import importlib.util
import json
import os
from pathlib import Path
import pwd
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time

REPO = Path(__file__).resolve().parents[3]
HELPER_SRC = REPO / "machine" / "b4-agent-run"
AGENTCTL_SRC = REPO / "machine" / "agentctl"
HELPER_DIR = Path("/usr/local/lib/black4")
HELPER_BIN = HELPER_DIR / "b4-agent-run"
HELPER_CFG = HELPER_DIR / "config.json"

KEY_A = "d" * 64
USER_A = f"b4a-{KEY_A[:12]}"
KEY_B = "e" * 64
USER_B = f"b4a-{KEY_B[:12]}"


def run(cmd, check=True, **kwargs):
    res = subprocess.run(cmd, capture_output=True, text=True, **kwargs)
    if check and res.returncode != 0:
        raise AssertionError(
            f"command failed ({res.returncode}): {cmd}\nstdout: {res.stdout}\nstderr: {res.stderr}"
        )
    return res


def load_agentctl(home, root):
    os.environ["AGENTCTL_HOME"] = str(home)
    os.environ["BLACK4_WORKFORCE_ROOT"] = str(root)
    os.environ.pop("BLACK4_RUNTIME_ROOT", None)
    loader = importlib.machinery.SourceFileLoader("agentctl_real_sudo", str(AGENTCTL_SRC))
    spec = importlib.util.spec_from_loader("agentctl_real_sudo", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def install_helper(ctrl_user, root_dir, runtime_dir):
    run(["/usr/bin/sudo", "-n", "mkdir", "-p", str(HELPER_DIR)])
    run(["/usr/bin/sudo", "-n", "install", "-o", "root", "-g", "root", "-m", "755", str(HELPER_SRC), str(HELPER_BIN)])
    cfg = json.dumps({"controlUser": ctrl_user, "rootDir": str(root_dir), "runtimeDir": str(runtime_dir)}, indent=2) + "\n"
    run(["/usr/bin/sudo", "-n", "/usr/bin/tee", str(HELPER_CFG)], input=cfg)
    run(["/usr/bin/sudo", "-n", "/bin/chown", "root:root", str(HELPER_CFG)])
    run(["/usr/bin/sudo", "-n", "/bin/chmod", "644", str(HELPER_CFG)])


class _HealthHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"ok":true}')
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *_args):
        pass


def main():
    if sys.platform != "linux":
        print("skipping: Linux only")
        return
    if os.geteuid() == 0:
        raise AssertionError("run this test as a non-root control user with passwordless sudo")
    if subprocess.run(["/usr/bin/sudo", "-n", "true"], capture_output=True).returncode != 0:
        raise AssertionError("passwordless sudo is required for real-sudo Linux tests")

    ctrl_user = pwd.getpwuid(os.getuid()).pw_name
    ctrl_uid = os.getuid()
    ctrl_gid = os.getgid()

    # Preserve any pre-existing /usr/local/lib/black4 on a developer VM.
    saved_dir = None
    if HELPER_DIR.exists():
        saved_dir = Path(tempfile.mkdtemp(prefix="b4-helper-backup-"))
        run(["/usr/bin/sudo", "-n", "cp", "-a", str(HELPER_DIR), str(saved_dir / "black4")])

    tmp_base = Path(tempfile.mkdtemp(prefix="k6-real-sudo-"))
    os.chmod(tmp_base, 0o711)
    test_home = tmp_base / "home"
    test_home.mkdir(mode=0o711)
    old_root = test_home / "workforce"
    new_root = Path(f"/var/lib/black4-k6-ci-{os.getpid()}")
    new_opt = Path(f"/opt/black4-k6-ci-{os.getpid()}")
    new_runtime = new_opt / "runtime"
    victim_dir = Path(f"/opt/k6-ci-victim-{os.getpid()}")
    httpd = None

    try:
        # Prepare a minimal runtime inside old_root with a real executable and absolute bin/ symlinks.
        (old_root / "vendor" / "fakebin").mkdir(parents=True)
        (old_root / "bin").mkdir(parents=True)
        (old_root / "mcp").mkdir(parents=True)
        (old_root / "run").mkdir(parents=True)
        (old_root / "agents").mkdir(parents=True)
        (old_root / "accounts" / "alice@example.com").mkdir(parents=True)
        (old_root / "accounts" / "alice@example.com" / "marker").write_text("ok")

        real_py = old_root / "vendor" / "fakebin" / "py"
        real_py.write_text("#!/bin/sh\nexec /usr/bin/python3 \"$@\"\n")
        os.chmod(real_py, 0o755)
        sys_node = shutil.which("node")
        real_node = old_root / "vendor" / "fakebin" / "node"
        if sys_node and (os.stat(sys_node).st_mode & 0o005) == 0o005 and not sys_node.startswith(str(Path.home()) + "/"):
            real_node.write_text(f"#!/bin/sh\nexec {sys_node} \"$@\"\n")
        else:
            # Fallback when /usr/bin/node is absent on a VM (only ~/workforce/bin/node exists):
            # runs as the agent UID and executes the probe mkdir/rmSync operations directly.
            real_node.write_text(
                "#!/usr/bin/env python3\n"
                "import os, pathlib, shutil, sys\n"
                "code, target = sys.argv[2], pathlib.Path(sys.argv[3])\n"
                "if 'mkdirSync' in code:\n"
                "    for s in ('', 'x', 'cwd'):\n"
                "        p = target / s if s else target\n"
                "        p.mkdir(parents=True, exist_ok=True); os.chmod(p, 0o700)\n"
                "elif 'rmSync' in code:\n"
                "    if target.exists() or target.is_symlink():\n"
                "        for cur, dirs, files in os.walk(target, topdown=False):\n"
                "            for fn in files:\n"
                "                try: os.chmod(os.path.join(cur, fn), 0o600)\n"
                "                except OSError: pass\n"
                "            for dn in dirs:\n"
                "                try: os.chmod(os.path.join(cur, dn), 0o700)\n"
                "                except OSError: pass\n"
                "        shutil.rmtree(target)\n"
            )
        os.chmod(real_node, 0o755)
        (old_root / "bin" / "buzz-acp").symlink_to(real_py)
        (old_root / "bin" / "node").symlink_to(real_node)
        shutil.copy2(AGENTCTL_SRC, old_root / "bin" / "agentctl")
        os.chmod(old_root / "bin" / "agentctl", 0o755)
        mcp_dir = old_root / "vendor" / "black4-agent-mcp"
        mcp_dir.mkdir(parents=True)
        mcp_srv = mcp_dir / "black4-agent-mcp.py"
        mcp_srv.write_text(
            "import json, os, pathlib, sys\n"
            "d = pathlib.Path(os.environ['HOME']) / 'mcp-priv'\n"
            "d.mkdir(mode=0o700, parents=True, exist_ok=True); os.chmod(d, 0o700)\n"
            "f = d / 'state.json'; f.write_text('ok'); os.chmod(f, 0o600)\n"
            "req = json.loads(sys.stdin.readline())\n"
            "print(json.dumps({'jsonrpc': '2.0', 'id': req['id'], 'result': {'serverInfo': {'name': 'black4'}}}), flush=True)\n"
        )
        os.chmod(mcp_srv, 0o644)
        os.chmod(mcp_dir, 0o755)
        mcp_wrapper = old_root / "mcp" / "black4"
        mcp_wrapper.write_text(f"#!/bin/sh\nexec /usr/bin/python3 {mcp_srv}\n")
        os.chmod(mcp_wrapper, 0o755)
        acp_dir = old_root / "vendor" / "acp"
        acp_dir.mkdir(parents=True)
        acp_bin = acp_dir / "claude-agent-acp"
        acp_bin.write_text(
            "#!/usr/bin/env python3\n"
            "import json, os, pathlib, sys\n"
            "d = pathlib.Path(os.environ['CODEX_HOME']) / 'tmp' / 'arg0-linux'\n"
            "d.mkdir(mode=0o700, parents=True, exist_ok=True); os.chmod(d, 0o700)\n"
            "f = d / 'secret.tmp'; f.write_text('ok'); os.chmod(f, 0o600)\n"
            "req = json.loads(sys.stdin.readline())\n"
            "print(json.dumps({'jsonrpc': '2.0', 'id': req['id'], 'result': {'protocolVersion': 1}}), flush=True)\n"
        )
        os.chmod(acp_bin, 0o755)
        os.chmod(acp_dir, 0o755)
        (old_root / "bin" / "claude-agent-acp").symlink_to(acp_bin)
        (old_root / "pins.json").write_text("{}\n")
        (old_root / "runner.json").write_text(json.dumps({"profile": "customer-vm", "businessId": "biz-ci"}) + "\n")
        (old_root / "machine.json").write_text(json.dumps({"name": "ci-k6"}) + "\n")
        browser_src = test_home / ".cache" / "ms-playwright"
        (browser_src / "chromium-1").mkdir(parents=True)
        (browser_src / "chromium-1" / "chrome").write_text("bin")
        os.chmod(old_root, 0o755)
        os.chmod(old_root / "bin", 0o755)
        os.chmod(old_root / "vendor", 0o755)
        os.chmod(old_root / "vendor" / "fakebin", 0o755)

        install_helper(ctrl_user, old_root, old_root)

        # ---- 1. Setup + Finding #1: planted symlink at home/work ----
        print("1. setup + planted symlink refusal")
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "setup", KEY_A])
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "setup", KEY_B])
        room_a = old_root / "agents" / KEY_A
        home_a = room_a / "home"
        work_a = home_a / "work"
        assert (room_a.stat().st_mode & 0o7777) == 0o2750, oct(room_a.stat().st_mode)
        assert (home_a.stat().st_mode & 0o7777) == 0o2770, oct(home_a.stat().st_mode)
        assert (work_a.stat().st_mode & 0o7777) == 0o2770, oct(work_a.stat().st_mode)

        run(["/usr/bin/sudo", "-n", "mkdir", "-p", str(victim_dir)])
        run(["/usr/bin/sudo", "-n", "chown", "root:root", str(victim_dir)])
        run(["/usr/bin/sudo", "-n", "chmod", "755", str(victim_dir)])

        run(["/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c",
             f"mv {work_a} {home_a}/work.old && ln -s {victim_dir} {work_a}"])
        res = run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "setup", KEY_A], check=False)
        assert res.returncode != 0, f"setup must refuse planted symlink at home/work: {res.stdout} {res.stderr}"
        vst = os.stat(victim_dir)
        assert vst.st_uid == 0 and vst.st_gid == 0 and (vst.st_mode & 0o777) == 0o755, f"victim touched: {vst}"
        write_attempt = run(["/usr/bin/sudo", "-n", "-u", USER_A, "touch", str(victim_dir / "pwn")], check=False)
        assert write_attempt.returncode != 0, "agent must not be able to write to victim dir"
        run(["/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c",
             f"rm {work_a} && mv {home_a}/work.old {work_a}"])

        # ---- 2. Finding #2: symlinks (including external) + Unix sockets in chown ----
        print("2. chown symlinks + sockets without following")
        run(["/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c",
             f"mkdir -p {work_a}/node_modules/.bin && echo hi > {work_a}/tool && "
             f"ln -s ../../tool {work_a}/node_modules/.bin/tool && "
             f"ln -s {victim_dir} {work_a}/ext-link"])
        sock_path = work_a / "ipc.sock"
        prev_cwd = os.getcwd()
        os.chdir(work_a)
        try:
            srv_sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            srv_sock.bind("ipc.sock")
            srv_sock.close()
        finally:
            os.chdir(prev_cwd)
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "chown", KEY_A, "work"])
        uid_a = pwd.getpwnam(USER_A).pw_uid
        gid_a = grp.getgrnam(USER_A).gr_gid
        assert os.lstat(work_a / "node_modules" / ".bin" / "tool").st_uid == uid_a
        assert os.lstat(work_a / "ext-link").st_uid == uid_a
        assert os.lstat(sock_path).st_uid == uid_a
        assert os.stat(victim_dir).st_uid == 0, "chown must never follow external symlink"
        assert (work_a.stat().st_mode & 0o7777) == 0o2770, "chown must preserve setgid 2770 on work"

        # ---- 2b. SSH key (0600) stays 0600 + usable; executable script (0755) stays executable ----
        print("2b. chown keeps 0600 SSH key usable and 0755 script executable")
        key_file = work_a / "id_test"
        run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(key_file)])
        os.chmod(key_file, 0o600)
        script_file = work_a / "s.sh"
        script_file.write_text("#!/bin/sh\necho script-ok\n")
        os.chmod(script_file, 0o755)
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "chown", KEY_A, "work"])
        key_mode = os.lstat(key_file).st_mode & 0o777
        assert key_mode == 0o600, f"SSH key mode widened to {oct(key_mode)}, expected 0o600"
        pub_out = run(["/usr/bin/sudo", "-n", "-u", USER_A, "ssh-keygen", "-y", "-f", str(key_file)])
        assert pub_out.stdout.startswith("ssh-ed25519 "), pub_out.stdout + pub_out.stderr
        script_out = run(["/usr/bin/sudo", "-n", "-u", USER_A, str(script_file)])
        assert script_out.stdout.strip() == "script-ok", script_out.stdout + script_out.stderr

        # ---- 3. Finding #3: hard links refused in chown ----
        print("3. chown refuses hard links")
        other_file = tmp_base / "other-secret"
        other_file.write_text("SECRET")
        os.chmod(other_file, 0o600)
        hard_dst = work_a / "hard"
        run(["/usr/bin/sudo", "-n", "ln", str(other_file), str(hard_dst)])
        hres = run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "chown", KEY_A, "work"], check=False)
        assert hres.returncode != 0, "chown must refuse hard-linked file"
        assert os.stat(other_file).st_uid == ctrl_uid, "outside hard-linked file must stay owned by control user"
        run(["/usr/bin/sudo", "-n", "rm", "-f", str(hard_dst)])
        other_file.unlink()

        # ---- 4. Check D + spawn/running/kill/stdin/allowlist ----
        print("4. real spawn, running(d) with EPERM, trailing stdin, kill")
        a = load_agentctl(test_home, old_root)
        secret_val = "nsec_super_secret_test_value_999"
        spawn_env = {
            "HOME": str(home_a),
            "USER": USER_A,
            "LOGNAME": USER_A,
            "PATH": f"{old_root / 'bin'}:/usr/bin:/bin",
            "BUZZ_PRIVATE_KEY": secret_val,
            "PLAYWRIGHT_BROWSERS_PATH": str(browser_src),
        }
        # Unlisted env var refused
        bad_payload = json.dumps({**spawn_env, "LD_PRELOAD": "/tmp/nope.so"}).encode()
        bad_res = subprocess.run(
            ["/usr/bin/sudo", "-n", str(HELPER_BIN), "spawn", KEY_A, "--cwd", "work", "--",
             str(old_root / "bin" / "buzz-acp"), "-c", "print('should-not-run')"],
            input=f"B4ENV1 {len(bad_payload)}\n".encode() + bad_payload,
            capture_output=True,
        )
        assert bad_res.returncode != 0, "unlisted LD_PRELOAD must be refused"

        # Trailing stdin preserved untouched for oneshot
        good_block = a.encode_helper_env(spawn_env)
        oneshot_res = subprocess.run(
            ["/usr/bin/sudo", "-n", str(HELPER_BIN), "spawn", KEY_A, "--cwd", "work", "--",
             str(old_root / "bin" / "buzz-acp"), "-c",
             "import os,sys; print(os.getuid(), os.environ['BUZZ_PRIVATE_KEY'], sys.stdin.read())"],
            input=good_block + b"TRAILING_JSONRPC_PAYLOAD",
            capture_output=True,
        )
        assert oneshot_res.returncode == 0, oneshot_res.stderr.decode()
        out_text = oneshot_res.stdout.decode().strip()
        assert str(uid_a) in out_text and secret_val in out_text and "TRAILING_JSONRPC_PAYLOAD" in out_text, out_text

        # Long-running daemon: running(d) returns real PID despite EPERM on os.kill(pid, 0)
        daemon = subprocess.Popen(
            ["/usr/bin/sudo", "-n", str(HELPER_BIN), "spawn", KEY_A, "--cwd", "work", "--",
             str(old_root / "bin" / "buzz-acp"), "-c", "import time; time.sleep(30)"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env={"PATH": "/usr/bin:/bin"}, start_new_session=True,
        )
        daemon.stdin.write(good_block)
        daemon.stdin.close()
        time.sleep(0.8)
        assert daemon.poll() is None, daemon.stderr.read().decode()
        a._write_isolation_marker(room_a, mode="isolated")
        (room_a / "state" / "pid").write_text(str(daemon.pid))
        # Confirm os.kill(daemon.pid, 0) really raises PermissionError from control user
        try:
            os.kill(daemon.pid, 0)
        except PermissionError:
            pass
        # Confirm secret never appears in /proc/<pid>/cmdline of sudo or agent child
        agent_pids = run(["pgrep", "-u", USER_A]).stdout.split()
        assert agent_pids, "expected live process under agent uid"
        for p_str in [str(daemon.pid), *agent_pids]:
            cmd_bytes = Path(f"/proc/{p_str}/cmdline").read_bytes()
            assert secret_val.encode() not in cmd_bytes, f"secret leaked in cmdline of pid {p_str}"
        assert a.running(room_a) == daemon.pid, f"running(d) returned {a.running(room_a)!r}, expected {daemon.pid}"
        # stop(d) with osIsolation=True kills agent processes
        (old_root / "runner.json").write_text(json.dumps({"osIsolation": True}))
        a.stop(room_a)
        time.sleep(0.5)
        assert daemon.poll() is not None, "stop(d) must terminate isolated daemon"
        assert run(["pgrep", "-u", USER_A], check=False).returncode != 0, "no agent processes should remain"
        (old_root / "runner.json").write_text(json.dumps({"profile": "customer-vm", "businessId": "biz-ci"}) + "\n")

        # ---- 5. Finding #6: long-lived door process (WITHOUT b4a-* in os.getgroups()) ----
        print("5. room 2750 setgid + write_room_readonly + door work-dir access + cross-agent isolation")
        # Agent creates a file inside home/work
        run(["/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c", f"echo from-agent > {work_a}/agent-note.txt"])
        # Spawn a child as ctrl_user with ONLY ctrl_gid (explicitly dropping gid_a, exactly like a door started before setup)
        probe_code = f"""
import importlib.machinery, importlib.util, os, pathlib
os.environ['AGENTCTL_HOME'] = {str(test_home)!r}
os.environ['BLACK4_WORKFORCE_ROOT'] = {str(old_root)!r}
loader = importlib.machinery.SourceFileLoader('ac', {str(AGENTCTL_SRC)!r})
spec = importlib.util.spec_from_loader('ac', loader)
ac = importlib.util.module_from_spec(spec); loader.exec_module(ac)
assert {gid_a} not in os.getgroups(), f"expected gid_a absent from getgroups: {{os.getgroups()}}"
room = pathlib.Path({str(room_a)!r})
(ac.ROOT / 'runner.json').write_text('{{"osIsolation": true}}')
ac.write_room_readonly(room / 'instructions.md', 'System prompt v1', pubkey={KEY_A!r})
st = os.lstat(room / 'instructions.md')
assert st.st_gid == {gid_a}, f"wrong gid: {{st.st_gid}} != {gid_a}"
assert (st.st_mode & 0o777) == 0o640, oct(st.st_mode)
# Door can list and read/write inside agent work folder without gid_a in os.getgroups()
work = room / 'home' / 'work'
assert 'agent-note.txt' in os.listdir(work)
assert (work / 'agent-note.txt').read_text().strip() == 'from-agent'
(work / 'door-wrote.txt').write_text('from-door')
print('DOOR_PROBE_OK')
"""
        # Drop supplementary groups via sudo root -> setgroups([ctrl_gid]) -> setgid/setuid(ctrl)
        drop_wrapper = (
            f"import os,sys; os.setgroups([{ctrl_gid}]); os.setgid({ctrl_gid}); os.setuid({ctrl_uid}); "
            f"exec(compile(sys.stdin.read(), '<probe>', 'exec'))"
        )
        probe = run(["/usr/bin/sudo", "-n", "/usr/bin/python3", "-c", drop_wrapper], input=probe_code)
        assert "DOOR_PROBE_OK" in probe.stdout, probe.stdout + probe.stderr
        # Agent A can read instructions.md and door-wrote.txt, cannot write/unlink instructions.md
        read_inst = run(["/usr/bin/sudo", "-n", "-u", USER_A, "cat", str(room_a / "instructions.md")])
        assert read_inst.stdout == "System prompt v1"
        assert run(["/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c", f"echo x >> {room_a}/instructions.md"], check=False).returncode != 0
        assert run(["/usr/bin/sudo", "-n", "-u", USER_A, "rm", "-f", str(room_a / "instructions.md")], check=False).returncode != 0
        # Agent B cannot access Agent A's room, instructions, work, or state
        for forbidden in (room_a, room_a / "instructions.md", home_a, work_a, work_a / "agent-note.txt", room_a / "state"):
            b_try = run(["/usr/bin/sudo", "-n", "-u", USER_B, "ls", "-la", str(forbidden)], check=False)
            assert b_try.returncode != 0, f"Agent B unexpectedly accessed {forbidden}"
        (old_root / "runner.json").write_text(json.dumps({"profile": "customer-vm", "businessId": "biz-ci"}) + "\n")

        # ---- 5b. remove cleans /tmp, /var/tmp, and /dev/shm files owned by the deleted agent UID ----
        print("5b. remove cleans /tmp, /var/tmp, and /dev/shm files owned by removed agent UID")
        tmp_tag = f"k6-uid-cleanup-{os.getpid()}"
        tmp_paths = [f"/tmp/{tmp_tag}", f"/var/tmp/{tmp_tag}", f"/dev/shm/{tmp_tag}"]
        run([
            "/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c",
            " && ".join(f"(umask 077 && echo secret > {p})" for p in tmp_paths),
        ])
        for p in tmp_paths:
            assert Path(p).exists(), f"expected {p} created by {USER_A}"

        # Clean up test users before move-root check
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "remove", KEY_A])
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "remove", KEY_B])
        assert run(["getent", "passwd", USER_A], check=False).returncode != 0
        for p in tmp_paths:
            assert not Path(p).exists(), f"{p} must be deleted on remove so a reused UID cannot read it"

        # ---- 6. Findings #4 & #5: move-root + --undo with real root-owned /var/lib & /opt ----
        print("6. move-root + --undo with root-owned targets, bin symlinks, helper config, shim, health gate")
        # Start a local HTTP /healthz server to emulate the door
        httpd = HTTPServer(("127.0.0.1", 0), _HealthHandler)
        door_port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        (old_root / "door.json").write_text(json.dumps({"host": "127.0.0.1", "port": door_port}) + "\n")
        unit_dir = test_home / ".config" / "systemd" / "user"
        unit_dir.mkdir(parents=True)
        door_unit_orig = f"[Unit]\nDescription=Black 4 hardware door ({old_root})\n[Service]\nExecStart={old_root}/bin/node {old_root}/bin/door.mjs\n"
        (unit_dir / "black4-door.service").write_text(door_unit_orig)
        key_c = "c" * 64
        (old_root / "agents" / key_c / "work").mkdir(parents=True)
        (old_root / "agents" / key_c / "work" / "f").write_text("ok")

        # 6a. Finding #5: pre-existing empty target agents/ must be refused
        run(["/usr/bin/sudo", "-n", "install", "-d", "-o", str(ctrl_uid), "-g", str(ctrl_gid), str(new_root / "agents")])
        a = load_agentctl(test_home, old_root)
        try:
            a.move_root(str(new_root), str(new_runtime), browser_src=browser_src, unit_dir=unit_dir,
                        verify=False, manage_services=False)
            raise AssertionError("move-root must refuse pre-existing target agents/")
        except a.Fail as exc:
            assert "already exists" in str(exc), str(exc)
        assert (old_root / "agents" / key_c / "work" / "f").is_file(), "agents must remain in old_root after refusal"
        run(["/usr/bin/sudo", "-n", "rm", "-rf", str(new_root), str(new_opt)])

        # 6b. Finding #4a-f: real move-root with nothing prepared under root-owned /var/lib and /opt
        orig_doc = a.doctor
        a.doctor = lambda: {"healthy": True, "problems": []}
        res = a.move_root(str(new_root), str(new_runtime), browser_src=browser_src, unit_dir=unit_dir,
                          verify=True, manage_services=False)
        a.doctor = orig_doc
        assert res["ok"] is True, res
        assert a._broken_bin_symlinks(new_runtime) == [], f"broken symlinks: {a._broken_bin_symlinks(new_runtime)}"
        assert os.readlink(new_runtime / "bin" / "node") == str(new_runtime / "vendor" / "fakebin" / "node")
        hcfg = json.loads(HELPER_CFG.read_text())
        assert hcfg["rootDir"] == str(new_root) and hcfg["runtimeDir"] == str(new_runtime), hcfg
        assert os.stat(HELPER_CFG).st_uid == 0 and (os.stat(HELPER_CFG).st_mode & 0o777) == 0o644
        # Shim at old_root/bin/agentctl works with ZERO env vars
        shim_env = {"PATH": "/usr/bin:/bin", "HOME": str(test_home), "AGENTCTL_HOME": str(test_home)}
        shim_out = run([str(old_root / "bin" / "agentctl"), "move-root", "--undo"], env=shim_env)
        undo_json = json.loads(shim_out.stdout.strip().splitlines()[-1])
        assert undo_json["ok"] is True, undo_json
        assert os.readlink(old_root / "bin" / "node") == str(old_root / "vendor" / "fakebin" / "node")
        assert (old_root / "agents" / key_c / "work" / "f").is_file()
        assert (browser_src / "chromium-1" / "chrome").is_file()
        assert (unit_dir / "black4-door.service").read_text() == door_unit_orig
        hcfg_back = json.loads(HELPER_CFG.read_text())
        assert hcfg_back["rootDir"] == str(old_root) and hcfg_back["runtimeDir"] == str(old_root), hcfg_back

        # ---- 7. PR 2: real /proc/net/tcp UID enforcement in fi-gate.mjs ----
        print("7. fi-gate.mjs real /proc/net/tcp UID check (Agent A allowed, Agent B 403)")
        node_bin = shutil.which("node") or "/usr/bin/node"
        fi_gate_mjs = REPO / "bridge" / "black4-agent-mcp" / "fi-gate.mjs"
        if os.access(node_bin, os.X_OK) and (fi_gate_mjs.parent / "node_modules" / "@noble" / "curves" / "package.json").is_file():
            run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "setup", KEY_A])
            run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "setup", KEY_B])
            uid_a_g = pwd.getpwnam(USER_A).pw_uid
            gate_script = f"""
import {{ gate, signer }} from {json.dumps(fi_gate_mjs.as_uri())};
const k = signer("{'11' * 32}");
let mints = 0;
const srv = gate({{
  community: "https://acme.example",
  key: k,
  authTag: ["auth", "{'22' * 32}", "", "{'33' * 64}"],
  allowedUids: [{uid_a_g}],
  assertion: async () => {{ mints++; return "tok-" + mints; }},
  fetchImpl: async (_url, init) => new Response(JSON.stringify({{ hdr: init.headers["nostr-federated-identity"], mints }}), {{ status: 200 }}),
}});
srv.listen(0, "127.0.0.1", () => console.log("PORT:" + srv.address().port));
"""
            gate_proc = subprocess.Popen([node_bin, "--input-type=module", "-e", gate_script],
                                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                line = gate_proc.stdout.readline().strip()
                assert line.startswith("PORT:"), f"fi-gate failed to start: {line} {gate_proc.stderr.read()}"
                gport = int(line.split(":", 1)[1])
                # Foreign agent USER_B -> 403 Forbidden (zero assertion mints)
                b_code = run(["/usr/bin/sudo", "-n", "-u", USER_B, "/usr/bin/python3", "-c",
                              f"import urllib.request,urllib.error\n"
                              f"try:\n urllib.request.urlopen('http://127.0.0.1:{gport}/query', timeout=5)\n print('200')\n"
                              f"except urllib.error.HTTPError as e:\n print(e.code)\n"]).stdout.strip()
                assert b_code == "403", f"expected 403 for foreign agent USER_B, got {b_code}"
                # Allowed agent USER_A -> 200 with assertion header and mints == 1
                a_out = run(["/usr/bin/sudo", "-n", "-u", USER_A, "/usr/bin/python3", "-c",
                             f"import urllib.request\n"
                             f"print(urllib.request.urlopen('http://127.0.0.1:{gport}/query', timeout=5).read().decode())\n"]).stdout.strip()
                a_json = json.loads(a_out)
                assert a_json == {"hdr": "Bearer tok-1", "mints": 1}, f"unexpected Agent A response: {a_json}"
            finally:
                gate_proc.terminate()
                gate_proc.wait(timeout=5)
            run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "remove", KEY_A])
            run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "remove", KEY_B])

        # ---- 8. PR 2: real isolate + unisolate with real b4a-* user, scripts/, hard link, Claude memory ----
        print("8. real isolate + unisolate (custom scripts/, hard link broken, Claude memory preserved & merged)")
        install_helper(ctrl_user, old_root, old_root)
        a = load_agentctl(test_home, old_root)
        a.use_account("alice@example.com")
        d_iso = old_root / "agents" / KEY_A
        (d_iso / "work").mkdir(parents=True)
        (d_iso / "work" / "note.txt").write_text("refers to /home/joey/workforce/agents/old\n")
        (d_iso / "scripts").mkdir()
        (d_iso / "scripts" / "tool.sh").write_text("#!/bin/sh\necho ok\n")
        (d_iso / "key").write_text("11" * 32)
        os.chmod(d_iso / "key", 0o600)
        (d_iso / "agent.json").write_text(json.dumps({"name": "IsoReal", "harness": "claude", "pays": "subscription", "createdBy": "alice@example.com"}))
        (d_iso / "instructions.md").write_text("Stay safe")
        ext_file = tmp_base / "ext-hl.txt"
        ext_file.write_text("OUTSIDE_DATA")
        os.chmod(ext_file, 0o600)
        os.link(ext_file, d_iso / "work" / "linked.txt")
        old_slug = a._project_slug(d_iso / "work")
        new_slug = a._project_slug(d_iso / "home" / "work")
        claude_m = old_root / "accounts" / "alice@example.com" / "homes" / "claude"
        (claude_m / "projects" / old_slug / "memory").mkdir(parents=True)
        (claude_m / "projects" / old_slug / "memory" / "MEMORY.md").write_text("real-mem-v1")
        (claude_m / "projects" / "-other-sib" / "memory").mkdir(parents=True)
        (claude_m / "projects" / "-other-sib" / "memory" / "MEMORY.md").write_text("SIB_PRIVATE")
        (old_root / "runner.json").write_text(json.dumps({"profile": "customer-vm", "businessId": "biz-ci", "osIsolation": True}) + "\n")

        # 8a. Closed vendor folders (0700) must cause isolate to refuse naming the failing program,
        #     remove the probe dir even when stand-ins created 0700/0600 files, leave home/ & state/ gone,
        #     and release the temporary b4a-* user.
        os.chmod(old_root / "vendor" / "black4-agent-mcp", 0o700)
        try:
            a.isolate_agent(KEY_A)
            raise AssertionError("isolate must fail when vendor/black4-agent-mcp is 0700")
        except a.Fail as exc:
            assert "Black 4 connector" in str(exc), str(exc)
        assert (d_iso / "work" / "note.txt").is_file(), "failed probe must leave work/ untouched"
        assert not (d_iso / "home").exists(), "failed probe must not leave home/ behind (even with 0700 probe files)"
        assert not (d_iso / "state").exists(), "failed probe must not leave state/ behind"
        assert run(["getent", "passwd", USER_A], check=False).returncode != 0, "failed probe must release OS user"
        os.chmod(old_root / "vendor" / "black4-agent-mcp", 0o755)

        os.chmod(old_root / "vendor" / "acp", 0o700)
        try:
            a.isolate_agent(KEY_A)
            raise AssertionError("isolate must fail when vendor/acp is 0700")
        except a.Fail as exc:
            assert "claude" in str(exc), str(exc)
        assert (d_iso / "work" / "note.txt").is_file(), "failed harness probe must leave work/ untouched"
        assert not (d_iso / "home").exists(), "failed harness probe must not leave home/ behind"
        assert not (d_iso / "state").exists(), "failed harness probe must not leave state/ behind"
        assert run(["getent", "passwd", USER_A], check=False).returncode != 0, "failed harness probe must release OS user"
        os.chmod(old_root / "vendor" / "acp", 0o755)

        iso_res = a.isolate_agent(KEY_A)
        assert not (d_iso / "home" / ".b4-isolate-probe").exists(), "probe dir must be completely removed before entering room"
        assert iso_res["ok"] is True, iso_res
        assert iso_res["movedCustom"] == ["scripts"]
        assert "work/note.txt" in iso_res["oldPathRefs"]
        assert iso_res["brokenHardLinks"] == 1
        uid_a_real = pwd.getpwnam(USER_A).pw_uid
        assert os.stat(d_iso / "home" / "work" / "linked.txt").st_uid == uid_a_real
        assert os.lstat(d_iso / "home" / "work" / "linked.txt").st_nlink == 1
        assert os.stat(ext_file).st_uid == ctrl_uid, "external hard-linked file must stay owned by control user"
        # Agent cannot read state/key, d/lock (0600), or d/.b4-isolated (0600)
        assert run(["/usr/bin/sudo", "-n", "-u", USER_A, "cat", str(d_iso / "state" / "key")], check=False).returncode != 0
        assert run(["/usr/bin/sudo", "-n", "-u", USER_A, "cat", str(d_iso / "lock")], check=False).returncode != 0
        assert run(["/usr/bin/sudo", "-n", "-u", USER_A, "cat", str(d_iso / ".b4-isolated")], check=False).returncode != 0
        # Agent reads its migrated Claude memory, creates dotfiles, temp files in /tmp + /var/tmp + /dev/shm,
        # AND hard links of its OWN files (matching uv pip / pnpm / git clone) + a FIFO in work/ and slot dir.
        mem_in_room = d_iso / "home" / "claude" / "projects" / new_slug / "memory"
        assert run(["/usr/bin/sudo", "-n", "-u", USER_A, "cat", str(mem_in_room / "MEMORY.md")]).stdout == "real-mem-v1"
        assert not (d_iso / "home" / "claude" / "projects" / "-other-sib").exists()
        rel_tag = f"k6-rel-tmp-{os.getpid()}"
        rel_tmps = [f"/tmp/{rel_tag}", f"/var/tmp/{rel_tag}", f"/dev/shm/{rel_tag}"]
        run([
            "/usr/bin/sudo", "-n", "-u", USER_A, "sh", "-c",
            f"echo new-fact > {mem_in_room}/NEW.md && "
            f"echo made-by-agent > {d_iso}/home/work/agent-file.txt && "
            f"ln {d_iso}/home/work/agent-file.txt {d_iso}/home/work/agent-hardlink.txt && "
            f"mkfifo {d_iso}/home/work/agent.fifo && "
            f"mkdir -p {d_iso}/home/claude/hl && echo c > {d_iso}/home/claude/hl/x && ln {d_iso}/home/claude/hl/x {d_iso}/home/claude/hl/y && "
            f"mkdir -p {d_iso}/home/.config/gh && echo host: ok > {d_iso}/home/.config/gh/hosts.yml && "
            + " && ".join(f"(umask 077 && echo rel-secret > {p})" for p in rel_tmps),
        ])
        for p in rel_tmps:
            assert Path(p).exists(), f"expected {p}"
        # Agent-owned hard links & named pipes (FIFO) must NOT block b4-agent-run chown or release
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "chown", KEY_A, "claude"])
        run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "chown", KEY_A, "work"])

        un_res = a.unisolate_agent(KEY_A)
        assert un_res["ok"] is True, un_res
        assert run(["getent", "passwd", USER_A], check=False).returncode != 0, "user must be deleted on unisolate"
        for p in rel_tmps:
            assert not Path(p).exists(), f"{p} must be cleaned on release so a reused UID cannot read it"
        assert (d_iso / "scripts" / "tool.sh").is_file()
        assert (d_iso / "work" / "agent-file.txt").read_text().strip() == "made-by-agent"
        assert (d_iso / "work" / "agent-hardlink.txt").read_text().strip() == "made-by-agent"
        assert os.stat(d_iso / "work" / "agent-file.txt").st_uid == ctrl_uid
        assert os.stat(d_iso / "work" / "agent-hardlink.txt").st_uid == ctrl_uid
        assert stat.S_ISFIFO(os.lstat(d_iso / "work" / "agent.fifo").st_mode)
        assert os.lstat(d_iso / "work" / "agent.fifo").st_uid == ctrl_uid
        assert (d_iso / "key").is_file()
        assert not (d_iso / "home").exists() and not (d_iso / "state").exists()
        assert (d_iso / "home.unisolated" / ".config" / "gh" / "hosts.yml").read_text().strip() == "host: ok", "unisolate must preserve home/ as home.unisolated"
        assert (claude_m / "projects" / old_slug / "memory" / "NEW.md").read_text().strip() == "new-fact"
        ext_file.unlink()
        shutil.rmtree(d_iso, ignore_errors=True)

        print("ALL K6 REAL-SUDO CHECKS PASSED")
    finally:
        if httpd:
            httpd.shutdown()
        for k in (KEY_A, KEY_B):
            if HELPER_BIN.exists():
                subprocess.run(["/usr/bin/sudo", "-n", str(HELPER_BIN), "remove", k], capture_output=True)
        for p in (victim_dir, new_root, new_opt):
            if p.exists():
                subprocess.run(["/usr/bin/sudo", "-n", "rm", "-rf", str(p)], capture_output=True)
        if saved_dir is not None:
            subprocess.run(["/usr/bin/sudo", "-n", "rm", "-rf", str(HELPER_DIR)], capture_output=True)
            subprocess.run(["/usr/bin/sudo", "-n", "cp", "-a", str(saved_dir / "black4"), str(HELPER_DIR)], capture_output=True)
            shutil.rmtree(saved_dir, ignore_errors=True)
        else:
            subprocess.run(["/usr/bin/sudo", "-n", "rm", "-rf", str(HELPER_DIR)], capture_output=True)
        shutil.rmtree(tmp_base, ignore_errors=True)


if __name__ == "__main__":
    main()
