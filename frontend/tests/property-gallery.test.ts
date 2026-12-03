import { test } from "node:test";
import assert from "node:assert/strict";
import { imageUploadError } from "../src/lib/property-gallery";

test("upload MIME mismatch explains encoding without discarding backend code or request ID", () => {
  const requestId="8ff3b55b-87be-4596-851a-f84ca2554d06";
  const error=imageUploadError(422,JSON.stringify({error:{code:"INVALID_IMAGE",message:"Image content does not match its declared MIME type.",requestId}}));
  assert.match(error.message,/actual encoding.*declared type or extension/);
  assert.equal(error.status,422);
  assert.equal(error.code,"INVALID_IMAGE");
  assert.equal(error.requestId,requestId);
});

test("other upload failures retain generic guidance and safe response metadata", () => {
  const error=imageUploadError(422,JSON.stringify({error:{code:"INVALID_IMAGE",message:"Image does not match the authorized declaration.",requestId:"request-2"}}));
  assert.equal(error.message,"The image could not be uploaded. Retry or choose another valid image.");
  assert.equal(error.code,"INVALID_IMAGE");
  assert.equal(error.requestId,"request-2");
  assert.equal(imageUploadError(503,"not JSON").status,503);
});
