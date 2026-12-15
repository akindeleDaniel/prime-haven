import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { amenityIconKeys } from "../../backend/src/admin/amenity-icons";
import { amenityIconKey, amenityIconOptions, OutlineIcon } from "../src/components/property-icons";
import { AmenityIconPicker } from "../src/components/amenity-icon-picker";
import { propertyAttributes } from "../src/lib/property-attributes";

test("frontend and backend accept the same fixed amenity icon keys", () => {
  assert.deepEqual(amenityIconOptions.map(option => option.key), [...amenityIconKeys]);
});

test("missing or unknown amenity icons render a neutral inline SVG", () => {
  assert.equal(amenityIconKey(null), "feature");
  assert.equal(amenityIconKey("unrecognized"), "feature");
  const html = renderToStaticMarkup(<OutlineIcon name={amenityIconKey(null)} />);
  assert.match(html, /<svg/);
  assert.match(html, /aria-hidden="true"/);
  assert.doesNotMatch(html, /<img|onload/);
});

test("amenity picker renders a compact trigger with the current icon preview", () => {
  const empty = renderToStaticMarkup(<AmenityIconPicker label="Icon (optional)" value="" onChange={() => {}} />);
  const assigned = renderToStaticMarkup(<AmenityIconPicker label="Icon for Garden" value="water" onChange={() => {}} />);
  assert.match(empty, /class="staff-amenity-picker-trigger"/);
  assert.match(empty, /Icon \(optional\): No icon\. Choose icon/);
  assert.match(empty, /aria-expanded="false"/);
  assert.match(assigned, /Icon for Garden: Water\. Choose icon/);
  assert.match(assigned, /<svg[^>]*>/);
});

test("property facts depend on type and keep commercial and land cards relevant", () => {
  const values = { bedrooms: 3, bathrooms: 2, toilets: 3, parkingSpaces: 2, floorAreaSqm: "120", plotSizeSqm: "500" };
  assert.deepEqual(propertyAttributes({ ...values, propertyType: "LAND" }).map(item => item.key), ["plot"]);
  assert.deepEqual(propertyAttributes({ ...values, propertyType: "OFFICE" }).map(item => item.key), ["area", "parking"]);
  assert.deepEqual(propertyAttributes({ ...values, propertyType: "HOUSE" }).map(item => item.key), ["bed", "bath", "area", "parking", "toilet"]);
  assert.deepEqual(propertyAttributes({ ...values, propertyType: null }), []);
  assert.equal(propertyAttributes({ propertyType: "LAND", plotSizeSqm: "1500.5" })[0]?.value, "1,500.5 m²");
});
