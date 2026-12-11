import { test } from "node:test";
import assert from "node:assert/strict";
import { answerKey, answerMatchesOption, findSavedAnswer } from "../functions/api/lib/answers";

test("answer keys ignore case, punctuation and required markers", () => {
  assert.equal(answerKey("  Are you authorized to work in Nigeria? * "), "are you authorized to work in nigeria");
  assert.equal(answerKey("What is your current notice period?"), "what is your current notice period");
});

test("a saved answer is found by its exact key", () => {
  const saved = [{ answerKey: answerKey("What is your notice period?"), question: "What is your notice period?", answer: "Two weeks" }];
  assert.equal(findSavedAnswer(saved, "what is your notice period?"), "Two weeks");
});

test("a longer saved key is reused on a form with extra words", () => {
  const saved = [{ answerKey: answerKey("notice period"), question: "notice period", answer: "One week" }];
  assert.equal(findSavedAnswer(saved, "What is your current notice period?"), "One week");
});

test("short saved keys do not match unrelated questions", () => {
  const saved = [{ answerKey: answerKey("name"), question: "name", answer: "Franklyn" }];
  assert.equal(findSavedAnswer(saved, "What is your company name?"), null);
});

test("saved answers match the right option", () => {
  assert.equal(answerMatchesOption("Yes", "Yes"), true);
  assert.equal(answerMatchesOption("yes", "Yes, I am authorized"), true);
  assert.equal(answerMatchesOption("No", "Yes"), false);
  assert.equal(answerMatchesOption("Python, Excel", "Excel"), true);
  assert.equal(answerMatchesOption("Python, Excel", "Word"), false);
});
