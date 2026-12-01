import { test } from "node:test";
import assert from "node:assert/strict";
import { activationPasswordErrors } from "../src/lib/activation";

test("activation requires matching passwords and at least ten Unicode characters", () => {
  assert(activationPasswordErrors("", "").password);
  assert(activationPasswordErrors("abcdefghi", "abcdefghi").password);
  assert(activationPasswordErrors("abcdefghij", "other-password").confirmation);
  assert.deepEqual(activationPasswordErrors("abcdefghij", "abcdefghij"), {});
  assert(activationPasswordErrors("😀".repeat(5), "😀".repeat(5)).password);
  assert.deepEqual(activationPasswordErrors("😀".repeat(10), "😀".repeat(10)), {});
});
test("activation rejects UTF-8 truncation and NUL without trimming passwords", () => {
  assert.deepEqual(activationPasswordErrors("a".repeat(72), "a".repeat(72)), {});
  assert(activationPasswordErrors("a".repeat(73), "a".repeat(73)).password);
  assert.deepEqual(activationPasswordErrors("😀".repeat(18), "😀".repeat(18)), {});
  assert(activationPasswordErrors("😀".repeat(19), "😀".repeat(19)).password);
  assert(activationPasswordErrors("abcdefghij\0", "abcdefghij\0").password);
  assert.deepEqual(activationPasswordErrors(" abcdefghij ", " abcdefghij "), {});
  assert(activationPasswordErrors(" abcdefghij ", "abcdefghij").confirmation);
});
