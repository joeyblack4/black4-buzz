"""A check that could not run says so, instead of standing the last answer.

Three places where agentctl used to turn "I could not look" into a statement
about the world: an unreadable config read as an absent one, a local fault
filed as the CLI failing to launch, and a runtime root that was never there
reported as five uninstalled harnesses. Run from the repo root:
python3 -m unittest discover -s machine/tests -p test_signin_honesty.py
"""
import json
import os
import tempfile
import unittest
from pathlib import Path

import test_agentctl as ta

AS_ROOT = os.geteuid() == 0


class UnreadableConfigIsNotAnAbsentOne(ta.DeviceBase):
    def _unreadable_config(self):
        """The config.toml cli_home keeps for the CLI, made unreadable."""
        config = self.a.cli_home("grok") / "config.toml"
        config.write_text('[the-cli]\nkept = "whatever it wrote"\n')

        def readable_again():
            # The temporary root may already be gone by teardown; a mode we
            # cannot restore is not this test's business.
            try: config.chmod(0o600)
            except OSError: pass

        self.addCleanup(readable_again)
        config.chmod(0o000)
        return config

    @unittest.skipIf(AS_ROOT, "root reads an unreadable file anyway")
    def test_cli_home_raises_a_local_fault_rather_than_guessing_an_empty_config(self):
        self._unreadable_config()
        # Absent means there is nothing of the CLI's to keep, so "" is the truth.
        # Unreadable means this machine failed at a file it owns; answering ""
        # would hand the CLI a config we guessed at and lose what it wrote.
        with self.assertRaises(self.a.LocalFault) as cm:
            self.a.cli_home("grok")
        self.assertIn("config.toml", str(cm.exception))
        self.assertIn("cannot be read", str(cm.exception))

    @unittest.skipIf(AS_ROOT, "root reads an unreadable file anyway")
    def test_the_grok_check_does_not_file_it_as_the_cli_failing_to_launch(self):
        self.sign_in_device("grok")
        self._unreadable_config()
        # device_env is built before the subprocess try, so the fault reaches
        # run_check instead of being swallowed by `except (TimeoutExpired, OSError)`
        # -- PermissionError is an OSError, which is how it used to land in the
        # offline bucket and stand the last answer.
        with self.assertRaises(self.a.LocalFault):
            self.a.run_grok_check()


class ALocalFaultDoesNotStandTheLastAnswer(ta.DeviceBase):
    def test_the_answer_becomes_unknown_and_says_why(self):
        self.sign_in_device("grok")
        cache = self.a.CRED_RUN / "grok-check.json"
        self.assertTrue(json.loads(cache.read_text())["ok"], "setup: grok must start signed in")
        self.assertTrue(self.a.signed_in("grok")[0])

        def cannot_ask(slot):
            raise self.a.LocalFault("/somewhere/config.toml cannot be read: [Errno 13] Permission denied")

        self.a.check_slot = cannot_ask
        self.a.run_check("grok")

        answer = json.loads(cache.read_text())
        # Not True, which is what "the last answer stands" used to keep, and not
        # False either: nothing was learned about the sign-in.
        self.assertIsNone(answer["ok"])
        self.assertIn("Permission denied", answer["why"])
        self.assertIsNone(self.a.signed_in("grok")[0])

    def test_being_offline_still_stands_the_last_answer(self):
        self.sign_in_device("grok")
        cache = self.a.CRED_RUN / "grok-check.json"
        self.a.check_slot = lambda slot: (None, None)
        self.a.run_check("grok")
        # Unchanged behaviour: the provider could not be reached, which says
        # nothing against a sign-in that answered a moment ago.
        answer = json.loads(cache.read_text())
        self.assertTrue(answer["ok"])
        self.assertNotIn("why", answer)


class DoctorNamesTheRootItRead(ta.Base):
    def test_a_runtime_that_is_there_but_a_root_that_is_not_is_also_nowhere(self):
        # The case that fooled me on the real host: BLACK4_RUNTIME_ROOT named, so
        # the binaries were found, but ROOT still came from $HOME -- so pins.json
        # was looked for in a root that was never the runner's, and reported
        # missing while it sat safe under the real one.
        elsewhere = tempfile.TemporaryDirectory()
        self.addCleanup(elsewhere.cleanup)
        runtime = self.a.RUNTIME
        self.a.set_root(Path(elsewhere.name), runtime=str(runtime))
        self.assertTrue(self.a.BIN.is_dir(), "setup: the runtime must still be found")
        self.assertFalse(self.a.PINS.exists(), "setup: the root must hold no pins")

        r = self.a.doctor()
        self.assertEqual(len(r["problems"]), 1, r["problems"])
        self.assertIn("no install under root", r["problems"][0])
        self.assertNotIn("pins.json is missing", r["problems"][0])

    def test_an_empty_root_is_one_problem_not_six_faces_of_it(self):
        elsewhere = tempfile.TemporaryDirectory()
        self.addCleanup(elsewhere.cleanup)
        self.a.set_root(Path(elsewhere.name))
        self.assertFalse(self.a.BIN.is_dir(), "setup: the root must hold nothing")

        r = self.a.doctor()
        self.assertFalse(r["healthy"])
        self.assertEqual(len(r["problems"]), 1, r["problems"])
        said = r["problems"][0]
        # The one problem that explains the rest, naming where it looked.
        self.assertIn("no install under root", said)
        self.assertIn("BLACK4_RUNTIME_ROOT", said)
        self.assertIn("BLACK4_WORKFORCE_ROOT", said)
        # and not the absences it used to report from the wrong place.
        self.assertNotIn("is not installed", said)
        self.assertNotIn("pins.json is missing", said)
        self.assertNotIn("connector", said)
