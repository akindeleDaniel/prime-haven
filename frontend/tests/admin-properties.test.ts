import { test } from "node:test";
import assert from "node:assert/strict";
import { adminPropertyQuery } from "../src/lib/admin-properties";

test("admin inventory keeps supported filters and bounded pagination", () => {
  const ownerId = "12345678-1234-1234-1234-123456789abc";
  const query = new URLSearchParams(adminPropertyQuery({ page: "2", status: "ARCHIVED", ownerId, verified: "false", featured: "true", sort: "submitted_asc" }));
  assert.equal(query.get("page"), "2");
  assert.equal(query.get("pageSize"), "20");
  assert.equal(query.get("status"), "ARCHIVED");
  assert.equal(query.get("ownerId"), ownerId);
  assert.equal(query.get("verified"), "false");
  assert.equal(query.get("featured"), "true");
  assert.equal(query.get("sort"), "submitted_asc");
  assert.equal(new URLSearchParams(adminPropertyQuery({ page: "1000001", ownerId: "bad" })).get("page"), "1");
});

test("review queue cannot be changed away from pending oldest-first ordering", () => {
  const query = new URLSearchParams(adminPropertyQuery({ page: "3", status: "PUBLISHED", sort: "updated_desc", ownerId: "bad" }, true));
  assert.equal(query.get("page"), "3");
  assert.equal(query.get("status"), "PENDING_REVIEW");
  assert.equal(query.get("sort"), "submitted_asc");
  assert.equal(query.get("ownerId"), null);
});
