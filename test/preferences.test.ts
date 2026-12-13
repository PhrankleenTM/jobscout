import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePreferences, mergePreferences, safeParsePreferences } from "../shared/preferences";
import { EMPTY_PREFERENCES } from "../shared/defaults";

test("empty stored preferences become safe defaults", () => {
  const prefs = parsePreferences({});
  assert.deepEqual(prefs.roles, []);
  assert.equal(prefs.maxAgeDays, 14);
  assert.equal(prefs.relocate, false);
  assert.equal(prefs.sources.length, 0);
});

test("valid stored preferences are preserved", () => {
  const prefs = parsePreferences({
    roles: ["Frontend developer"],
    levels: ["Entry level"],
    locations: ["Lagos"],
    minSalary: "150,000",
    maxAgeDays: 7,
    relocate: true,
  });
  assert.deepEqual(prefs.roles, ["Frontend developer"]);
  assert.equal(prefs.maxAgeDays, 7);
  assert.equal(prefs.relocate, true);
});

test("a value above the hard age limit is rejected", () => {
  const result = safeParsePreferences({ maxAgeDays: 60 });
  assert.equal(result.ok, false);
});

test("wrong types are rejected instead of written", () => {
  const result = safeParsePreferences({ roles: "Frontend developer" });
  assert.equal(result.ok, false);
});

test("unknown fields are ignored but known fields keep their defaults", () => {
  const prefs = parsePreferences({ somethingNew: true });
  assert.equal(prefs.email, EMPTY_PREFERENCES.email);
});

test("legacy stored preferences keep arrays so the worker does not crash", () => {
  const prefs = mergePreferences({ roles: ["Frontend developer"], maxAgeDays: "old" });
  assert.ok(Array.isArray(prefs.workModes));
  assert.ok(Array.isArray(prefs.locations));
  assert.ok(Array.isArray(prefs.levels));
  assert.equal(prefs.maxAgeDays, EMPTY_PREFERENCES.maxAgeDays);
});
