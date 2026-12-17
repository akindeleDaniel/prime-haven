import { test } from "node:test";
import assert from "node:assert/strict";
import { runConfirmedPropertyDeletion } from "../src/lib/confirmed-property-deletion";

test("cancelling confirmation does not delete or refresh inventory", async () => {
  const pending = { current: false };
  let requests = 0;
  let refreshes = 0;
  await runConfirmedPropertyDeletion({
    pending,
    confirm: async () => false,
    setPending: () => assert.fail("Cancellation must not enter the pending state."),
    remove: async () => { requests++; },
    onDeleted: () => { refreshes++; },
    onError: () => assert.fail("Cancellation must not report an error."),
  });
  assert.equal(requests, 0);
  assert.equal(refreshes, 0);
});

test("confirmed deletion runs once, blocks duplicates, and refreshes only after completion", async () => {
  const pending = { current: false };
  let finish!: () => void;
  let requests = 0;
  let refreshes = 0;
  const options = {
    pending,
    confirm: async () => true,
    setPending: () => {},
    remove: async () => { requests++; await new Promise<void>(resolve => { finish = resolve; }); },
    onDeleted: () => { refreshes++; },
    onError: () => assert.fail("A successful deletion must not report an error."),
  };
  const first = runConfirmedPropertyDeletion(options);
  await new Promise(resolve => setImmediate(resolve));
  await runConfirmedPropertyDeletion(options);
  assert.equal(requests, 1);
  assert.equal(refreshes, 0);
  assert.equal(pending.current, true);
  finish();
  await first;
  assert.equal(refreshes, 1);
  assert.equal(pending.current, false);
});

test("failed deletion retains the inventory and releases the pending guard", async () => {
  const pending = { current: false };
  const failure = new Error("stale resource version");
  let refreshes = 0;
  let reported: unknown;
  await runConfirmedPropertyDeletion({
    pending,
    confirm: async () => true,
    setPending: () => {},
    remove: async () => { throw failure; },
    onDeleted: () => { refreshes++; },
    onError: error => { reported = error; },
  });
  assert.equal(refreshes, 0);
  assert.equal(reported, failure);
  assert.equal(pending.current, false);
});
