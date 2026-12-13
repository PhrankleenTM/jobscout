import { test } from "node:test";
import assert from "node:assert/strict";
import { checkJob } from "../src/rules";
import { EMPTY_PREFERENCES } from "../shared/defaults";
import type { Job } from "../src/types";

const DEFAULTS = {
  ...EMPTY_PREFERENCES,
  roles: ["Frontend developer"],
  locations: ["Lagos"],
  blockedCompanies: ["Rotic Aluminium Extrusion"],
};

const now = new Date("2026-12-07T20:00:00Z");
const job: Job = {
  id: "1", title: "Frontend Developer", company: "Acme", location: "Ikeja, Lagos", workMode: "On-site",
  postedAt: "2026-12-01", deadline: null, description: "React and CSS", monthlySalary: null,
};
const status = (patch: Partial<Job>, prefs = DEFAULTS) => checkJob({ ...job, ...patch }, prefs, now).status;

test("fresh matching job passes", () => assert.equal(status({}), "pass"));
test("14 days old passes, 15 is rejected", () => {
  assert.equal(status({ postedAt: "2026-11-23" }), "pass");
  assert.equal(status({ postedAt: "2026-11-22" }), "reject");
});
test("a setting above 14 days cannot loosen the limit", () =>
  assert.equal(status({ postedAt: "2026-11-01" }, { ...DEFAULTS, maxAgeDays: 60 }), "reject"));
test("missing or unreadable date goes to review", () => {
  assert.equal(status({ postedAt: null }), "review");
  assert.equal(status({ postedAt: "last week" }), "review");
});
test("deadline today is open, yesterday is closed", () => {
  assert.equal(status({ deadline: "2026-12-07" }), "pass");
  assert.equal(status({ deadline: "2026-12-06" }), "reject");
});
test("fee requests and blocked companies are rejected", () => {
  assert.equal(status({ description: "Pay a Registration Fee of N5,000" }), "reject");
  assert.equal(status({ company: "Rotic Aluminium Extrusion Ltd" }), "reject");
});
test("a negated fee mention goes to review, not reject", () => {
  assert.equal(status({ description: "There is no registration fee" }), "review");
  assert.equal(status({ description: "Apply without any application fee" }), "review");
  assert.equal(status({ description: "No fee. A registration fee is required later" }), "reject");
});
test("unknown work mode or location goes to review", () => {
  assert.equal(status({ workMode: "Unknown" }), "review");
  assert.equal(status({ location: "" }), "review");
  assert.equal(status({ location: "", workMode: "Remote" }), "pass");
});
test("role aliases match, other roles do not", () => {
  assert.equal(status({ title: "React Developer" }), "pass");
  assert.equal(status({ title: "Sales Executive" }), "reject");
});
test("a role only in the description is not enough", () => {
  assert.equal(status({ title: "Graduate Recruitment (3 Positions)", description: "Roles: Frontend Developer, Driver" }), "reject");
});
test("senior titles are rejected when you asked for entry level", () => {
  assert.equal(status({ title: "Customer Services Manager" }), "reject");
  assert.equal(status({ title: "Frontend Developer" }), "pass");
});
test("location applies to on-site jobs only", () => {
  assert.equal(status({ location: "Abuja" }), "reject");
  assert.equal(status({ location: "Abuja", workMode: "Unknown" }), "reject");
  assert.equal(status({ location: "Anywhere", workMode: "Remote" }), "pass");
});
test("minimum salary", () => {
  const p = { ...DEFAULTS, minSalary: "150,000" };
  assert.equal(status({ monthlySalary: 100000 }, p), "reject");
  assert.equal(status({}, p), "pass");
  assert.equal(status({}, { ...p, keepUnlistedSalary: false }), "reject");
});
