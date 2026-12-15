import assert from "node:assert/strict";
import test from "node:test";
import { shouldCloseDrawerSwipe } from "../src/lib/mobile-drawer-swipe";

test("a deliberate left swipe closes the mobile drawer", () => {
  assert.equal(shouldCloseDrawerSwipe(-80, 8, 320), true);
  assert.equal(shouldCloseDrawerSwipe(-72, 0, 300), true);
});

test("short, vertical, and rightward gestures keep the drawer open", () => {
  assert.equal(shouldCloseDrawerSwipe(-60, 0, 320), false);
  assert.equal(shouldCloseDrawerSwipe(-100, 90, 320), false);
  assert.equal(shouldCloseDrawerSwipe(100, 0, 320), false);
});

test("the threshold scales with wider drawers", () => {
  assert.equal(shouldCloseDrawerSwipe(-75, 0, 360), false);
  assert.equal(shouldCloseDrawerSwipe(-80, 0, 360), true);
});
