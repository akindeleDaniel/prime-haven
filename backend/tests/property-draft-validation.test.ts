import assert from "node:assert/strict";
import test from "node:test";
import { contentSchema, missingRequirements, submissionSchema, writeSchema } from "../src/properties/validation.js";

test("short titles and descriptions are valid in private draft writes", () => {
  const content = { title: "Home", description: "A short description" };
  assert.equal(writeSchema.safeParse({ content }).success, true);
  assert.equal(contentSchema.safeParse({ ...content, title: "x".repeat(121) }).success, false);
  assert.equal(contentSchema.safeParse({ ...content, description: "x".repeat(5001) }).success, false);
  assert.equal(contentSchema.safeParse({ ...content, priceNaira: "0" }).success, false);
  assert.equal(contentSchema.safeParse({ ...content, negotiable: "true" }).success, false);
});

test("submission still requires title and description minimums", () => {
  const content = contentSchema.parse({ title: "Home", description: "A short description" });
  const requirements = missingRequirements(content);
  assert.ok(requirements.some(item => item.path === "content.title" && item.code === "MIN_LENGTH"));
  assert.ok(requirements.some(item => item.path === "content.description" && item.code === "MIN_LENGTH"));
  const result = submissionSchema.safeParse({ content, amenityIds: [], gallery: [] });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some(issue => issue.path.join(".") === "content.title"));
    assert.ok(result.error.issues.some(issue => issue.path.join(".") === "content.description"));
  }
});
