import assert from "node:assert/strict";
import test from "node:test";
import { imageDragDelta } from "../src/lib/image-editor-drag";

test("drag movement stays valid when React applies an update after pointer release", () => {
  const pointer: { current: { x: number; y: number } | null } = { current: { x: 10, y: 20 } };
  const delta = imageDragDelta(pointer.current!, { x: 40, y: 50 }, 300, 225);
  const updateX = (value: number) => value + delta.x;
  const updateY = (value: number) => value + delta.y;

  pointer.current = null;
  assert.equal(updateX(5), 65);
  assert.equal(updateY(-5), 55);
});
