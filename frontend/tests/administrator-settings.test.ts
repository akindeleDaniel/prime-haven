import assert from "node:assert/strict";
import test from "node:test";
import { adminProjection } from "../src/lib/server/admin-projections";
import { deliveryMessage } from "../src/lib/admin-client";

test("authenticated settings projection retains private recipient for administrator editing", () => {
  const projected = adminProjection({
    contactEmail: "hello@primehaven.example",
    administratorNotificationEmail: "notifications@primehaven.ng",
    phone: "+2340000000000",
    whatsappNumber: "+2340000000000",
    address: "Fictional agency",
    updatedAt: "2026-12-14T00:00:00.000Z",
    updatedById: null,
    etag: '"settings-2"',
    featuredPropertyCount: 6,
    socialLinks: [],
  }, "settings");
  assert(projected && "administratorNotificationEmail" in projected);
  assert.equal(projected.administratorNotificationEmail, "notifications@primehaven.ng");
  assert.equal(adminProjection({ ...projected, administratorNotificationEmail: true }, "settings"), null);
});

test("email acceptance language does not promise inbox delivery", () => {
  assert.match(deliveryMessage("SENT"), /accepted by the email provider/i);
  assert.match(deliveryMessage("SENT"), /Inbox delivery is not confirmed/i);
});
