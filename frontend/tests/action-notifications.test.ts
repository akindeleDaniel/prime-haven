import { test } from "node:test";
import assert from "node:assert/strict";
import { actionNotifications, createNotificationStore, notificationDuration, queueNotificationForRedirect, restoreRedirectNotification } from "../src/lib/action-notifications";

test("action notifications deduplicate, stack at three and dismiss individually", () => {
  const store = createNotificationStore();
  let changes = 0;
  const unsubscribe = store.subscribe(() => { changes++; });
  const first = store.add("success", "Saved", "Property saved.");
  assert.equal(store.add("success", "Saved", " Property saved. "), null);
  assert.equal(store.add("error", "Failed", "Property was not saved."), 2);
  assert.equal(store.add("warning", "Attention", "Email was not confirmed."), 3);
  assert.equal(store.add("success", "Updated", "Status updated."), 4);
  assert.deepEqual(store.getSnapshot().map(item => item.id), [2, 3, 4]);
  store.dismiss(first!);
  assert.equal(store.getSnapshot().length, 3);
  store.dismiss(3);
  assert.deepEqual(store.getSnapshot().map(item => item.id), [2, 4]);
  unsubscribe();
  assert.equal(changes, 5);
});

test("failed operations retain an error notification until dismissed", () => {
  const store = createNotificationStore();
  const id = store.add("error", "Save failed", "Review the form and try again.");
  assert.equal(store.getSnapshot()[0].tone, "error");
  assert.equal(notificationDuration.success, 4000);
  assert.equal(notificationDuration.warning, 6000);
  assert.equal(notificationDuration.error, 7000);
  store.dismiss(id!);
  assert.equal(store.getSnapshot().length, 0);
});

test("the shared notification store retains a notice across page consumers", () => {
  const store = createNotificationStore();
  store.add("success", "Property duplicated", "Opening the private draft.");
  const firstPage = store.getSnapshot();
  const nextPage = store.getSnapshot();
  assert.equal(nextPage, firstPage);
  assert.equal(nextPage[0].message, "Opening the private draft.");
});

test("a full redirect restores one queued success notice", () => {
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
      removeItem: (key: string) => { storage.delete(key); },
    },
  });
  try {
    actionNotifications.clear();
    queueNotificationForRedirect("Password changed. Sign in again.");
    restoreRedirectNotification();
    restoreRedirectNotification();
    assert.equal(actionNotifications.getSnapshot().length, 1);
    assert.equal(actionNotifications.getSnapshot()[0].title, "Password changed");
    assert.equal(storage.size, 0);
  } finally {
    actionNotifications.clear();
    Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
