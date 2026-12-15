import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { amenityIconKeys, initialAmenityIcons } from "../src/admin/amenity-icons.js";
import { initialAmenities } from "../src/admin/amenity-initialization.js";
import { amenityCreate, amenityPatch } from "../src/admin/validation.js";

test("amenity icons are optional, replaceable and removable", () => {
  assert.deepEqual(amenityCreate.parse({ name: "Garden" }), { name: "Garden" });
  assert.equal(amenityCreate.parse({ name: "Garden", iconKey: "water" }).iconKey, "water");
  assert.deepEqual(amenityPatch.parse({ iconKey: "gym" }), { iconKey: "gym" });
  assert.deepEqual(amenityPatch.parse({ iconKey: null }), { iconKey: null });
  assert.equal(amenityPatch.safeParse({}).success, false);
});

test("unknown or executable icon identifiers are rejected", () => {
  for (const iconKey of ["unknown", "<svg onload=alert(1)>", "javascript:alert(1)", 1]) {
    assert.equal(amenityCreate.safeParse({ name: "Garden", iconKey }).success, false);
    assert.equal(amenityPatch.safeParse({ iconKey }).success, false);
  }
});

test("standard catalogue has supported defaults and migration preserves other records", async () => {
  assert(initialAmenities.every(name => amenityIconKeys.includes(initialAmenityIcons[name])));
  const sql = await readFile(new URL("../prisma/migrations/20261215010000_amenity_icon_key/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN "iconKey" TEXT/);
  assert.match(sql, /WHERE "iconKey" IS NULL/);
  assert.match(sql, /lower\(btrim\(name\)\) IN/);
  assert.doesNotMatch(sql, /DELETE FROM "Amenity"|DROP TABLE/i);
});
