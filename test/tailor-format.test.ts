import assert from "node:assert/strict";
import { test } from "node:test";
import { tidyProse } from "../functions/api/lib/tailor";

test("a letter that already has paragraphs is left alone", () => {
  const letter = "Dear Hiring Manager,\n\nFirst paragraph.\n\nSecond paragraph.\n\nBest regards,\nJane Doe";
  const result = tidyProse(letter, "Jane Doe");
  assert.equal(result, letter);
});

test("a name on the closing line is moved to its own line", () => {
  const result = tidyProse("Dear Hiring Manager,\n\nShort and direct.\n\nBest regards, Jane Doe", "Jane Doe");
  assert.match(result, /Best regards,\nJane Doe$/);
});

test("a thank-you sentence is not treated as a sign-off", () => {
  const result = tidyProse("Dear Hiring Manager,\n\nShort and direct.\n\nThank you for your time.", "Jane Doe");
  assert.match(result, /Thank you for your time\.$/);
  assert.doesNotMatch(result, /Thank you,/);
});

test("a wall of text is split into greeting, paragraphs and a sign-off", () => {
  const wall =
    "Dear Hiring Manager, I am writing to apply for the role. I have five years of experience building tested interfaces. I enjoy working with small teams. I would love to contribute to this one. Best regards, Jane Doe";
  const result = tidyProse(wall, "Jane Doe");
  const paragraphs = result.split("\n\n");
  assert.equal(paragraphs[0], "Dear Hiring Manager,");
  assert.ok(paragraphs.length >= 4, `expected several paragraphs, got ${paragraphs.length}`);
  assert.match(paragraphs[paragraphs.length - 1], /^Best regards,\nJane Doe$/);
  for (const paragraph of paragraphs.slice(1, -1)) assert.doesNotMatch(paragraph, /\n/);
});

test("a missing greeting and sign-off are added", () => {
  const result = tidyProse("I build careful interfaces and would like this role.", "Jane Doe");
  assert.match(result, /^Dear Hiring Manager,\n\n/);
  assert.match(result, /\n\nBest regards,\nJane Doe$/);
});

test("a sign-off without the name gets one", () => {
  const result = tidyProse("Dear Hiring Manager,\n\nShort and direct.\n\nBest regards,", "Jane Doe");
  assert.match(result, /Best regards,\nJane Doe$/);
  assert.doesNotMatch(result, /Best regards, Jane Doe\n\nJane Doe/);
});

test("empty text stays empty", () => {
  assert.equal(tidyProse("", "Jane Doe"), "");
});
