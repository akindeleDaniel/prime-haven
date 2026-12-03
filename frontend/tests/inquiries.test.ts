import { test } from "node:test";
import assert from "node:assert/strict";
import { inquiryActions, inquiryQuery } from "../src/lib/inquiries";
import { formatArea } from "../src/lib/public-detail";

test("staff inquiry filters retain only approved parameters", () => {
  const propertyId = "11111111-1111-4111-8111-111111111111";
  const agentId = "22222222-2222-4222-8222-222222222222";
  const input = { page: "2", status: "NEW", propertyId, agentId, inquiryType: "VIEWING_REQUEST", ownerId: "ignored" };
  assert.equal(new URLSearchParams(inquiryQuery(input, false)).get("agentId"), null);
  const admin = new URLSearchParams(inquiryQuery(input, true));
  assert.equal(admin.get("propertyId"), propertyId);
  assert.equal(admin.get("agentId"), agentId);
  assert.equal(admin.get("inquiryType"), "VIEWING_REQUEST");
  assert.equal(admin.get("ownerId"), null);
});

test("viewing scheduling requires an agreement flag and closed inquiries reopen to Contacted", () => {
  assert.deepEqual(inquiryActions("NEW").map(action => action.status), ["CONTACTED", "VIEWING_SCHEDULED", "CLOSED"]);
  assert.equal(inquiryActions("CONTACTED").find(action => action.status === "VIEWING_SCHEDULED")?.viewingAgreed, true);
  assert.deepEqual(inquiryActions("CLOSED").map(action => action.status), ["CONTACTED"]);
});

test("floor area groups thousands without losing decimal precision", () => {
  assert.equal(formatArea("10000"), "10,000 m²");
  assert.equal(formatArea("12345.50"), "12,345.50 m²");
});
