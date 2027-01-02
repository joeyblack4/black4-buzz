"""Isolate room-program probe, end to end: a goose agent isolates through
ISOLATE_PROBE_HARNESS_CMD["goose"], and an unexpected probe error rolls back a
fresh isolation exactly like a failed check. Complements the static table test
in test_agentctl.py with real isolate_agent coverage; kept in its own file so
the room work in #546/#547 merges without conflicts. Run from the repo root:
python3 -m unittest discover -s machine/tests -p test_isolate_probe.py
"""
import json

import test_agentctl as ta


class IsolateProbeRollback(ta.Base):
    _install_fake_helper_sudo = ta.K6OsIsolationPr2._install_fake_helper_sudo
    _enable_isolation = ta.K6OsIsolationPr2._enable_isolation

    def _fake_goose(self):
        """A goose that records how the probe launched it, then answers initialize."""
        argv_file = self.home / "goose-probe-argv.jsonl"
        ta.write_exe(self.a.BIN / "goose", f"""#!{ta.PY}
import json, sys
with open({str(argv_file)!r}, "a") as f:
    f.write(json.dumps(sys.argv) + "\\n")
sys.stdin.readline()
print(json.dumps({{"jsonrpc": "2.0", "id": 1, "result": {{"ok": True}}}}), flush=True)
""")
        return argv_file

    def _crash_probe(self, exc):
        def boom(d, s):
            raise exc
        orig = self.a._probe_isolated_room_programs
        self.a._probe_isolated_room_programs = boom
        self.addCleanup(setattr, self.a, "_probe_isolated_room_programs", orig)

    def test_goose_isolate_probes_goose_acp_and_succeeds(self):
        self.sign_in()
        calls_file = self._install_fake_helper_sudo()
        argv_file = self._fake_goose()
        d = self.make_agent("goose")
        (d / "work").mkdir(exist_ok=True)
        (d / "work" / "keep.txt").write_text("untouched")
        self._enable_isolation()

        iso = self.a.isolate_agent(d.name)
        self.assertTrue(iso["ok"], iso)
        # The probe must resolve ISOLATE_PROBE_HARNESS_CMD["goose"] =
        # ("goose", ("acp",)) and launch exactly that.
        launches = [json.loads(l) for l in argv_file.read_text().splitlines() if l.strip()]
        self.assertEqual(len(launches), 1, launches)
        self.assertEqual(launches[0][0], str(self.a.BIN / "goose"))
        self.assertEqual(launches[0][1:], ["acp"])
        spawns = [json.loads(l) for l in calls_file.read_text().splitlines() if l.strip()]
        spawn_args = [c["args"] for c in spawns if c["verb"] == "spawn"]
        self.assertTrue(any(str(self.a.BLACK4_MCP) in a for a in spawn_args), spawn_args)
        self.assertTrue(any(str(self.a.BIN / "goose") in a and "acp" in a for a in spawn_args), spawn_args)
        self.assertTrue(self.a.agent_is_isolated(d))
        self.assertEqual(self.a._load_isolate_journal()["agents"][d.name]["status"], "isolated")
        self.assertTrue((d / "home" / "work" / "keep.txt").is_file())
        self.assertFalse((d / "home" / ".b4-isolate-probe").exists(), "ephemeral probe dir must be cleaned up")

    def test_unexpected_probe_error_rolls_back_fresh_isolate_and_restarts_agent(self):
        self.sign_in()
        calls_file = self._install_fake_helper_sudo()
        d = self.make_agent("claude")
        (d / "work").mkdir(exist_ok=True)
        (d / "work" / "keep.txt").write_text("untouched")
        self.a._start(d)
        self.assertTrue(self.wait_running(d), "agent must be running before isolate")
        self._enable_isolation()
        self._crash_probe(RuntimeError("injected probe crash"))

        with self.assertRaises(self.a.Fail) as cm:
            self.a.isolate_agent(d.name)
        msg = str(cm.exception)
        self.assertIn("unexpected RuntimeError", msg)
        self.assertIn("injected probe crash", msg)
        # Full rollback: empty room dirs removed, OS user released, journal
        # entry cleared, work/ un-moved, and the running agent started again.
        self.assertFalse((d / "home" / "work").exists())
        self.assertFalse((d / "home").exists())
        self.assertFalse((d / "state").exists())
        releases = [json.loads(l) for l in calls_file.read_text().splitlines() if l.strip()]
        self.assertTrue(any(c["verb"] == "release" and c["args"][:1] == [d.name] for c in releases), releases)
        self.assertNotIn(d.name, self.a._load_isolate_journal()["agents"])
        self.assertTrue((d / "work" / "keep.txt").is_file(), "failed probe must leave work/ un-moved")
        self.assertFalse(self.a.agent_is_isolated(d))
        self.assertTrue(self.wait_running(d), "previously running agent must be restarted after rollback")

    def test_resuming_isolate_keeps_journal_and_reraises_probe_error(self):
        self.sign_in()
        self._install_fake_helper_sudo()
        d = self.make_agent("claude")
        self._enable_isolation()
        journal = self.a._load_isolate_journal()
        journal["agents"][d.name] = {
            "status": "in_progress", "wasRunning": False,
            "movedCustom": [], "movedState": [], "oldPathRefs": [],
        }
        self.a._save_isolate_journal(journal)
        self._crash_probe(RuntimeError("injected probe crash"))

        # A resume keeps today's behavior: the raw error propagates and the
        # in_progress record stays so the next isolate can finish the move.
        with self.assertRaises(RuntimeError):
            self.a.isolate_agent(d.name)
        rec = self.a._load_isolate_journal()["agents"].get(d.name)
        self.assertIsInstance(rec, dict)
        self.assertEqual(rec["status"], "in_progress")
        self.assertTrue((d / "home").is_dir(), "resume must not roll back the half-made room")
        self.assertTrue((d / "state").is_dir())