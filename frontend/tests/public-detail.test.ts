import { test } from "node:test";
import assert from "node:assert/strict";
import { listingDescription, listingPrice, socialCoverUrl, whatsappHref } from "../src/lib/public-detail";
import { contactPhoneNumber, emailHref, phoneHref } from "../src/lib/public-contact";

test("public price shows the approved rental period and exact large amount", () => {
  assert.equal(listingPrice({ priceNaira: "123456789012345", rentPeriod: "PER_YEAR" }), "₦123,456,789,012,345 / year");
  assert.equal(listingPrice({ priceNaira: "85000000", rentPeriod: null }), "₦85,000,000");
});

test("WhatsApp message uses the listing title and public URL", () => {
  const href = whatsappHref("0801 234 5678", "A home & garden", "https://example.test/properties/a-home");
  assert.equal(href, "https://wa.me/2348012345678?text=" + encodeURIComponent("Hello, I am interested in A home & garden: https://example.test/properties/a-home"));
  assert.equal(whatsappHref(null, "Home", "https://example.test"), null);
  assert.equal(whatsappHref("+2340000000000", "Home", "https://example.test"), null);
});

test("fictional public contacts have no outgoing action while real contacts retain links", () => {
  assert.equal(emailHref("hello@primehaven.example"), null);
  assert.equal(emailHref("hello@example.com"), null);
  assert.equal(emailHref("agency@primehaven.ng"), "mailto:agency@primehaven.ng");
  assert.equal(phoneHref("+2340000000000"), null);
  assert.equal(contactPhoneNumber("+2340000000000"), null);
  assert.equal(phoneHref("+2348012345678"), "tel:+2348012345678");
  assert.equal(contactPhoneNumber("+2348012345678"), "2348012345678");
});

test("listing metadata description is bounded and includes the concept notice", () => {
  const description = listingDescription({ description: "  Spacious\n home  ", title: "Home", city: "Lagos", state: "Lagos" });
  assert.equal(description, "Spacious home Concept project: listings are fictional.");
  assert.equal(listingDescription({ description: "", title: "Home", city: "Lagos", state: "Lagos" }), "Home in Lagos, Lagos. Concept project: listings are fictional.");
});

test("social cover uses the approved Cloudinary image at 1200 by 630", () => {
  assert.equal(socialCoverUrl("https://res.cloudinary.com/example/image/upload/v1/properties/cover.jpg"),
    "https://res.cloudinary.com/example/image/upload/c_fill,g_auto,w_1200,h_630/v1/properties/cover.jpg");
  assert.equal(socialCoverUrl("https://example.test/cover.jpg"), "https://example.test/cover.jpg");
});
