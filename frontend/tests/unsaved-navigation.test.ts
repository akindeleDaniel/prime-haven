import { test } from "node:test";
import assert from "node:assert/strict";
import { guardUnsavedHistory } from "../src/lib/unsaved-navigation";

test("unsaved draft protects browser Back and Forward traversals", async () => {
  const navigation = Object.assign(new EventTarget(), { traverseTo(key: string) { replayed.push(key); navigation.dispatchEvent(Object.assign(new Event("navigate", { cancelable: true }), { navigationType: "traverse", destination: { key } })); } });
  const replayed: string[] = [];
  let dirty = true;
  let allowLeave = false;
  let prompts = 0;
  const stop = guardUnsavedHistory(navigation, () => dirty, async () => { prompts++; return allowLeave; });
  const traverse = () => {
    const event = new Event("navigate", { cancelable: true }) as Event & { navigationType: string };
    event.navigationType = "traverse";
    Object.assign(event, { destination: { key: `entry-${prompts}` } });
    return navigation.dispatchEvent(event);
  };

  assert.equal(traverse(), false, "Back is canceled when the user stays");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(traverse(), false, "Forward is canceled when the user stays");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompts, 2);
  allowLeave = true;
  assert.equal(traverse(), false, "traversal pauses for the in-app decision");
  await Promise.resolve();
  assert.equal(replayed.length, 1, "confirmed traversal replays the selected history entry");
  dirty = false;
  assert.equal(traverse(), true, "saved drafts do not prompt");
  assert.equal(prompts, 3);
  stop();
  dirty = true;
  assert.equal(traverse(), true, "cleanup removes the listener");
});
