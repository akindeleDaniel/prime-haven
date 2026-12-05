import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { PrismaClient, Prisma } from "../generated/prisma/client.js";
import { publicUser, type CurrentUser } from "./service.js";
import { staff } from "./authorization.js";
import { parseInput } from "./validation.js";
import { precondition } from "../admin/common.js";
import { ApiError } from "../http/errors.js";
import { decodeImage } from "../images/validation.js";
import { metadataSchema, type CloudinaryProvider } from "../images/cloudinary.js";

export const meEtag = (user: CurrentUser) => `"${createHash("sha256").update(JSON.stringify(user)).digest("hex")}"`;
const text = z.string().trim().refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));
const schema = z.strictObject({ name: text.pipe(z.string().min(1).max(120)), phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  biography: text.pipe(z.string().max(1000)).nullable(), photoUrl: z.null() }).partial().refine(value => Object.keys(value).length > 0);
const options = { maxWait: 15000, timeout: 15000 };
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export class ProfileService {
  constructor(private db: PrismaClient, private provider: CloudinaryProvider) {}
  private async detach(tx: Prisma.TransactionClient, userId: string) {
    await tx.cloudinaryAsset.updateMany({ where: { profileForId: userId }, data: { profileForId: null, lifecycle: "DELETE_PENDING", deleteAfter: new Date() } });
  }
  private async audit(tx: Prisma.TransactionClient, userId: string) {
    await tx.auditLog.create({ data: { actorId: userId, affectedUserId: userId, action: "PROFILE_UPDATED", subjectType: "USER", subjectReference: userId, summary: "Own profile updated." } });
  }
  async update(actor: CurrentUser, token: string, input: unknown, ifMatch?: string) {
    const data = parseInput(schema, input);
    return this.db.$transaction(async tx => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      if (data.photoUrl === null) await this.detach(tx, user.id);
      const updated = await tx.user.update({ where: { id: user.id }, data: { ...data, version: { increment: 1 } } });
      await this.audit(tx, user.id);
      return publicUser(updated);
    }, options);
  }
  async photo(actor: CurrentUser, token: string, bytes: Buffer, ifMatch?: string) {
    const decoded = await decodeImage(bytes), id = randomUUID();
    const asset = await this.db.$transaction(async tx => {
      const user = await staff(tx, actor, token, () => new Date());
      precondition(meEtag(publicUser(user)), ifMatch);
      const now = new Date();
      const outstanding = await tx.cloudinaryAsset.count({ where: { uploadedById: user.id, propertyId: null, lifecycle: "UPLOADING", deleteAfter: { gt: now } } });
      if (outstanding >= 3) throw new ApiError(409, "UPLOAD_LIMIT", "Finish or clean up pending profile uploads.");
      return tx.cloudinaryAsset.create({ data: { id, uploadedById: user.id, cloudinaryPublicId: `profiles/${user.id}/${id}`,
        declaredMimeType: decoded.mimeType, declaredByteSize: bytes.length, contentHash: digest(bytes), uploadStartedAt: now,
        createdAt: now, authorizedUntil: new Date(now.getTime() + 600000), deleteAfter: new Date(now.getTime() + 86400000) } });
    }, options);
    let stage: "upload" | "inspection" | "save" = "upload";
    try {
      await this.provider.upload(asset.cloudinaryPublicId, bytes);
      stage = "inspection";
      let received: Awaited<ReturnType<CloudinaryProvider["inspect"]>> | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { received = await this.provider.inspect(asset.cloudinaryPublicId); break; }
        catch (error) {
          const transient = (error instanceof ApiError && error.code === "UPLOAD_NOT_READY") ||
            (error instanceof Error && error.name === "TimeoutError");
          if (!transient || attempt === 2) throw error;
          await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }
      if (!received) throw new ApiError(503, "PROVIDER_UNAVAILABLE", "The uploaded photo could not be checked. Your current photo is unchanged.");
      const metadata = metadataSchema.parse(received.metadata);
      const verified = await decodeImage(received.bytes);
      if (metadata.public_id !== asset.cloudinaryPublicId || digest(received.bytes) !== asset.contentHash ||
        metadata.bytes !== verified.byteSize || metadata.width !== verified.width || metadata.height !== verified.height || metadata.format !== verified.format)
        throw new ApiError(422, "INVALID_IMAGE", "Profile image verification failed.");
      stage = "save";
      return await this.db.$transaction(async tx => {
        const user = await staff(tx, actor, token, () => new Date());
        precondition(meEtag(publicUser(user)), ifMatch);
        await tx.$queryRaw`SELECT id FROM "CloudinaryAsset" WHERE id = ${id}::uuid FOR UPDATE`;
        const pending = await tx.cloudinaryAsset.findUnique({ where: { id } });
        if (!pending || pending.lifecycle !== "UPLOADING") throw new ApiError(409, "ASSET_UNAVAILABLE", "Profile upload is no longer available.");
        await this.detach(tx, user.id);
        await tx.cloudinaryAsset.update({ where: { id }, data: { ...verified, profileForId: user.id, lifecycle: "READY", deliveryUrl: metadata.secure_url, uploadedAt: new Date(), verifiedAt: new Date(), deleteAfter: null } });
        const updated = await tx.user.update({ where: { id: user.id }, data: { photoUrl: metadata.secure_url, version: { increment: 1 } } });
        await this.audit(tx, user.id);
        return publicUser(updated);
      }, options);
    } catch (error) {
      console.error(JSON.stringify({ event: "profile_photo_failed", stage,
        category: error instanceof ApiError ? error.code : error instanceof Error && error.name === "ZodError" ? "INVALID_METADATA" : "UNEXPECTED" }));
      await this.db.cloudinaryAsset.updateMany({ where: { id, lifecycle: "UPLOADING" }, data: { lifecycle: "DELETE_PENDING", deleteAfter: new Date(),
        lastErrorCode: stage === "upload" ? "PROFILE_UPLOAD_FAILED" : stage === "inspection" ? "PROFILE_VERIFICATION_FAILED" : "PROFILE_SAVE_FAILED" } });
      if (error instanceof ApiError) throw error;
      throw new ApiError(503, stage === "save" ? "SERVICE_UNAVAILABLE" : "PROVIDER_UNAVAILABLE",
        stage === "upload" ? "The photo could not be uploaded. Your current photo is unchanged. Try again later."
          : stage === "inspection" ? "The uploaded photo could not be checked. Your current photo is unchanged. Try again later."
            : "The photo could not be saved. Your current photo is unchanged. Try again later.");
    }
  }
}
