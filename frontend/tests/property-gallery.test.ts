import { test } from "node:test";
import assert from "node:assert/strict";
import { imageContentType, imageFileError, imageLabel, imageUploadError, safeImageFileName, selectImageFiles } from "../src/lib/property-gallery";

test("long source names get distinct short upload names without changing format checks", () => {
  const longName = `${"Fictional property description ".repeat(12)}.jpeg`;
  assert.equal(selectImageFiles([{ name: longName, type: "image/jpeg", size: 100 }], 1).accepted.length, 1);
  const first = safeImageFileName("image/jpeg"), second = safeImageFileName("image/jpeg");
  assert.match(first, /^image-[0-9a-f-]{36}\.jpg$/);
  assert.notEqual(first, second);
  assert(first.length < 200);
  assert.match(safeImageFileName("image/png"), /\.png$/);
  assert.match(safeImageFileName("image/webp"), /\.webp$/);
  assert.throws(() => safeImageFileName("image/gif"));
  assert.equal(imageFileError({ type: "image/gif", size: 100 }), "Choose a JPEG, PNG or WebP image.");
  assert.equal(imageFileError({ type: "image/jpeg", size: 5_000_001 }), "Choose an image up to 5 MB.");
});

test("mixed image selection retains valid files and reports short numbered errors", () => {
  const files = [
    { name: `${"Long description ".repeat(15)}.jpg`, type: "image/gif", size: 100 },
    { name: "front.jpg", type: "image/jpeg", size: 100 },
    { name: "large.png", type: "image/png", size: 5_000_001 },
    { name: "garden.webp", type: "image/webp", size: 100 },
  ];
  const result = selectImageFiles(files, 1);
  assert.deepEqual(result.accepted, [files[1]]);
  assert.equal(result.errors.length, 3);
  assert(result.errors[0]!.startsWith("Image 1 (Long description "));
  assert(result.errors[0]!.length < 110);
  assert.match(result.errors[1]!, /Image 3 .*up to 5 MB/);
  assert.match(result.errors[2]!, /Image 4 .*at most 15 images/);
  assert.equal(imageLabel("", 4), "Image 5");
});

test("image content detection checks bytes rather than the browser's file label", async () => {
  assert.equal(await imageContentType(new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0x00])], { type: "image/png" })), "image/jpeg");
  assert.equal(await imageContentType(new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])])), "image/png");
  assert.equal(await imageContentType(new Blob([new TextEncoder().encode("RIFF0000WEBP") ])), "image/webp");
  assert.equal(await imageContentType(new Blob([new TextEncoder().encode("not an image")], { type: "image/jpeg" })), null);
});

test("invalid image guidance preserves backend code and request ID", () => {
  const requestId="8ff3b55b-87be-4596-851a-f84ca2554d06";
  const error=imageUploadError(422,JSON.stringify({error:{code:"INVALID_IMAGE",message:"Image content does not match its declared MIME type.",requestId}}));
  assert.match(error.message,/could not be checked as a JPEG, PNG or WebP image/);
  assert.equal(error.status,422);
  assert.equal(error.code,"INVALID_IMAGE");
  assert.equal(error.requestId,requestId);
});

test("other invalid image failures use the same guidance and retain safe response metadata", () => {
  const error=imageUploadError(422,JSON.stringify({error:{code:"INVALID_IMAGE",message:"Image does not match the authorized declaration.",requestId:"request-2"}}));
  assert.match(error.message,/Export it again, then retry/);
  assert.equal(error.code,"INVALID_IMAGE");
  assert.equal(error.requestId,"request-2");
  assert.equal(imageUploadError(503,"not JSON").status,503);
});
