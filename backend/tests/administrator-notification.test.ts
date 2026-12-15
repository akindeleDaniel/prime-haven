import assert from "node:assert/strict";
import test from "node:test";
import { administratorNotificationEmailSchema, administratorRecipient } from "../src/admin/notification-email.js";
import { settingsPatch } from "../src/admin/validation.js";

test("private notification configuration accepts operational addresses and empty settings", () => {
  assert.equal(settingsPatch.parse({ administratorNotificationEmail: " Notifications@PrimeHaven.NG " }).administratorNotificationEmail, "notifications@primehaven.ng");
  assert.equal(settingsPatch.parse({ administratorNotificationEmail: "" }).administratorNotificationEmail, null);
  assert.equal(settingsPatch.parse({ administratorNotificationEmail: null }).administratorNotificationEmail, null);
  for (const value of ["hello@primehaven.example", "operator@example.com", "operator@example.test", "operator@local.invalid", "invalid", 42])
    assert.equal(administratorNotificationEmailSchema.safeParse(value).success, false);
});

test("recipient verification never falls back to public fictional contact", () => {
  assert.equal(administratorRecipient(null), null);
  assert.equal(administratorRecipient("hello@primehaven.example"), null);
  assert.equal(administratorRecipient("notifications@primehaven.ng"), "notifications@primehaven.ng");
});
