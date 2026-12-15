import { createHash, randomUUID } from "node:crypto";
import { Resend } from "resend";
import { emailDeliveryEnabled } from "../config/environment.js";
import { renderEmail } from "../email/template.js";

export interface InvitationEmail {
  recipientName: string;
  recipientEmail: string;
  token: string;
  expiresAt: Date;
}

export interface InvitationMailer {
  sendInvitation(message: InvitationEmail): Promise<void>;
  sendPasswordReset(message: InvitationEmail): Promise<void>;
  sendOtp?(message: {
    recipientName: string;
    recipientEmail: string;
    code: string;
    challengeId: string;
    purpose: "LOGIN" | "SETTING";
  }): Promise<void>;
}

export class EmailDeliveryError extends Error {
  constructor(public uncertain: boolean) { super("Email delivery could not be confirmed."); }
}

export async function sendTransactionalEmail(message: {
  recipientEmail: string;
  recipientName: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}): Promise<void> {
  if (!emailDeliveryEnabled())
    throw new EmailDeliveryError(false);
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !fromEmail)
    throw new EmailDeliveryError(false);
  const fromName = process.env.RESEND_FROM_NAME ?? "Prime Haven Properties";
  const signal = AbortSignal.timeout(10_000);
  try {
    const { data, error } = await new Resend(apiKey).emails.send({
      from: `${fromName} <${fromEmail}>`, to: [message.recipientEmail], subject: message.subject,
      html: message.html, text: message.text,
    }, { idempotencyKey: message.idempotencyKey, signal });
    if (error) {
      const definitive = error.statusCode !== null && error.statusCode !== undefined
        ? error.statusCode < 500
        : ["validation_error", "invalid_api_key", "invalid_idempotency_key", "invalid_idempotent_request"].includes(error.name);
      throw new EmailDeliveryError(!definitive);
    }
    if (!data?.id)
      throw new EmailDeliveryError(true);
  } catch (error) {
    if (error instanceof EmailDeliveryError)
      throw error;
    throw new EmailDeliveryError(true);
  }
}

export class ResendInvitationMailer implements InvitationMailer {
  async sendOtp(message: {
    recipientName: string;
    recipientEmail: string;
    code: string;
    challengeId: string;
    purpose: "LOGIN" | "SETTING";
  }): Promise<void> {
    const content = renderEmail({
      eyebrow: "Account security", title: "Your verification code",
      paragraphs: [`Hello ${message.recipientName},`,
        "This code expires in five minutes.",
        "Never share this code. If you did not request it, ignore this email."],
      verificationCode: message.code,
      footer: "Concept project: listings are fictional"
    });
    await sendTransactionalEmail({
      recipientEmail: message.recipientEmail, recipientName: message.recipientName,
      subject: "Your Prime Haven verification code", ...content,
      idempotencyKey: `otp/${message.challengeId}/${randomUUID()}`
    });
  }

  async sendInvitation(message: InvitationEmail): Promise<void> { await this.sendAccountEmail(message, false); }

  async sendPasswordReset(message: InvitationEmail): Promise<void> { await this.sendAccountEmail(message, true); }

  private async sendAccountEmail(message: InvitationEmail, reset: boolean): Promise<void> {
    const appOrigin = process.env.APP_ORIGIN;
    if (!appOrigin)
      throw new Error("Account email is not configured.");
    const origin = new URL(appOrigin);
    if (origin.href !== `${origin.origin}/` || (origin.protocol !== "https:" &&
      !(origin.protocol === "http:" && process.env.AUTH_ALLOW_LOCAL_HTTP === "true" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)))) {
      throw new Error("Account link origin is invalid.");
    }
    const url = new URL(reset ? "/reset-password" : "/activate", origin);
    url.searchParams.set("token", message.token);
    const action = reset ? "Reset your password" : "Activate your account";
    const lifetime = reset ? "30 minutes" : "48 hours";
    const paragraphs = [`Hello ${message.recipientName},`, reset
      ? "We received a request to reset your Prime Haven password. If this was you, use the link below."
      : "An administrator invited you to the Prime Haven agent workspace. Use the link below to set your password.",
    `This single-use link expires in ${lifetime}. If you did not expect this email, you can ignore it.`];
    const content = renderEmail({
      eyebrow: reset ? "Password recovery" : "Agent invitation", title: action,
      paragraphs, action: { label: action, url: url.toString() }, footer: "Concept project: listings are fictional"
    });
    await sendTransactionalEmail({
      recipientEmail: message.recipientEmail, recipientName: message.recipientName,
      subject: reset ? "Reset your Prime Haven Properties password" : "Activate your Prime Haven Properties account",
      ...content, idempotencyKey: `${reset ? "reset" : "invitation"}/${createHash("sha256").update(message.token).digest("hex")}`
    });
  }
}
