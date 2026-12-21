import assert from "node:assert/strict";
import { test } from "node:test";
import { atsScore, flattenText } from "../functions/api/lib/ats";

test("all important words in the draft score 100", () => {
  const r = atsScore(
    "React developer with TypeScript and PostgreSQL.",
    "React developer using TypeScript and PostgreSQL.",
  );
  assert.equal(r.score, 100);
  assert.deepEqual(r.missing, []);
});

test("missing words lower the score and are listed", () => {
  const r = atsScore(
    "React developer with TypeScript and PostgreSQL.",
    "React developer using TypeScript.",
  );
  assert.ok(r.score > 0 && r.score < 100);
  assert.ok(r.missing.includes("postgresql"));
});

test("common words do not count as keywords", () => {
  const r = atsScore("The applicant will work with the team on the job.", "Anything.");
  assert.equal(r.missing.includes("team"), false);
  assert.equal(r.missing.includes("job"), false);
  assert.equal(r.missing.includes("applicant"), false);
});

test("a repeated keyword weighs more", () => {
  const heavy = atsScore("sales sales sales marketing", "marketing");
  const light = atsScore("sales marketing marketing marketing", "marketing");
  assert.ok(heavy.score < light.score);
});

test("plurals match their singular", () => {
  const r = atsScore("Projects and teams.", "Delivered a project with a team.");
  assert.deepEqual(r.missing, []);
});

test("an empty advert is not punished", () => {
  assert.equal(atsScore("", "anything").score, 100);
});

test("flattenText reads values, not JSON keys", () => {
  const text = flattenText({ education: "BSc Physics", skills: ["SQL", "Excel"] });
  assert.match(text, /BSc Physics/);
  assert.match(text, /SQL Excel/);
  assert.equal(text.includes("education"), false);
});
