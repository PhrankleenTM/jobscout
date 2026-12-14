import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJson } from "../functions/api/lib/gemini";

test("plain JSON is parsed", () => {
  assert.deepEqual(parseJson<{ a: number }>('{"a":1}'), { a: 1 });
});

test("a fenced code block is parsed", () => {
  assert.deepEqual(parseJson<{ a: number }>('```json\n{"a":1}\n```'), { a: 1 });
});

test("a trailing comma before a closing bracket is repaired", () => {
  assert.deepEqual(parseJson<{ a: number[] }>('{"a":[1,2,],}'), { a: [1, 2] });
});

test("a truncated answer fails with a readable message", () => {
  assert.throws(() => parseJson('{"a":[1,2'), /could not be read/);
});
