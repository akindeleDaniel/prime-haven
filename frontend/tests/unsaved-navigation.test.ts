import { test } from "node:test";
import assert from "node:assert/strict";
import { guardUnsavedHistory } from "../src/lib/unsaved-navigation";

test("unsaved draft protects browser Back and Forward traversals", () => {
  const navigation = new EventTarget();
  let dirty = true;
  let allowLeave = false;
  let prompts = 0;
  const stop = guardUnsavedHistory(navigation, () => dirty, () => { prompts++; return allowLeave; });
  const traverse = () => {
    const event = new Event("navigate", { cancelable: true }) as Event & { navigationType: string };
    event.navigationType = "traverse";
    return navigation.dispatchEvent(event);
  };

  assert.equal(traverse(), false, "Back is canceled when the user stays");
  assert.equal(traverse(), false, "Forward is canceled when the user stays");
  assert.equal(prompts, 2);
  allowLeave = true;
  assert.equal(traverse(), true, "confirmed traversal proceeds");
  dirty = false;
  assert.equal(traverse(), true, "saved drafts do not prompt");
  assert.equal(prompts, 3);
  stop();
  dirty = true;
  assert.equal(traverse(), true, "cleanup removes the listener");
});
