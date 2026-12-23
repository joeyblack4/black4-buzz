import test from "node:test";
import assert from "node:assert/strict";
import { websiteProblem } from "../scripts/website-line.mjs";

test("a pull request must say what the website shows", () => {
  assert.match(websiteProblem("## Summary\nFixes a thing"), /no "Website:" line/);
  assert.match(websiteProblem(undefined), /no "Website:" line/);
  assert.match(websiteProblem("<!-- Website: none -->"), /no "Website:" line/);
  assert.equal(websiteProblem("Website: none"), null);
  assert.equal(websiteProblem("text\r\nWebsite: reviews - Review cards open beside the chat.\r\n"), null);
  assert.equal(websiteProblem('Website: new roadmap "Roadmap" — See what shipped.\nWebsite: jobs - Copy a job.'), null);
});

test("a line the website can't read fails with the line and how to write it", () => {
  for (const line of ["Website: Reviews are better", "Website: reviews -", "Website: new notes - Keep notes.", "Website:"])
    assert.match(websiteProblem(line), /can't read this line[\s\S]*Website: none/, line);
});

test("an unknown feature, a mixed none and a bare address are caught here, not on the site", () => {
  assert.match(websiteProblem("Website: review - Opens beside the chat."), /no "review" card[\s\S]*reviews/);
  assert.match(websiteProblem('Website: new notes "Notes" - Keep notes.'), /no "notes" card[\s\S]*Add a new one to FEATURES/);
  assert.match(websiteProblem("Website: none\nWebsite: jobs - Copy a job."), /can't sit beside/);
  assert.match(websiteProblem("Website: https://example.com"), /no "Website:" line/);
  assert.equal(websiteProblem("Website: https://example.com\nWebsite: none"), null);
});
