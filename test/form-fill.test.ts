import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument } from "pdf-lib";
import { fillApplicationForm } from "../worker/form-fill";
import { answerKey } from "../functions/api/lib/answers";
import type { Preferences } from "../src/types";

const prefs = {
  fullName: "Eziofor Franklyn Okechukwu",
  email: "franklyneziofor2020@gmail.com",
  phone: "08145394629",
  linkedin: "https://linkedin.com/in/example",
  github: "https://github.com/example",
  portfolio: "https://example.com",
  qualification: "BSc Physics",
  certifications: "TRCN",
  yearsExperience: "3",
  availability: "Immediately",
  expectedSalary: "180,000",
  relocate: false,
  jobTypes: ["Full-time", "Contract"],
  workModes: ["On-site", "Hybrid", "Remote"],
  locations: ["Lagos", "Anambra"],
  roles: ["Frontend developer"],
} as Preferences;

const fixture = (name: string) => pathToFileURL(path.join(import.meta.dirname, "fixtures", name)).href;

async function tinyPdf(): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText("Test CV", { x: 40, y: 800 });
  const file = path.join(os.tmpdir(), `jobscout-test-${Date.now()}.pdf`);
  fs.writeFileSync(file, await doc.save());
  return file;
}

test("fills a simple form and does not submit by default", async () => {
  const cvPath = await tinyPdf();
  try {
    const result = await fillApplicationForm({
      url: fixture("apply-form.html"),
      prefs,
      draft: { coverLetter: "I would like this role because I build careful, tested interfaces." },
      cvPath,
    });
    assert.equal(result.status, "filled");
    assert.equal(result.submitted, false);
    const fields = result.filled.map((f) => f.field).join(" ");
    assert.match(fields, /full name/i);
    assert.match(fields, /email/i);
    assert.match(fields, /phone/i);
    assert.match(fields, /cover letter/i);
    assert.match(fields, /cv/i);
    assert.doesNotMatch(result.pageText ?? "", /Thanks/);
  } finally {
    fs.rmSync(cvPath, { force: true });
  }
});

test("a navbar login link does not hide the Apply button", async () => {
  const cvPath = await tinyPdf();
  try {
    const result = await fillApplicationForm({
      url: fixture("navbar-login.html"),
      prefs,
      draft: { coverLetter: "I would like this role because I build careful, tested interfaces." },
      cvPath,
    });
    assert.equal(result.status, "filled");
    assert.ok(result.filled.length > 0, result.reason);
  } finally {
    fs.rmSync(cvPath, { force: true });
  }
});

test("submits only when explicitly allowed", async () => {
  const cvPath = await tinyPdf();
  try {
    const result = await fillApplicationForm({
      url: fixture("apply-form.html"),
      prefs,
      draft: { coverLetter: "Short letter." },
      cvPath,
      allowSubmit: true,
    });
    assert.equal(result.submitted, true);
    assert.match(result.pageText ?? "", /Thanks Eziofor Franklyn Okechukwu/);
  } finally {
    fs.rmSync(cvPath, { force: true });
  }
});

test("follows an Apply button to the form", async () => {
  const result = await fillApplicationForm({ url: fixture("apply-button.html"), prefs, draft: { coverLetter: "Short letter." } });
  assert.equal(result.status, "filled");
  const fields = result.filled.map((f) => f.field).join(" ");
  assert.match(fields, /full name/i);
  assert.match(fields, /email/i);
});

test("stops on a login wall or CAPTCHA", async () => {
  const result = await fillApplicationForm({ url: fixture("login-captcha-form.html"), prefs, draft: { coverLetter: "Hi" } });
  assert.equal(result.status, "blocked");
  assert.match(result.reason ?? "", /CAPTCHA|login/i);
});

test("blocks a job board link before opening it", async () => {
  const result = await fillApplicationForm({
    url: "https://www.indeed.com/viewjob?jk=1",
    prefs,
    draft: { coverLetter: "Hi" },
  });
  assert.equal(result.status, "blocked");
  assert.match(result.reason ?? "", /Indeed/i);
});

test("stops when the Apply button leads to a job board", async () => {
  const result = await fillApplicationForm({
    url: fixture("apply-to-board.html"),
    prefs,
    draft: { coverLetter: "Hi" },
  });
  assert.equal(result.status, "blocked");
  assert.match(result.reason ?? "", /Indeed/i);
});

test("clears a cookie wall and treats a PDF upload as the CV", async () => {
  const cvPath = await tinyPdf();
  try {
    const result = await fillApplicationForm({
      url: fixture("workable-form.html"),
      prefs,
      draft: { coverLetter: "Short letter." },
      cvPath,
    });
    assert.equal(result.status, "filled");
    assert.equal(result.submitted, false);
    const filled = result.filled.map((f) => `${f.field}: ${f.value}`).join(" | ");
    assert.match(filled, /first name/i);
    assert.match(filled, /email/i);
    assert.match(filled, /CV attached/i);
    const skipped = result.skipped.map((s) => s.field).join(" | ");
    assert.match(skipped, /profile photo/i);
    assert.doesNotMatch(skipped, /upload your cv/i);
  } finally {
    fs.rmSync(cvPath, { force: true });
  }
});

test("uses a saved answer on a later form", async () => {
  const result = await fillApplicationForm({
    url: fixture("saved-answer-form.html"),
    prefs,
    draft: { coverLetter: "Hi" },
    savedAnswers: [
      { answerKey: answerKey("What is your current notice period?"), question: "What is your current notice period?", answer: "One week" },
      { answerKey: answerKey("Are you authorized to work in Nigeria?"), question: "Are you authorized to work in Nigeria?", answer: "Yes" },
    ],
  });
  assert.equal(result.status, "filled");
  const filled = result.filled.map((f) => `${f.field}: ${f.value}`).join(" | ");
  assert.match(filled, /notice period\??: One week/i);
  assert.match(filled, /authorized to work in nigeria\??: yes/i);
  assert.ok(!result.skipped.some((s) => s.reason === "Needs your answer"));
});

test("answers choice questions only from known preferences, then submits", async () => {
  const result = await fillApplicationForm({
    url: fixture("google-form.html"),
    prefs,
    draft: { coverLetter: "I would like this role." },
    allowSubmit: true,
  });
  assert.equal(result.status, "filled");
  assert.equal(result.submitted, true);
  assert.match(result.reason ?? "", /confirmed/i);

  const fields = result.filled.map((f) => `${f.field}: ${f.value}`).join(" | ");
  assert.match(fields, /relocate.*no/i);
  assert.match(fields, /experience.*3 or more/i);
  assert.match(fields, /employment.*full time/i);
  assert.doesNotMatch(fields, /authorized to work/i);
  assert.ok(result.skipped.some((s) => /authorized to work/i.test(s.field)));
});
