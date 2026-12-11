import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { signedBrowserUpload } from "../src/images/cloudinary.js";
import { decodeImage, MAX_IMAGE_BYTES, uploadSchema } from "../src/images/validation.js";

test("signed browser upload binds one image public ID, folder and immutable parameters", () => {
  const before = [process.env.CLOUDINARY_CLOUD_NAME, process.env.CLOUDINARY_API_KEY, process.env.CLOUDINARY_API_SECRET];
  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
  process.env.CLOUDINARY_API_KEY = "123456789";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  try {
    const id = "00000000-0000-4000-8000-000000000001";
    const property = "00000000-0000-4000-8000-000000000002";
    const now = new Date("2026-12-10T12:00:00.000Z");
    const result = signedBrowserUpload(`properties/${property}/${id}`, now);
    assert.equal(result.uploadUrl, "https://api.cloudinary.com/v1_1/test-cloud/image/upload");
    assert.deepEqual(result.parameters, { public_id: `properties/${property}/${id}`, asset_folder: "prime-haven/properties",
      overwrite: "false", allowed_formats: "jpg,png,webp", timestamp: "1796904000", api_key: "123456789",
      signature: result.parameters.signature });
    const { api_key: _key, signature, ...parameters } = result.parameters;
    const value = Object.keys(parameters).sort().map(key => `${key}=${parameters[key as keyof typeof parameters]}`).join("&");
    assert.equal(signature, createHash("sha256").update(value + "test-secret").digest("hex"));
    assert.equal(signedBrowserUpload(`profiles/${property}/${id}`, now).parameters.asset_folder, "prime-haven/profiles");
    assert.throws(() => signedBrowserUpload(`properties/${property}/../../other`, now));
  } finally {
    [process.env.CLOUDINARY_CLOUD_NAME, process.env.CLOUDINARY_API_KEY, process.env.CLOUDINARY_API_SECRET] = before;
  }
});

test("image declarations and decoded bytes retain the five-million-byte boundary", async () => {
  assert(uploadSchema.safeParse({ fileName: "photo.webp", mimeType: "image/webp", byteSize: MAX_IMAGE_BYTES }).success);
  assert(!uploadSchema.safeParse({ fileName: "photo.webp", mimeType: "image/webp", byteSize: MAX_IMAGE_BYTES + 1 }).success);
  assert(!uploadSchema.safeParse({ fileName: "photo.gif", mimeType: "image/gif", byteSize: 100 }).success);
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#123456" } }).png().toBuffer();
  assert.equal((await decodeImage(png)).mimeType, "image/png");
  await assert.rejects(decodeImage(Buffer.alloc(MAX_IMAGE_BYTES + 1)));
  await assert.rejects(decodeImage(Buffer.from("not an image")));
});
