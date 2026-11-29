import { escapeHtml, sendZeptoEmail } from "../auth/email.js";
import type { Inquiry, NotificationRecipient } from "../generated/prisma/client.js";
export interface InquiryEmail {
  recipientEmail: string;
  recipientName: string;
  recipientKind: NotificationRecipient;
  inquiry: Inquiry;
}
export interface InquiryMailer { sendInquiry(message: InquiryEmail): Promise<void> }
export class ZeptoMailInquiryMailer implements InquiryMailer {
  async sendInquiry(message: InquiryEmail) {
    const row = message.inquiry;
    const text = message.recipientKind === "VISITOR"
      ? "Your inquiry has been received. The team will contact you. A viewing request is not a confirmed appointment."
      : [`New inquiry: ${row.id}`, `Property reference: ${row.propertyReferenceSnapshot ?? "General contact"}`,
        `Name: ${row.name}`, `Phone: ${row.phone}`, `Email: ${row.email}`, `Message: ${row.message}`,
        ...(row.inquiryType === "VIEWING_REQUEST" ? [`Preferred date: ${row.preferredViewingDate?.toISOString().slice(0, 10)}`, `Preferred time: ${row.preferredViewingTimeSlot}`, "This is a request, not a confirmed appointment."] : [])].join("\n");
    const textbody = text + "\n\nConcept project: listings are fictional";
    await sendZeptoEmail({ recipientEmail: message.recipientEmail, recipientName: message.recipientName,
      subject: message.recipientKind === "VISITOR" ? "Your Prime Haven Properties inquiry" : "New Prime Haven Properties inquiry",
      textbody, htmlbody: `<p>${escapeHtml(textbody).replace(/\n/g, "<br>")}</p>` });
  }
}
