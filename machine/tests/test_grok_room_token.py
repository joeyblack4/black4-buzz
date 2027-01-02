"""The Grok room helper prints one access token and the seconds really left.

It reads only $GROK_HOME/access.json, follows no symlink, writes nothing,
and exits 1 with empty stdout when fewer than 60 seconds remain.
"""
import json
import os
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

HELPER = Path(__file__).resolve().parent.parent / "grok-room-token"
TOKEN = "room-access-token"
SECRET = "symlink-target-secret"


def run_helper(home):
    return subprocess.run(
        [sys.executable, str(HELPER)],
        env={"GROK_HOME": str(home), "PATH": "/usr/bin:/bin"},
        capture_output=True,
        text=True,
        cwd=str(home if Path(home).is_dir() and not Path(home).is_symlink() else Path(home).parent),
    )


class GrokRoomToken(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        self.room = self.home / "room"
        self.room.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def write_access(self, seconds, token=TOKEN):
        stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + seconds))
        (self.room / "access.json").write_text(json.dumps({"access_token": token, "expires_at": stamp}) + "\n")
        os.chmod(self.room / "access.json", 0o600)

    def test_prints_seconds_really_left(self):
        self.write_access(3600)
        done = run_helper(self.room)
        self.assertEqual(done.returncode, 0, done.stderr)
        body = json.loads(done.stdout)
        self.assertEqual(body["access_token"], TOKEN)
        self.assertGreater(body["expires_in"], 3500)
        self.assertLess(body["expires_in"], 3601)
        self.assertEqual(list(self.room.iterdir()), [self.room / "access.json"])

    def test_short_token_prints_nothing_and_writes_nothing(self):
        self.write_access(30)
        before = sorted(self.room.iterdir())
        done = run_helper(self.room)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stdout, "")
        self.assertEqual(done.stderr, "")
        self.assertNotIn(TOKEN, done.stdout)
        self.assertEqual(sorted(self.room.iterdir()), before)

    def test_symlink_home_and_file_are_not_followed(self):
        target = self.home / "target"
        target.mkdir()
        (target / "access.json").write_text(json.dumps({"access_token": SECRET, "expires_at": "2099-01-01T00:00:00Z"}))
        linked_home = self.home / "linked-home"
        linked_home.symlink_to(target)
        done = run_helper(linked_home)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stdout, "")
        self.assertNotIn(SECRET, done.stdout + done.stderr)

        self.write_access(3600, token="visible-room-token")
        victim = self.home / "victim.json"
        victim.write_text(SECRET)
        access = self.room / "access.json"
        access.unlink()
        access.symlink_to(victim)
        done = run_helper(self.room)
        self.assertEqual(done.returncode, 1)
        self.assertEqual(done.stdout, "")
        self.assertNotIn(SECRET, done.stdout + done.stderr)
        self.assertEqual(victim.read_text(), SECRET)
        self.assertTrue(stat.S_ISLNK(access.lstat().st_mode))


if __name__ == "__main__":
    unittest.main()
