"""Tests for machine/b4-agent-run's user/group teardown (verb_remove and
verb_release). No root and no real OS users: pwd, grp, _run_cmd, pids_for_uid,
os.kill and time.sleep are fakes, and the agent room is a throwaway temp tree
owned by the test user, so the suite runs anywhere python3 does. Run from the
repo root: python3 -m unittest discover -s machine/tests -p 'test_b4_agent_run.py'
"""
import contextlib, importlib.machinery, importlib.util, io, json, os, signal, stat, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HELPER = Path(__file__).resolve().parent.parent / "b4-agent-run"
PUBKEY = "ab" * 32
USER = f"b4a-{PUBKEY[:12]}"
CTRL = "ctrl-test"  # a fictional control user
AGENT_UID = 424242
AGENT_GID = 424243


def load():
    loader = importlib.machinery.SourceFileLoader("b4_agent_run", str(HELPER))
    spec = importlib.util.spec_from_loader("b4_agent_run", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


b4 = load()


class TeardownHonesty(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.room = self.root / "agents" / PUBKEY
        (self.room / "home" / "work").mkdir(parents=True)
        (self.room / "state").mkdir()
        self.cfg = {"controlUser": CTRL, "rootDir": str(self.root), "runtimeDir": str(self.root / "runtime")}
        # The control user is the test user, so release's fchown/fchmod on the
        # room works without root.
        self.users = {
            CTRL: SimpleNamespace(pw_name=CTRL, pw_uid=os.getuid(), pw_gid=os.getgid()),
            USER: SimpleNamespace(pw_name=USER, pw_uid=AGENT_UID, pw_gid=AGENT_GID),
        }
        self.groups = {USER: SimpleNamespace(gr_name=USER, gr_mem=[CTRL])}
        self.events = []
        self.pids_iter = None
        self.userdel = self._userdel_ok
        self.groupdel = self._groupdel_ok
        for target, name, new in (
            (b4, "pwd", SimpleNamespace(getpwnam=self._fake_getpwnam)),
            (b4, "grp", SimpleNamespace(getgrnam=self._fake_getgrnam, getgrall=self._fake_getgrall)),
            (b4, "_run_cmd", self._fake_run_cmd),
            (b4, "pids_for_uid", self._fake_pids),
            (b4, "_cleanup_uid_temp_files", lambda uid, ctrl_uid: None),
            (b4, "chown_tree_nofollow", lambda *a, **k: None),
            (b4.os, "kill", self._fake_kill),
            (b4.time, "sleep", lambda seconds: None),
        ):
            patcher = mock.patch.object(target, name, new)
            patcher.start()
            self.addCleanup(patcher.stop)

    def _fake_getpwnam(self, name):
        return self.users[name]  # KeyError when absent, like pwd.getpwnam

    def _fake_getgrnam(self, name):
        return self.groups[name]

    def _fake_getgrall(self):
        return list(self.groups.values())

    def _fake_pids(self, uid):
        pids = [] if self.pids_iter is None else next(self.pids_iter, [])
        self.events.append(("pids", tuple(pids)))
        return list(pids)

    def _fake_kill(self, pid, sig):
        self.events.append(("kill", pid, sig))

    def _fake_run_cmd(self, args, check=True):
        self.events.append(("cmd", args[0]))
        if args[0] == "/usr/sbin/userdel":
            return self.userdel(args)
        if args[0] == "/usr/sbin/groupdel":
            return self.groupdel(args)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    def _userdel_ok(self, args):
        del self.users[USER]
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    def _userdel_fail(self, args):
        return SimpleNamespace(returncode=8, stdout="", stderr=f"userdel: user {USER} is currently used by process 123")

    def _groupdel_ok(self, args):
        del self.groups[USER]
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    def _groupdel_fail(self, args):
        return SimpleNamespace(returncode=10, stdout="", stderr="groupdel: can't update group file")

    def _call(self, verb):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            verb(self.cfg, [PUBKEY])
        return json.loads(out.getvalue())

    def _call_error(self, verb):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), self.assertRaises(b4.HelperError) as cm:
            verb(self.cfg, [PUBKEY])
        self.assertEqual(out.getvalue(), "")  # a failed teardown never prints ok:true
        return str(cm.exception)

    def _cmds(self):
        return [e[1] for e in self.events if e[0] == "cmd"]

    def test_remove_surviving_user_raises(self):
        self.userdel = self._userdel_fail
        msg = self._call_error(b4.verb_remove)
        self.assertIn(USER, msg)
        self.assertIn("8", msg)
        self.assertIn("currently used by process", msg)
        self.assertNotIn("/usr/sbin/groupdel", self._cmds())

    def test_release_surviving_user_raises(self):
        self.userdel = self._userdel_fail
        msg = self._call_error(b4.verb_release)
        self.assertIn(USER, msg)
        self.assertIn("8", msg)
        self.assertIn("currently used by process", msg)
        self.assertNotIn("/usr/sbin/groupdel", self._cmds())

    def test_remove_surviving_group_raises(self):
        self.groupdel = self._groupdel_fail
        msg = self._call_error(b4.verb_remove)
        self.assertIn(USER, msg)
        self.assertIn("10", msg)
        self.assertIn("can't update group file", msg)
        self.assertEqual(self._cmds(), ["/usr/sbin/userdel", "/usr/bin/gpasswd", "/usr/sbin/groupdel"])

    def test_release_surviving_group_raises(self):
        self.groupdel = self._groupdel_fail
        msg = self._call_error(b4.verb_release)
        self.assertIn(USER, msg)
        self.assertIn("10", msg)
        self.assertIn("can't update group file", msg)
        self.assertEqual(self._cmds(), ["/usr/sbin/userdel", "/usr/bin/gpasswd", "/usr/sbin/groupdel"])

    def test_remove_clean(self):
        res = self._call(b4.verb_remove)
        self.assertEqual(res, {"ok": True, "osUser": USER})
        self.assertFalse(self.room.exists())
        self.assertEqual(self._cmds(), ["/usr/sbin/userdel", "/usr/bin/gpasswd", "/usr/sbin/groupdel"])

    def test_release_clean(self):
        res = self._call(b4.verb_release)
        self.assertEqual(res, {"ok": True, "osUser": USER, "released": True})
        self.assertTrue(self.room.is_dir())  # release keeps the room by design
        self.assertEqual(stat.S_IMODE(self.room.stat().st_mode), 0o700)
        self.assertEqual(self._cmds(), ["/usr/sbin/userdel", "/usr/bin/gpasswd", "/usr/sbin/groupdel"])

    def test_remove_already_absent(self):
        del self.users[USER]
        del self.groups[USER]
        res = self._call(b4.verb_remove)
        self.assertEqual(res, {"ok": True, "osUser": USER})
        self.assertEqual(self._cmds(), [])

    def test_release_already_absent(self):
        del self.users[USER]
        del self.groups[USER]
        res = self._call(b4.verb_release)
        self.assertEqual(res, {"ok": True, "osUser": USER, "released": True})
        self.assertEqual(self._cmds(), [])

    def _assert_waits_for_reap(self, verb):
        # SIGTERM list, grace poll (busy), grace poll (clear), SIGKILL list,
        # then a respawned pid the post-SIGKILL wait must poll away.
        self.pids_iter = iter([[123], [123], [], [], [456], []])
        res = self._call(verb)
        self.assertTrue(res["ok"])
        self.assertIn(("kill", 123, signal.SIGTERM), self.events)
        pids_calls = [i for i, e in enumerate(self.events) if e[0] == "pids"]
        self.assertEqual(len(pids_calls), 6)
        self.assertEqual(self.events[pids_calls[-2]], ("pids", (456,)))
        self.assertEqual(self.events[pids_calls[-1]], ("pids", ()))
        userdel_at = self.events.index(("cmd", "/usr/sbin/userdel"))
        self.assertLess(pids_calls[-1], userdel_at)

    def test_remove_waits_for_reap_before_userdel(self):
        self._assert_waits_for_reap(b4.verb_remove)

    def test_release_waits_for_reap_before_userdel(self):
        self._assert_waits_for_reap(b4.verb_release)


if __name__ == "__main__":
    unittest.main()
