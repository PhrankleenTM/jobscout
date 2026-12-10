import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyApplyLink, isBlockedBoard } from "../functions/api/lib/apply-kind";

test("job boards are blocked by URL", () => {
  for (const url of [
    "https://www.indeed.com/viewjob?jk=1",
    "https://ng.indeed.com/viewjob?jk=1",
    "https://www.jobberman.com/job/123",
    "https://www.linkedin.com/jobs/view/123",
    "https://www.glassdoor.com/job/123",
    "https://t.me/jobsregion/42",
  ]) {
    const kind = classifyApplyLink({ url });
    assert.equal(kind.key, "board", url);
    assert.ok(kind.site, url);
    assert.equal(isBlockedBoard({ url }), true, url);
  }
});

test("a board is recognised from the source even when the link is a redirect", () => {
  const kind = classifyApplyLink({ url: "https://example.com/redirect?id=1", source: "Indeed" });
  assert.equal(kind.key, "board");
  assert.equal(kind.site, "Indeed");
});

test("known applicant tracking systems are marked as fillable", () => {
  const cases: [string, string][] = [
    ["https://boards.greenhouse.io/acme/jobs/123", "Greenhouse"],
    ["https://jobs.lever.co/acme/123/apply", "Lever"],
    ["https://apply.workable.com/acme/j/123/apply/", "Workable"],
    ["https://acme.bamboohr.com/careers/123", "BambooHR"],
    ["https://careers.smartrecruiters.com/acme/123", "SmartRecruiters"],
    ["https://acme.wd1.myworkdayjobs.com/en-US/careers/job/123", "Workday"],
    ["https://docs.google.com/forms/d/e/abc/viewform", "Google Forms"],
    ["https://forms.gle/abc123", "Google Forms"],
  ];
  for (const [url, site] of cases) {
    const kind = classifyApplyLink({ url });
    assert.equal(kind.key, "ats", url);
    assert.equal(kind.site, site, url);
    assert.match(kind.label, new RegExp(site), url);
  }
});

test("Nigerian listing boards are not treated as blocked boards", () => {
  for (const url of [
    "https://www.myjobmag.com/job/frontend-developer-123",
    "https://www.hotnigerianjobs.com/job/123",
    "https://remotive.com/remote-jobs/software-dev/frontend-123",
  ]) {
    assert.equal(classifyApplyLink({ url }).key, "listing", url);
  }
});

test("a saved direct form is fillable, and a missing link is a listing", () => {
  assert.equal(classifyApplyLink({ url: "https://acme.example/careers", applyMethod: "form" }).key, "form");
  assert.equal(classifyApplyLink({ url: "" }).key, "listing");
  assert.equal(classifyApplyLink({ url: "https://acme.example/careers" }).key, "listing");
});
