import { agentRequest, AgentRequestError } from "./agent-client";
import { applicableFields, draftPayload, hasMeaningfulDraftContent, validateDraft, type DraftValues, type PrivateImage } from "./agent-properties";

export const MAX_IMAGE_BYTES = 5_000_000;

export const MAX_IMAGES = 15;

export type GalleryInput = {
  assetId: string;
  caption: string;
  altText?: string;
  isCover: boolean;
};

export type GalleryItem = {
  key: string;
  assetId?: string;
  url: string;
  caption: string;
  altText: string;
  isCover: boolean;
  state: "queued" | "uploading" | "verifying" | "ready" | "failed";
  progress: number;
  error?: string;
  file?: File;
};

export type VerifiedImage = {
  assetId: string;
  state: "READY";
  url: string;
  width: number;
  height: number;
  mimeType: string;
  byteSize: number;
};

export type SignedUpload = {
  assetId: string;
  uploadUrl: string;
  expiresAt: string;
  parameters: Record<"public_id" | "asset_folder" | "overwrite" | "allowed_formats" | "timestamp" | "api_key" | "signature", string>;
};

export function fromGallery(images: PrivateImage[]): GalleryItem[] {
  return images.map(image => ({ key: image.assetId, assetId: image.assetId, url: image.url, caption: image.caption, altText: image.altText, isCover: image.isCover, state: "ready", progress: 100 }));
}

export function imageFileError(file: Pick<File, "size" | "type">): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    return "Choose a JPEG, PNG or WebP image.";
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES)
    return "Choose an image up to 5 MB.";
  return null;
}

export function safeImageFileName(type: string): string {
  const extension = type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : null;
  if (!extension)
    throw new Error("Choose a JPEG, PNG or WebP image.");
  return `image-${crypto.randomUUID()}.${extension}`;
}

export function imageLabel(name: string, index: number): string {
  const safeName = name.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  const shortName = safeName.length > 36 ? `${safeName.slice(0, 32)}…` : safeName;
  return `Image ${index + 1}${shortName ? ` (${shortName})` : ""}`;
}

export function selectImageFiles<T extends Pick<File, "name" | "size" | "type">>(files: T[], availableSlots: number) {
  const accepted: T[] = [], errors: string[] = [];
  for (const [index, file] of files.entries()) {
    const error = imageFileError(file);
    if (error)
      errors.push(`${imageLabel(file.name, index)}: ${error}`);
    else if (accepted.length >= availableSlots)
      errors.push(`${imageLabel(file.name, index)}: This property can have at most 15 images. Remove an image to add another.`);
    else
      accepted.push(file);
  }
  return { accepted, errors };
}

export async function imageContentType(file: Blob): Promise<string | null> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value))
    return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP")
    return "image/webp";
  return null;
}

export function descriptiveText(value: string): boolean {
  const text = value.trim();
  return text.length > 0 && text.length <= 200 && /\p{L}/u.test(text) && !/^(image|photo|picture|img|untitled|test)([\s_-]*\d*)?$/i.test(text) && !/[\u0000-\u001f]/.test(text);
}

export function galleryInput(items: GalleryItem[]): GalleryInput[] {
  return items.filter(item => item.state === "ready" && item.assetId).map(item => ({ assetId: item.assetId!, caption: item.caption.trim(), ...(item.altText.trim() ? { altText: item.altText.trim() } : {}), isCover: item.isCover }));
}

export function galleryErrors(items: GalleryItem[], complete = false): Record<string, string> {
  const errors: Record<string, string> = {};
  if (items.length > MAX_IMAGES)
    errors.gallery = "A property can have at most 15 images.";
  if (complete && items.filter(item => item.state === "ready").length < 3)
    errors.gallery = "At least three verified images are required before submission.";
  if (items.some(item => item.state !== "ready"))
    errors.gallery = "Finish, retry or remove unfinished uploads before saving the gallery or submitting.";
  if (items.length && items.filter(item => item.isCover).length !== 1)
    errors.gallery = "Select exactly one cover image.";
  items.forEach((item, index) => {
    if (!descriptiveText(item.caption))
      errors[`gallery.${index}.caption`] = "Add a descriptive caption, such as Master bedroom or Garage (up to 200 characters).";
    if (item.altText.trim() && !descriptiveText(item.altText))
      errors[`gallery.${index}.altText`] = "Use meaningful alternative text of up to 200 characters, or leave blank to use the caption.";
  });
  return errors;
}

export function draftActionReady(values: DraftValues, items: GalleryItem[], isNewForm: boolean): boolean {
  if (isNewForm && !hasMeaningfulDraftContent(values) && !galleryInput(items).length)
    return false;
  return !Object.keys(validateDraft(values)).length && !Object.keys(galleryErrors(items)).length;
}

export function moveImage(items: GalleryItem[], index: number, direction: -1 | 1): GalleryItem[] {
  const next = [...items], destination = index + direction;
  if (index < 0 || index >= items.length || destination < 0 || destination >= items.length)
    return next;
  [next[index], next[destination]] = [next[destination], next[index]];
  return next;
}

export function removeImage(items: GalleryItem[], key: string): GalleryItem[] {
  const next = items.filter(item => item.key !== key);
  if (next.length && !next.some(item => item.isCover))
    next[0] = { ...next[0], isCover: true };
  return next;
}

export function submissionErrors(values: DraftValues, items: GalleryItem[]): Record<string, string> {
  const errors = { ...validateDraft(values), ...galleryErrors(items, true) };
  const { content } = draftPayload(values);
  const required = ["title", "description", "purpose", "propertyType", "priceNaira", "state", "city", "neighbourhood", "exactAddress"] as const;
  for (const key of required)
    if (content[key] == null)
      errors[key] = "Complete this field before submitting for review.";
  if (content.title && content.title.length < 10)
    errors.title = "Use at least 10 characters before submitting for review.";
  if (content.description && content.description.length < 50)
    errors.description = "Use at least 50 characters before submitting for review.";
  if (content.purpose === "FOR_RENT" && !content.rentPeriod)
    errors.rentPeriod = "Choose a rental period.";
  for (const key of applicableFields(values.propertyType)) {
    if (key === "floorAreaSqm" && ["HOUSE", "APARTMENT_FLAT", "DUPLEX", "TERRACE"].includes(values.propertyType))
      continue;
    if (content[key] == null)
      errors[key] = "Complete this property detail before submitting for review.";
  }
  return errors;
}

export function readiness(values: DraftValues, items: GalleryItem[]) {
  const errors = submissionErrors(values, items);
  const groups: [
    string,
    string[]
  ][] = [
      ["General property information", ["title", "description", "propertyType"]],
      ["Pricing and purpose", ["priceNaira", "purpose", "rentPeriod"]],
      ["Location information", ["state", "city", "neighbourhood", "exactAddress"]],
      ["Applicable property details", applicableFields(values.propertyType)],
    ];
  return [...groups.map(([label, keys]) => ({ label, ready: !keys.some(key => errors[key]) && (label !== "Applicable property details" || !!values.propertyType) })),
  { label: "At least 3 verified images", ready: items.filter(item => item.state === "ready").length >= 3 && items.length <= MAX_IMAGES },
  { label: "Captions, alternative text and one cover", ready: items.length > 0 && !Object.keys(galleryErrors(items)).length }];
}

export function imageUploadError(status: number, responseText: string): AgentRequestError {
  let details: {
    code?: unknown;
    message?: unknown;
    requestId?: unknown;
  } = {};
  try {
    const payload: unknown = JSON.parse(responseText);
    if (payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object")
      details = payload.error;
  } catch { /* An invalid response retains the generic upload error. */ }
  const code = typeof details.code === "string" ? details.code : undefined;
  const requestId = typeof details.requestId === "string" ? details.requestId : undefined;
  const message = status >= 500 ? "The image service is temporarily unavailable. Your draft is saved; retry this upload later."
    : status === 429 ? "Too many image requests. Wait a minute, then retry."
      : status === 422 && code === "INVALID_IMAGE"
        ? "This file could not be checked as a JPEG, PNG or WebP image. Export it again, then retry."
        : "The image could not be uploaded. Retry or choose another valid image.";
  return new AgentRequestError(message, status, [], code, requestId);
}

// Cloudinary receives bytes directly. Its response is never evidence for attachment.
export function sendImageBytes(authorization: SignedUpload, file: File, onProgress: (progress: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (imageFileError(file) || Date.now() >= Date.parse(authorization.expiresAt)) {
      reject(new AgentRequestError("This upload authorization expired or the image exceeds 5 MB. Retry to request a new one."));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", authorization.uploadUrl);
    xhr.timeout = 60000;
    const form = new FormData();
    for (const [key, value] of Object.entries(authorization.parameters))
      form.set(key, value);
    form.set("file", file, safeImageFileName(file.type));
    xhr.upload.onprogress = event => {
      if (event.lengthComputable)
        onProgress(Math.round(event.loaded / event.total * 100));
    };
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    xhr.onerror = xhr.ontimeout = () => reject(new AgentRequestError("The upload connection was interrupted. Your draft is preserved. Retry to check whether the image arrived."));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      reject(new AgentRequestError(xhr.status === 401 ? "Cloudinary rejected the upload signature. Retry to request a new upload." :
        xhr.status === 400 || xhr.status === 413 ? "Cloudinary rejected this image. Use a valid JPEG, PNG or WebP under 5 MB, then retry." :
          "Cloudinary could not accept this image. Retry; verification will check whether it arrived.", xhr.status));
    };
    if (signal.aborted) {
      reject(new DOMException("Upload cancelled", "AbortError"));
      return;
    }
    xhr.send(form);
  });
}

export async function verifyImage(propertyId: string, assetId: string, signal: AbortSignal) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { payload } = await agentRequest<{
        data: VerifiedImage;
      }>(`/api/v1/properties/${propertyId}/uploads/${assetId}/verification`, { method: "POST", body: {} }, signal);
      return payload.data;
    } catch (error) {
      if (signal.aborted || !(error instanceof AgentRequestError) ||
        !["UPLOAD_NOT_READY", "PROVIDER_UNAVAILABLE"].includes(error.code ?? "") || attempt === 2)
        throw error;
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw new AgentRequestError("The image could not be checked. Try again.");
}
