import { test } from "node:test";
import assert from "node:assert/strict";
import { parseXPost } from "../worker/sources/x";

test("an X post becomes a job with its apply link", () => {
  const job = parseXPost(
    {
      id: "123",
      text: "Customer Service Officer\nLagos\nSend your CV to hr@acme.ng",
      created_at: "2026-12-14T08:00:00Z",
      entities: { urls: [{ expanded_url: "https://acme.ng/apply" }] },
    },
    "jobs",
    ["Customer service"],
  );
  assert.equal(job.source, "X");
  assert.equal(job.sourceUrl, "https://x.com/jobs/status/123");
  assert.equal(job.title, "Customer Service Officer");
  assert.equal(job.applyUrl, "https://acme.ng/apply");
  assert.equal(job.location, "Lagos");
  assert.equal(job.postedAt, "2026-12-14");
});

test("social links are not used as the apply link", () => {
  const job = parseXPost(
    { id: "9", text: "Driver needed\nApply: https://wa.me/2348000000000" },
    "jobs",
  );
  assert.equal(job.applyUrl, undefined);
});
