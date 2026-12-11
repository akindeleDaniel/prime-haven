import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderEmail } from "../src/email/template.js";

const directory = mkdtempSync(join(tmpdir(), "prime-haven-email-preview-"));

const examples = [
  {
    file: "agent-invitation.html",
    eyebrow: "Agent invitation",
    title: "Activate your account",
    paragraphs: ["Hello Example Agent,", "An administrator invited you to the Prime Haven agent workspace. Use the link below to set your password.", "This single-use link expires in 48 hours. If you did not expect this email, you can ignore it."],
    action: { label: "Activate your account", url: "https://example.invalid/activate?token=preview-only" },
  },
  {
    file: "password-reset.html",
    eyebrow: "Password recovery",
    title: "Reset your password",
    paragraphs: ["Hello Example Agent,", "We received a request to reset your Prime Haven password. If this was you, use the link below.", "This single-use link expires in 30 minutes. If you did not expect this email, you can ignore it."],
    action: { label: "Reset your password", url: "https://example.invalid/reset-password?token=preview-only" },
  },
  {
    file: "inquiry-received.html",
    eyebrow: "Inquiry received",
    title: "Thank you for getting in touch.",
    paragraphs: ["Hello Example Visitor,", "We received your inquiry. The team will contact you using the details you provided.", "Your viewing request is not a confirmed appointment. We will contact you about the preferred time."],
  },
];

for (const example of examples) {
  const { html } = renderEmail({ ...example, footer: "Concept project: listings are fictional" });
  writeFileSync(join(directory, example.file), html, "utf8");
}

console.log(`Open these local previews in a browser: ${directory}`);

for (const example of examples)
  console.log(`- ${example.file}`);
