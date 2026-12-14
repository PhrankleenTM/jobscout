import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeHiddenEmails, emailIntent, findApplyLink, findEmail } from "../worker/contact";

function cfHex(email: string, key = 0x5a): string {
  const bytes = [key, ...[...email].map((ch) => ch.charCodeAt(0) ^ key)];
  return bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
}

test("a Cloudflare hidden email is decoded", () => {
  const hex = cfHex("cv@acme.ng");
  const html = `<span class="__cf_email__" data-cfemail="${hex}">[email protected]</span>`;
  assert.equal(decodeHiddenEmails(html).includes("cv@acme.ng"), true);
});

test("the email near apply wording wins", () => {
  const html = `<p>For enquiries: info@acme.ng</p><p>Send your CV to: careers@acme.ng</p>`;
  assert.equal(findEmail(html, "https://www.myjobmag.com/jobs/1"), "careers@acme.ng");
});

test("a mailto link is read", () => {
  const html = `<a href="mailto:hr%40acme.ng">Apply</a>`;
  assert.equal(findEmail(html, "https://www.hotnigerianjobs.com/1"), "hr@acme.ng");
});

test("the board's own address is ignored", () => {
  const html = `<p>Send your CV to jobs@myjobmag.com</p>`;
  assert.equal(findEmail(html, "https://www.myjobmag.com/jobs/1"), null);
});

test("an application form link is found", () => {
  const html = `<a href="https://careers.acme.ng/apply/123">Apply now</a>`;
  assert.equal(findApplyLink(html, "https://www.myjobmag.com/jobs/1"), "https://careers.acme.ng/apply/123");
});

test("an email instruction is recognised even without an address", () => {
  assert.equal(emailIntent("Interested candidates should send their CV to the email below."), true);
  assert.equal(emailIntent("Submit your application via our career portal."), false);
});

test("an address written with [at] and [dot] is read", () => {
  assert.equal(findEmail("<p>Send CV to hr [at] acme [dot] ng</p>", "https://www.myjobmag.com/jobs/1"), "hr@acme.ng");
});
