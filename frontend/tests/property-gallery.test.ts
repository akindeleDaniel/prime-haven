import { test } from "node:test";
import assert from "node:assert/strict";
import { imageContentType, imageUploadError } from "../src/lib/property-gallery";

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
