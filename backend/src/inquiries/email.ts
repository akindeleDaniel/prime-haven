import { sendTransactionalEmail } from "../auth/email.js";
import { renderEmail } from "../email/template.js";
import type { Inquiry, NotificationRecipient } from "../generated/prisma/client.js";

export interface InquiryEmail {
  recipientEmail: string;
  recipientName: string;
  recipientKind: NotificationRecipient;
  inquiry: Inquiry;
  deliveryKey?: string;
}

export interface InquiryMailer {
  sendInquiry(message: InquiryEmail): Promise<void>;
}

export class ResendInquiryMailer implements InquiryMailer {
  async sendInquiry(message: InquiryEmail): Promise<void> {
    const row = message.inquiry;
    const visitor = message.recipientKind === "VISITOR";
    const paragraphs = visitor
      ? [`Hello ${message.recipientName},`, "We received your inquiry. The team will contact you using the details you provided.",
      ...(row.inquiryType === "VIEWING_REQUEST" ? ["Your viewing request is not a confirmed appointment. We will contact you about the preferred time."] : [])]
      : ["A new inquiry is ready for follow-up.", `Property reference: ${row.propertyReferenceSnapshot ?? "General contact"}`,
        `Name: ${row.name}\nPhone: ${row.phone}\nEmail: ${row.email}`, `Message: ${row.message}`,
        ...(row.inquiryType === "VIEWING_REQUEST" ? [`Preferred date: ${row.preferredViewingDate?.toISOString().slice(0, 10)}\nPreferred time: ${row.preferredViewingTimeSlot}`, "This is a request, not a confirmed appointment."] : [])];
    const content = renderEmail({
      eyebrow: visitor ? "Inquiry received" : "New inquiry", title: visitor ? "Thank you for getting in touch." : "A visitor has been in touch.",
      paragraphs, footer: "Concept project: listings are fictional"
    });
    await sendTransactionalEmail({
      recipientEmail: message.recipientEmail, recipientName: message.recipientName,
      subject: visitor ? "Your Prime Haven Properties inquiry" : "New Prime Haven Properties inquiry",
      ...content, idempotencyKey: `inquiry/${message.deliveryKey ?? `${row.id}/${message.recipientKind}`}`
    });
  }
}
