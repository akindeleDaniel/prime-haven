import { test } from "node:test";
import assert from "node:assert/strict";
import { lifecycleActions, type PrivateProperty, type PropertyStatus } from "../src/lib/agent-properties";

function listing(status: PropertyStatus, purpose: "FOR_SALE" | "FOR_RENT" = "FOR_SALE"): PrivateProperty {
  return { id: "property-1", reference: "PH-000001", etag: '"revision-1"', status,
    canPermanentlyDelete: status === "DRAFT",
    content: { title: "Example", description: null, purpose, propertyType: "HOUSE", priceNaira: null,
      negotiable: false, state: null, city: null, neighbourhood: null, exactAddress: null,
      showExactAddress: false, rentPeriod: null, bedrooms: null, bathrooms: null, toilets: null,
      furnishing: null, parkingSpaces: null, floorAreaSqm: null, plotSizeSqm: null, titleDocumentType: null },
    amenityIds: [], amenities: [], rejectionReason: null, updatedAt: "2026-12-03T00:00:00.000Z",
    missingRequirements: [], gallery: [] };
}

test("agent actions follow the approved status transitions", () => {
  assert.deepEqual(lifecycleActions(listing("DRAFT")).map(action => action.status), ["ARCHIVED"]);
  assert.deepEqual(lifecycleActions(listing("PENDING_REVIEW")).map(action => action.status), ["DRAFT"]);
  assert.deepEqual(lifecycleActions(listing("PUBLISHED")).map(action => action.status), ["UNDER_OFFER", "CLOSED"]);
  assert.deepEqual(lifecycleActions(listing("UNDER_OFFER")).map(action => action.status), ["PUBLISHED", "CLOSED"]);
  assert.deepEqual(lifecycleActions(listing("CLOSED")).map(action => action.status), ["ARCHIVED"]);
  assert.deepEqual(lifecycleActions(listing("ARCHIVED")).map(action => action.status), ["DRAFT"]);
});

test("closing language reflects sale or rental purpose", () => {
  assert.equal(lifecycleActions(listing("PUBLISHED", "FOR_SALE"))[1].label, "Close as Sold");
  assert.equal(lifecycleActions(listing("UNDER_OFFER", "FOR_RENT"))[1].label, "Close as Let");
});
