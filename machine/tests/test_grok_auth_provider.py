"""Direct subprocess contracts for machine/grok-auth-provider.

Standalone: no agentctl import, no sudo, no OS users — the helper script is
run against throwaway GROK_HOME dirs. Covers the success path (numeric epoch
and ISO-8601 Z expiry), the security refusals (symlinked token file, symlinked
GROK_HOME with and without a trailing slash, FIFO promptness, size bounds)
and the error refusals (short/expired TTL, malformed or non-dict JSON,
missing/blank token, boolean expiry, missing/relative GROK_HOME). Every
refusal must exit 1 with empty stdout and stderr: the helper never logs.
Run from the repo root:
python3 -m unittest discover -s machine/tests -p test_grok_auth_provider.py
"""
import datetime
import json
import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

PROVIDER = Path(__file__).resolve().parents[1] / "grok-auth-provider"
TIMEOUT_SECS = 10


class GrokAuthProviderContract(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="grok-auth-provider-test-")
        self.addCleanup(self._tmp.cleanup)
        self.home = Path(self._tmp.name)
        self.gh = self.home / "grok-home"
        self.gh.mkdir(mode=0o700)

    def write_token(self, data):
        (self.gh / "b4-token.json").write_text(json.dumps(data))

    def run_provider(self, grok_home):
        """grok_home: string to set GROK_HOME, None to leave it unset."""
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin")}
        if grok_home is not None:
            env["GROK_HOME"] = grok_home
        try:
            return subprocess.run(
                [str(PROVIDER)], env=env, capture_output=True, text=True,
                timeout=TIMEOUT_SECS,
            )
        except subprocess.TimeoutExpired:
            self.fail(f"grok-auth-provider hung past {TIMEOUT_SECS}s (GROK_HOME={grok_home!r})")

    def assert_silent_refusal(self, result):
        self.assertEqual(result.returncode, 1, f"expected exit 1: {result.stdout!r} {result.stderr!r}")
        self.assertEqual(result.stdout, "", "refusal must print nothing")
        self.assertEqual(result.stderr, "", "helper must never log")

    def assert_valid_output(self, result, token, min_remaining, max_remaining):
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, "", "helper must never log")
        parsed = json.loads(result.stdout)
        self.assertEqual(set(parsed), {"access_token", "expires_in"})
        self.assertEqual(parsed["access_token"], token)
        self.assertIsInstance(parsed["expires_in"], int)
        self.assertTrue(min_remaining <= parsed["expires_in"] <= max_remaining, parsed)

    def test_valid_numeric_epoch_expiry(self):
        self.write_token({"access_token": "tok-numeric", "expires_at": int(time.time()) + 1800})
        self.assert_valid_output(self.run_provider(str(self.gh)), "tok-numeric", 1795, 1800)

    def test_valid_iso8601_z_expiry(self):
        exp = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=1800)
        self.write_token({"access_token": "tok-iso", "expires_at": exp.strftime("%Y-%m-%dT%H:%M:%SZ")})
        self.assert_valid_output(self.run_provider(str(self.gh)), "tok-iso", 1795, 1800)

    def test_symlinked_token_file_refused(self):
        outside = self.home / "outside-token.json"
        outside.write_text(json.dumps({"access_token": "tok-outside", "expires_at": int(time.time()) + 3600}))
        (self.gh / "b4-token.json").symlink_to(outside)
        self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_symlinked_grok_home_refused_with_and_without_trailing_slash(self):
        real = self.home / "real-home"
        real.mkdir(mode=0o700)
        (real / "b4-token.json").write_text(
            json.dumps({"access_token": "tok-real", "expires_at": int(time.time()) + 3600}))
        link = self.home / "home-link"
        link.symlink_to(real)
        # A trailing slash makes open() resolve the symlink on Linux and macOS
        # alike, so the provider's .rstrip("/") is what lets O_NOFOLLOW see the
        # link itself. Both spellings must be refused.
        for cand in (str(link), f"{link}/"):
            with self.subTest(grok_home=cand):
                self.assert_silent_refusal(self.run_provider(cand))

    def test_fifo_token_file_refused_promptly(self):
        os.mkfifo(self.gh / "b4-token.json")
        started = time.monotonic()
        result = self.run_provider(str(self.gh))
        # O_NONBLOCK + S_ISREG must refuse without waiting for a writer;
        # run_provider's timeout turns a blocking open into a failure.
        self.assertLess(time.monotonic() - started, 5, "FIFO refusal must be prompt")
        self.assert_silent_refusal(result)

    def test_oversized_token_file_refused(self):
        self.write_token({
            "access_token": "tok-big",
            "expires_at": int(time.time()) + 1800,
            "pad": "x" * (64 * 1024),
        })
        self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_empty_token_file_refused(self):
        (self.gh / "b4-token.json").write_text("")
        self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_missing_token_file_refused(self):
        self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_short_and_expired_ttl_refused(self):
        for delta in (59, 0, -30):
            with self.subTest(delta=delta):
                self.write_token({"access_token": "tok-short", "expires_at": int(time.time()) + delta})
                self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_malformed_json_refused(self):
        (self.gh / "b4-token.json").write_text("{not-json")
        self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_non_dict_json_refused(self):
        for raw in ("[]", '"just-a-token"', "42", "null"):
            with self.subTest(raw=raw):
                (self.gh / "b4-token.json").write_text(raw)
                self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_missing_or_blank_access_token_refused(self):
        exp = int(time.time()) + 1800
        for data in ({"expires_at": exp},
                     {"access_token": "", "expires_at": exp},
                     {"access_token": "   ", "expires_at": exp}):
            with self.subTest(data=data):
                self.write_token(data)
                self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_boolean_expires_at_refused(self):
        self.write_token({"access_token": "tok-bool", "expires_at": True})
        self.assert_silent_refusal(self.run_provider(str(self.gh)))

    def test_missing_empty_or_relative_grok_home_refused(self):
        self.write_token({"access_token": "tok-live", "expires_at": int(time.time()) + 1800})
        for cand in (None, "", "relative/grok-home", self.gh.name):
            with self.subTest(grok_home=cand):
                self.assert_silent_refusal(self.run_provider(cand))


if __name__ == "__main__":
    unittest.main()
