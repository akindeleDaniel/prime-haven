import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { CurrentUser } from "../auth/service.js";
import { email, parseInput } from "../auth/validation.js";
import { EmailDeliveryError } from "../auth/email.js";
import { ApiError } from "../http/errors.js";
import { parseId } from "../properties/validation.js";
import { type InquiryMailer, type InquiryEmail } from "./email.js";
import { audit, ensurePrivateWritable, lockInquiry, notificationProjection, staff, transactionOptions } from "./persistence.js";
import { privacyDue, retrySchema } from "./validation.js";
import { registerAfterResponse } from "../serverless/after-response.js";
import { administratorRecipient } from "../admin/notification-email.js";

const RECOVERY_MS = 120000;

type Claim = {
  id: string;
  sendToken: string;
  inquiryId: string;
  message: InquiryEmail;
};

export class InquiryNotifications {
  private pending = new Set<Promise<void>>();

  constructor(private db: PrismaClient, private mailer: InquiryMailer, private clock = () => new Date()) { }

  async waitForDeliveries() { await Promise.all(this.pending); }

  private queue(work: () => Promise<void>) {
    // Register with the serverless response lifecycle so delivery survives the HTTP return.
    const task = Promise.resolve().then(work).catch(() => {
      console.warn(JSON.stringify({ event: "INQUIRY_DELIVERY_DEFERRED" }));
    });
    const tracked = task.finally(() => this.pending.delete(tracked));
    this.pending.add(tracked);
    return registerAfterResponse(tracked);
  }

  async enqueueInitial(inquiryId: string, notificationIds: string[]) {
    await Promise.all(notificationIds.map(id => this.queue(async () => {
      const prepared = await this.prepare(inquiryId, id);
      if (prepared.claim)
        await this.deliver(prepared.claim);
    })));
  }

  private async prepare(inquiryId: string, id: string, retry?: {
    actor: CurrentUser;
    token: string;
    acknowledge: boolean;
  }) {
    return this.db.$transaction(async (tx) => {
      if (retry)
        await staff(tx, retry.actor, retry.token, this.clock, true);
      const { row, ownerId } = await lockInquiry(tx, inquiryId, true);
      const now = this.clock();
      ensurePrivateWritable(row, now);
      await tx.$queryRaw`SELECT id FROM "InquiryNotification" WHERE id = ${id}::uuid FOR UPDATE`;
      const notification = await tx.inquiryNotification.findUnique({ where: { id } });
      if (!notification || notification.inquiryId !== inquiryId)
        throw new ApiError(404, "NOT_FOUND", "Notification not found.");
      if (retry) {
        if (notification.status === "SENDING")
          throw new ApiError(409, "SEND_IN_PROGRESS", "A notification send is already in progress.");
        if (!["FAILED", "UNKNOWN", "PENDING"].includes(notification.status) || (notification.status === "PENDING" && notification.createdAt.getTime() + RECOVERY_MS > now.getTime()))
          throw new ApiError(409, "INVALID_TRANSITION", "This notification cannot be retried.");
        if (notification.status === "UNKNOWN" && !retry.acknowledge)
          throw new ApiError(422, "VALIDATION_FAILED", "Acknowledge possible duplicate delivery before retrying.");
      } else if (notification.status !== "PENDING")
        return { claim: null, notification };
      let recipientEmail: string | null = null, recipientName = "Prime Haven Properties";
      if (notification.recipientKind === "VISITOR") {
        recipientEmail = row.email;
        recipientName = row.name ?? "Visitor";
      } else if (notification.recipientKind === "ADMINISTRATOR")
        recipientEmail = administratorRecipient((await tx.siteSettings.findUnique({
          where: { id: 1 }, select: { administratorNotificationEmail: true },
        }))?.administratorNotificationEmail);
      else if (ownerId) {
        const owner = await tx.user.findUnique({ where: { id: ownerId } });
        if (owner?.role === "AGENT" && owner.accountStatus === "ACTIVE" && owner.passwordHash && owner.passwordActivatedAt) {
          recipientEmail = owner.email;
          recipientName = owner.name;
        }
      }
      const sendToken = randomUUID();
      const valid = email.safeParse(recipientEmail);
      const updated = await tx.inquiryNotification.update({
        where: { id }, data: {
          status: valid.success ? "SENDING" : "FAILED", sendToken: valid.success ? sendToken : null,
          startedAt: now, sentAt: null, lastErrorCode: valid.success ? null : "RECIPIENT_UNAVAILABLE"
        }
      });
      if (retry)
        await audit(tx, row, retry.actor.id, "INQUIRY_NOTIFICATION_RETRIED");
      const claim: Claim | null = valid.success ? { id, sendToken, inquiryId, message: { recipientEmail: valid.data, recipientName, recipientKind: notification.recipientKind, inquiry: row, deliveryKey: sendToken } } : null;
      return { claim, notification: updated };
    }, transactionOptions);
  }

  private async deliver(claim: Claim) {
    // A queued claim may have been cancelled/deleted or reached retention before I/O starts.
    // Once the provider call starts it cannot be recalled; never hold database locks across it.
    const permitted = await this.db.$transaction(async (tx) => {
      let scope: Awaited<ReturnType<typeof lockInquiry>>;
      try {
        scope = await lockInquiry(tx, claim.inquiryId, true);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          return false;
        throw error;
      }
      const notification = await tx.inquiryNotification.findUnique({ where: { id: claim.id } });
      if (!notification || notification.status !== "SENDING" || notification.sendToken !== claim.sendToken)
        return false;
      if (privacyDue(scope.row, this.clock())) {
        await tx.inquiryNotification.update({ where: { id: claim.id }, data: { status: "CANCELLED", sendToken: null, startedAt: null, sentAt: null, lastErrorCode: null } });
        return false;
      }
      let recipient = scope.row.email;
      if (notification.recipientKind === "ADMINISTRATOR")
        recipient = administratorRecipient((await tx.siteSettings.findUnique({
          where: { id: 1 }, select: { administratorNotificationEmail: true },
        }))?.administratorNotificationEmail);
      else if (notification.recipientKind === "OWNING_AGENT") {
        const owner = scope.ownerId ? await tx.user.findUnique({ where: { id: scope.ownerId } }) : null;
        recipient = owner?.role === "AGENT" && owner.accountStatus === "ACTIVE" && owner.passwordActivatedAt && owner.passwordHash ? owner.email : null;
      }
      const currentRecipient = email.safeParse(recipient);
      if (!currentRecipient.success || currentRecipient.data !== claim.message.recipientEmail) {
        await tx.inquiryNotification.update({ where: { id: claim.id }, data: { status: "FAILED", sendToken: null, sentAt: null, lastErrorCode: "RECIPIENT_UNAVAILABLE" } });
        return false;
      }
      return true;
    }, transactionOptions);
    if (!permitted)
      return;
    // SENT records provider acceptance only; inbox delivery is not verified here.
    let status: "SENT" | "FAILED" | "UNKNOWN" = "SENT", errorCode: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.mailer.sendInquiry(claim.message), new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new EmailDeliveryError(true)), 11000);
      })]);
    } catch (error) {
      status = error instanceof EmailDeliveryError && error.uncertain ? "UNKNOWN" : "FAILED";
      errorCode = status === "UNKNOWN" ? "DELIVERY_UNCERTAIN" : "DELIVERY_FAILED";
    } finally {
      if (timer)
        clearTimeout(timer);
    }
    await this.db.$transaction(async (tx) => {
      let row;
      try {
        row = (await lockInquiry(tx, claim.inquiryId)).row;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          return;
        throw error;
      }
      const restricted = privacyDue(row, this.clock());
      await tx.inquiryNotification.updateMany({
        where: { id: claim.id, status: "SENDING", sendToken: claim.sendToken }, data: {
          status: restricted ? "CANCELLED" : status, sendToken: null, sentAt: !restricted && status === "SENT" ? this.clock() : null,
          lastErrorCode: restricted ? null : errorCode
        }
      });
    }, transactionOptions);
  }

  async list(actor: CurrentUser, token: string, inputId: unknown) {
    const id = parseId(inputId);
    return this.db.$transaction(async (tx) => {
      const now = this.clock();
      await staff(tx, actor, token, this.clock, true);
      await lockInquiry(tx, id);
      await tx.inquiryNotification.updateMany({
        where: { inquiryId: id, status: "SENDING", startedAt: { lte: new Date(now.getTime() - RECOVERY_MS) } },
        data: { status: "UNKNOWN", sendToken: null, lastErrorCode: "DELIVERY_UNCERTAIN" }
      });
      return (await tx.inquiryNotification.findMany({ where: { inquiryId: id }, orderBy: { recipientKind: "asc" }, take: 3 })).map(notificationProjection);
    }, transactionOptions);
  }

  async retry(actor: CurrentUser, token: string, inputId: unknown, inputNotificationId: unknown, input: unknown) {
    const id = parseId(inputId), notificationId = parseId(inputNotificationId), data = parseInput(retrySchema, input);
    await this.list(actor, token, id); // Persist bounded interrupted-send recovery before the acknowledgement check.
    const prepared = await this.prepare(id, notificationId, { actor, token, acknowledge: data.acknowledgePossibleDuplicate === true });
    if (prepared.claim) {
      const claim = prepared.claim;
      await this.queue(() => this.deliver(claim));
    }
    return notificationProjection(prepared.notification);
  }
}
