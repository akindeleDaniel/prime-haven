import assert from "node:assert/strict";
import test from "node:test";
import { auditQuery } from "../src/lib/audit";

test("audit filters use approved contract fields and inclusive Lagos calendar dates", () => {
  const query = new URLSearchParams(auditQuery({ action: "SETTINGS_UPDATED", subjectType: "SETTINGS", subjectReference: "site-settings",
    fromDate: "2026-12-01", toDate: "2026-12-03", sort: "created_asc", page: "2", extra: "ignored" }));
  assert.equal(query.get("from"), "2026-12-01T00:00:00+01:00");
  assert.equal(query.get("to"), "2026-12-04T00:00:00+01:00");
  assert.equal(query.get("page"), "2");
  assert.equal(query.get("action"), "SETTINGS_UPDATED");
  assert.equal(query.get("extra"), null);
  assert.equal(new URLSearchParams(auditQuery({ action: "not_an_action", fromDate: "2026-02-30" })).has("from"), false);
});
