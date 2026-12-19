import test from "node:test";
import assert from "node:assert/strict";
import { websiteProblem } from "../scripts/website-line.mjs";

test("a pull request must say what the website shows", () => {
  assert.match(websiteProblem("## Summary\nFixes a thing"), /no "Website:" line/);
  assert.match(websiteProblem(undefined), /no "Website:" line/);
  assert.match(websiteProblem("<!-- Website: none -->"), /no "Website:" line/);
  assert.equal(websiteProblem("Website: none"), null);
  assert.equal(websiteProblem("text\r\nWebsite: reviews - Review cards open beside the chat.\r\n"), null);
  assert.equal(websiteProblem('Website: new notes "Notes" — Keep notes.\nWebsite: jobs - Copy a job.'), null);
});

test("a line the website can't read fails with the line and how to write it", () => {
  for (const line of ["Website: Reviews are better", "Website: reviews -", "Website: new notes - Keep notes.", "Website:"])
    assert.match(websiteProblem("Website: none\n" + line), /can't read this line[\s\S]*Website: none/, line);
});
