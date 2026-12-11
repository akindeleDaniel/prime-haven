import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { PrismaClient, Prisma } from "../generated/prisma/client.js";
import { publicUser, type CurrentUser } from "./service.js";
import { staff } from "./authorization.js";
import { parseInput } from "./validation.js";
import { precondition } from "../admin/common.js";
import { ApiError } from "../http/errors.js";
import { decodeImage } from "../images/validation.js";
import { CloudinaryUploadError, metadataSchema, signedBrowserUpload, type CloudinaryProvider } from "../images/cloudinary.js";

export const meEtag = (user: CurrentUser) => `"${createHash("sha256").update(JSON.stringify(user)).digest("hex")}"`;

const text = z.string().trim().refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));

const schema = z.strictObject({
  name: text.pipe(z.string().min(1).max(120)), phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  biography: text.pipe(z.string().max(1000)).nullable(), photoUrl: z.null()
}).partial().refine(value => Object.keys(value).length > 0);

const options = { maxWait: 15000, timeout: 15000 };

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const verificationWindowMs = 50_000; // Leave room for the final transaction inside the BFF's 60-second limit.
const inspectionCallBudgetMs = 10_000; // CloudinaryHttpProvider's existing per-call limit.
const failureCategory = (error: unknown) => error instanceof ApiError ? error.code :
  error instanceof Error && error.name === "ZodError" ? "INVALID_METADATA" :
    error instanceof Error && ["TimeoutError", "TypeError"].includes(error.name) ? error.name.toUpperCase() : "UNEXPECTED";

export class ProfileService {
  constructor(private db: PrismaClient, private provider: CloudinaryProvider) { }

  private async detach(tx: Prisma.TransactionClient, userId: string) {
    await tx.cloudinaryAsset.updateMany({ where: { profileForId: userId }, data: { profileForId: null, lifecycle: "DELETE_PENDING", deleteAfter: new Date() } });
  }

  private async audit(tx: Prisma.TransactionClient, userId: string) {
    await tx.auditLog.create({ data: { actorId: userId, affectedUserId: userId, action: "PROFILE_UPDATED", subjectType: "USER", subjectReference: userId, summary: "Own profile updated." } });
  }

  async update(actor: CurrentUser, token: string, input: unknown, ifMatch?: string) {
    const data = parseInput(schema, input);
    return this.db.$transaction(async (tx) => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      if (data.photoUrl === null)
        await this.detach(tx, user.id);
      const updated = await tx.user.update({ where: { id: user.id }, data: { ...data, version: { increment: 1 } } });
      await this.audit(tx, user.id);
      return publicUser(updated);
    }, options);
  }

  async authorizePhoto(actor: CurrentUser, token: string, input: unknown, ifMatch?: string) {
    const data = parseInput(z.strictObject({
      fileName: z.string().min(1).max(200), byteSize: z.number().int().positive().max(5_000_000),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"])
    }), input);
    return this.db.$transaction(async (tx) => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      const now = new Date();
      await tx.cloudinaryAsset.updateMany({
        where: { uploadedById: user.id, propertyId: null, lifecycle: "UPLOADING", authorizedUntil: { lte: now } },
        data: { lifecycle: "DELETE_PENDING", lastErrorCode: "UPLOAD_EXPIRED" }
      });
      const outstanding = await tx.cloudinaryAsset.count({ where: { uploadedById: user.id, propertyId: null, lifecycle: "UPLOADING" } });
      if (outstanding >= 3)
        throw new ApiError(409, "UPLOAD_LIMIT", "Finish or clean up pending profile uploads.");
      const id = randomUUID(), publicId = `profiles/${user.id}/${id}`, expiresAt = new Date(now.getTime() + 600_000);
      await tx.cloudinaryAsset.create({
        data: {
          id, uploadedById: user.id, cloudinaryPublicId: publicId,
          declaredMimeType: data.mimeType, declaredByteSize: data.byteSize, createdAt: now, authorizedUntil: expiresAt,
          deleteAfter: new Date(now.getTime() + 86_400_000)
        }
      });
      return { assetId: id, expiresAt, ...signedBrowserUpload(publicId, now) };
    }, options);
  }

  async finalizePhoto(actor: CurrentUser, token: string, assetId: string, ifMatch?: string) {
    const initial = await this.db.$transaction(async (tx) => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      await tx.$queryRaw`SELECT id FROM "CloudinaryAsset" WHERE id = ${assetId}::uuid FOR UPDATE`;
      const asset = await tx.cloudinaryAsset.findUnique({ where: { id: assetId } });
      if (!asset || asset.uploadedById !== user.id || asset.propertyId !== null || asset.lifecycle !== "UPLOADING")
        throw new ApiError(404, "NOT_FOUND", "Profile upload not found.");
      return asset;
    }, options);
    let received: Awaited<ReturnType<CloudinaryProvider["inspect"]>>;
    try {
      received = await this.provider.inspect(initial.cloudinaryPublicId);
    } catch (error) {
      if (error instanceof ApiError && error.code === "UPLOAD_NOT_READY")
        throw error;
      throw new ApiError(503, "PROVIDER_UNAVAILABLE", "The photo could not be checked. Your current photo is unchanged; retry verification.");
    }
    let verified: Awaited<ReturnType<typeof decodeImage>>, metadata: ReturnType<typeof metadataSchema.parse>;
    try {
      metadata = metadataSchema.parse(received.metadata);
      verified = await decodeImage(received.bytes);
      const created = new Date(metadata.created_at).getTime();
      if (metadata.public_id !== initial.cloudinaryPublicId || metadata.bytes !== initial.declaredByteSize ||
        metadata.bytes !== verified.byteSize || verified.mimeType !== initial.declaredMimeType ||
        metadata.format !== verified.format || metadata.width !== verified.width || metadata.height !== verified.height ||
        created < initial.createdAt.getTime() - 1000 || created > initial.authorizedUntil.getTime())
        throw new Error("Invalid provider asset.");
    } catch {
      await this.db.cloudinaryAsset.updateMany({
        where: { id: assetId, lifecycle: "UPLOADING" }, data: {
          lifecycle: "DELETE_PENDING", deleteAfter: new Date(), lastErrorCode: "INVALID_IMAGE"
        }
      });
      throw new ApiError(422, "INVALID_IMAGE", "This photo failed verification. Your current photo is unchanged.");
    }
    return this.db.$transaction(async (tx) => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      await tx.$queryRaw`SELECT id FROM "CloudinaryAsset" WHERE id = ${assetId}::uuid FOR UPDATE`;
      const asset = await tx.cloudinaryAsset.findUnique({ where: { id: assetId } });
      if (!asset || asset.uploadedById !== user.id || asset.propertyId !== null || asset.lifecycle !== "UPLOADING")
        throw new ApiError(409, "ASSET_UNAVAILABLE", "Profile upload is no longer available.");
      await this.detach(tx, user.id);
      await tx.cloudinaryAsset.update({
        where: { id: assetId }, data: {
          ...verified, contentHash: digest(received.bytes),
          profileForId: user.id, lifecycle: "READY", deliveryUrl: metadata.secure_url, uploadedAt: new Date(metadata.created_at),
          verifiedAt: new Date(), deleteAfter: null
        }
      });
      const updated = await tx.user.update({ where: { id: user.id }, data: { photoUrl: metadata.secure_url, version: { increment: 1 } } });
      await this.audit(tx, user.id);
      return publicUser(updated);
    }, options);
  }

  async photo(actor: CurrentUser, token: string, bytes: Buffer, ifMatch?: string, requestId: string = randomUUID()) {
    const started = Date.now();
    const decoded = await decodeImage(bytes), id = randomUUID();
    const diagnostic = (event: string, stage: string, details: Record<string, string | number | boolean> = {}) => console.error(JSON.stringify({ event, requestId, assetId: id, stage, elapsedMs: Date.now() - started, ...details }));
    const asset = await this.db.$transaction(async (tx) => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      const now = new Date();
      const outstanding = await tx.cloudinaryAsset.count({ where: { uploadedById: user.id, propertyId: null, lifecycle: "UPLOADING", deleteAfter: { gt: now } } });
      if (outstanding >= 3)
        throw new ApiError(409, "UPLOAD_LIMIT", "Finish or clean up pending profile uploads.");
      return tx.cloudinaryAsset.create({
        data: {
          id, uploadedById: user.id, cloudinaryPublicId: `profiles/${user.id}/${id}`,
          declaredMimeType: decoded.mimeType, declaredByteSize: bytes.length, contentHash: digest(bytes), uploadStartedAt: now,
          createdAt: now, authorizedUntil: new Date(now.getTime() + 600000), deleteAfter: new Date(now.getTime() + 86400000)
        }
      });
    }, options);
    let stage: "upload" | "inspection" | "save" = "upload";
    let uploadUncertain = false, inspectionUncertain = false;
    try {
      try {
        await this.provider.upload(asset.cloudinaryPublicId, bytes);
      } catch (error) {
        if (error instanceof CloudinaryUploadError && error.outcome === "definitive") {
          diagnostic("profile_photo_upload_rejected", stage, { category: "PROVIDER_REJECTED" });
          throw new ApiError(503, "PROVIDER_REJECTED", "The photo service rejected this upload. Your current photo is unchanged.");
        }
        uploadUncertain = true;
        diagnostic("profile_photo_upload_uncertain", stage, { category: failureCategory(error) });
      }
      stage = "inspection";
      let received: Awaited<ReturnType<CloudinaryProvider["inspect"]>> | null = null;
      const attempts = uploadUncertain ? 16 : 3;
      for (let attempt = 0; attempt < attempts; attempt++) {
        if (Date.now() + inspectionCallBudgetMs >= started + verificationWindowMs)
          break;
        try {
          received = await this.provider.inspect(asset.cloudinaryPublicId);
          break;
        } catch (error) {
          const transient = (error instanceof ApiError && error.code === "UPLOAD_NOT_READY") ||
            (error instanceof Error && ["TimeoutError", "TypeError"].includes(error.name));
          diagnostic("profile_photo_inspection_failed", stage, { attempt: attempt + 1, category: failureCategory(error), transient });
          if (!transient)
            throw error;
          inspectionUncertain = true;
          const waitMs = uploadUncertain ? Math.min(1000 + attempt * 500, 3000) : 300 * (attempt + 1);
          if (attempt + 1 === attempts || Date.now() + waitMs + inspectionCallBudgetMs >= started + verificationWindowMs)
            break;
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }
      }
      if (!received)
        throw new ApiError(503, "PROVIDER_UNAVAILABLE", "The uploaded photo could not be checked. Your current photo is unchanged.");
      diagnostic("profile_photo_inspection_succeeded", stage);
      const metadata = metadataSchema.parse(received.metadata);
      const verified = await decodeImage(received.bytes);
      if (metadata.public_id !== asset.cloudinaryPublicId || digest(received.bytes) !== asset.contentHash ||
        metadata.bytes !== verified.byteSize || metadata.width !== verified.width || metadata.height !== verified.height || metadata.format !== verified.format)
        throw new ApiError(422, "INVALID_IMAGE", "Profile image verification failed.");
      stage = "save";
      const updated = await this.db.$transaction(async (tx) => {
        const user = await staff(tx, actor, token, () => new Date());
        precondition(meEtag(publicUser(user)), ifMatch);
        await tx.$queryRaw`SELECT id FROM "CloudinaryAsset" WHERE id = ${id}::uuid FOR UPDATE`;
        const pending = await tx.cloudinaryAsset.findUnique({ where: { id } });
        if (!pending || pending.lifecycle !== "UPLOADING")
          throw new ApiError(409, "ASSET_UNAVAILABLE", "Profile upload is no longer available.");
        await this.detach(tx, user.id);
        await tx.cloudinaryAsset.update({ where: { id }, data: { ...verified, profileForId: user.id, lifecycle: "READY", deliveryUrl: metadata.secure_url, uploadedAt: new Date(), verifiedAt: new Date(), deleteAfter: null } });
        const updated = await tx.user.update({ where: { id: user.id }, data: { photoUrl: metadata.secure_url, version: { increment: 1 } } });
        await this.audit(tx, user.id);
        return publicUser(updated);
      }, options);
      diagnostic("profile_photo_saved", stage);
      return updated;
    } catch (error) {
      const delayedCleanup = stage === "inspection" && (uploadUncertain || inspectionUncertain) &&
        !(error instanceof ApiError && [413, 422].includes(error.status)) &&
        !(error instanceof Error && error.name === "ZodError");
      diagnostic("profile_photo_failed", stage, { category: failureCategory(error), delayedCleanup });
      await this.db.cloudinaryAsset.updateMany({
        where: { id, lifecycle: "UPLOADING" }, data: {
          lifecycle: "DELETE_PENDING", deleteAfter: new Date(),
          lastErrorCode: stage === "upload" ? "PROFILE_UPLOAD_REJECTED" : delayedCleanup ? "PROFILE_UPLOAD_UNCERTAIN" : stage === "inspection" ? "PROFILE_VERIFICATION_FAILED" : "PROFILE_SAVE_FAILED",
          ...(delayedCleanup ? { deleteAfter: asset.deleteAfter } : {})
        }
      });
      if (error instanceof ApiError)
        throw error;
      throw new ApiError(503, stage === "save" ? "SERVICE_UNAVAILABLE" : "PROVIDER_UNAVAILABLE", stage === "upload" ? "The photo could not be uploaded. Your current photo is unchanged. Try again later."
        : stage === "inspection" ? "The uploaded photo could not be checked. Your current photo is unchanged. Try again later."
          : "The photo could not be saved. Your current photo is unchanged. Try again later.");
    }
  }
}
