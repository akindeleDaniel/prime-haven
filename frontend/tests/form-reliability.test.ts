import assert from "node:assert/strict";
import test from "node:test";
import { draftFingerprint, emptyDraft, hasMeaningfulDraftContent, validateDraft } from "../src/lib/agent-properties";
import { draftActionReady, submissionErrors, type GalleryItem } from "../src/lib/property-gallery";
import { inquiryConfirmation, validateInquiry, type InquiryValues } from "../src/lib/public-inquiry-validation";

const now = new Date("2026-12-14T12:00:00.000Z");
const complete: InquiryValues = {
  name: "Visitor",
  phone: "08012345678",
  email: "visitor@example.com",
  message: "I would like to know more about this property.",
  preferredViewingDate: "2026-12-15",
  preferredViewingTimeSlot: "Morning",
  consent: true,
  website: "",
};

test("public inquiry eligibility follows consent, phone and viewing preferences", () => {
  assert.deepEqual(validateInquiry(complete, "GENERAL", false, now), {});
  assert.deepEqual(validateInquiry(complete, "VIEWING_REQUEST", true, now), {});
  assert.ok(validateInquiry({ ...complete, consent: false }, "GENERAL", false, now).consent);
  assert.ok(validateInquiry({ ...complete, phone: "123" }, "GENERAL", false, now).phone);
  assert.ok(validateInquiry({ ...complete, preferredViewingDate: "2026-12-14" }, "VIEWING_REQUEST", true, now).preferredViewingDate);
  assert.ok(validateInquiry({ ...complete, preferredViewingDate: "2027-02-14" }, "VIEWING_REQUEST", true, now).preferredViewingDate);
  assert.ok(validateInquiry({ ...complete, preferredViewingTimeSlot: "" }, "VIEWING_REQUEST", true, now).preferredViewingTimeSlot);
  assert.ok(validateInquiry(complete, "VIEWING_REQUEST", false, now).preferredViewingDate);
});

test("inquiry confirmations match the request and reserve the appointment caveat for viewings", () => {
  const contact = inquiryConfirmation("GENERAL", false);
  const property = inquiryConfirmation("GENERAL", true);
  const viewing = inquiryConfirmation("VIEWING_REQUEST", true);
  assert.equal(contact.caveat, null);
  assert.equal(property.caveat, null);
  assert.match(contact.message, /team/);
  assert.match(property.message, /agent/);
  assert.match(viewing.heading, /Viewing request/);
  assert.match(viewing.caveat ?? "", /not a confirmed appointment/);
});

test("draft comparison ignores formatting and amenity order but detects meaningful edits", () => {
  const original = { ...emptyDraft, title: "Example property", amenityIds: ["b", "a"] };
  assert.equal(draftFingerprint(original), draftFingerprint({ ...original, title: " Example property ", amenityIds: ["a", "b"] }));
  assert.notEqual(draftFingerprint(original), draftFingerprint({ ...original, title: "Different property" }));
  assert.notEqual(draftFingerprint(original), draftFingerprint({ ...original, amenityIds: ["a"] }));
  assert.notEqual(draftFingerprint(emptyDraft), draftFingerprint({ ...emptyDraft, city: "Lagos" }));
});

const image = (state: GalleryItem["state"]): GalleryItem => ({
  key: "image-1", assetId: state === "ready" ? "verified-asset" : undefined,
  url: "", caption: "Master bedroom", altText: "", isCover: true,
  state, progress: state === "ready" ? 100 : 0,
});

test("new drafts require substantive, valid content or a verified image", () => {
  assert.equal(draftActionReady(emptyDraft, [], true), false);
  assert.equal(hasMeaningfulDraftContent(emptyDraft), false);
  assert.equal(draftActionReady({ ...emptyDraft, negotiable: true, showExactAddress: false }, [], true), false);
  assert.equal(draftActionReady({ ...emptyDraft, title: "   " }, [], true), false);
  assert.equal(draftActionReady({ ...emptyDraft, title: "Home" }, [], true), true);
  assert.equal(draftActionReady({ ...emptyDraft, title: "Home".repeat(31) }, [], true), false);
  assert.equal(draftActionReady({ ...emptyDraft, description: "Short description" }, [], true), true);
  assert.equal(draftActionReady({ ...emptyDraft, amenityIds: ["selected-amenity"] }, [], true), true);
  assert.equal(draftActionReady(emptyDraft, [image("ready")], true), true);
  for (const state of ["queued", "uploading", "verifying", "failed"] as const)
    assert.equal(draftActionReady(emptyDraft, [image(state)], true), false);
  assert.equal(draftActionReady({ ...emptyDraft, priceNaira: "0" }, [], true), false);
  assert.equal(draftActionReady(emptyDraft, [], true), false);
});

test("existing drafts allow checkbox edits and unchanged valid drafts remain previewable", () => {
  assert.equal(draftActionReady({ ...emptyDraft, negotiable: true }, [], false), true);
  assert.notEqual(draftFingerprint(emptyDraft), draftFingerprint({ ...emptyDraft, negotiable: true }));
  assert.notEqual(draftFingerprint(emptyDraft), draftFingerprint({ ...emptyDraft, showExactAddress: false }));
  assert.equal(draftActionReady(emptyDraft, [], false), true);
});

test("short private draft text stays valid but is rejected for submission", () => {
  const short = { ...emptyDraft, title: "Home", description: "A short description" };
  assert.deepEqual(validateDraft(short), {});
  const errors = submissionErrors(short, []);
  assert.match(errors.title, /at least 10/);
  assert.match(errors.description, /at least 50/);
});
