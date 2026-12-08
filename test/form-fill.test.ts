import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument } from "pdf-lib";
import { fillApplicationForm } from "../worker/form-fill";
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
