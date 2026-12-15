import assert from "node:assert/strict";
import test from "node:test";
import { EmailDeliveryError, ResendInvitationMailer, sendTransactionalEmail } from "../src/auth/email.js";
import { renderEmail } from "../src/email/template.js";

const saved = {
  EMAIL_ENABLED: process.env.EMAIL_ENABLED, RESEND_API_KEY: process.env.RESEND_API_KEY,
  RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL, APP_ORIGIN: process.env.APP_ORIGIN,
  AUTH_ALLOW_LOCAL_HTTP: process.env.AUTH_ALLOW_LOCAL_HTTP,
};
const originalFetch = globalThis.fetch;
test.after(() => {
  globalThis.fetch = originalFetch;
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});

test("disabled delivery makes no provider request", async () => {
  process.env.EMAIL_ENABLED = "false";
  globalThis.fetch = async () => { throw new Error("Provider called while disabled"); };
  await assert.rejects(sendTransactionalEmail({ recipientEmail: "test@example.test", recipientName: "Test", subject: "Test",
    html: "<p>Test</p>", text: "Test", idempotencyKey: "test/disabled" }),
  error => error instanceof EmailDeliveryError && !error.uncertain);
});

test("account email uses trusted link, escaped template, text alternative and stable idempotency key", async () => {
  process.env.EMAIL_ENABLED = "true";
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "onboarding@resend.dev";
  process.env.APP_ORIGIN = "http://localhost:3000";
  process.env.AUTH_ALLOW_LOCAL_HTTP = "true";
  const keys: string[] = [];
  globalThis.fetch = async (_url, options) => {
    const headers = new Headers(options?.headers);
    keys.push(headers.get("Idempotency-Key") ?? "");
    const body = JSON.parse(String(options?.body));
    assert.equal(body.from, "Prime Haven Properties <onboarding@resend.dev>");
    assert(body.html.includes("&lt;script&gt;"));
    assert(!body.html.includes("<script>"));
    assert(body.text.includes("http://localhost:3000/activate?token=fictional-token"));
    return new Response(JSON.stringify({ id: "mock-id" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const email = { recipientName: "<script>", recipientEmail: "test@example.test", token: "fictional-token", expiresAt: new Date("2026-12-07T00:00:00Z") };
  await new ResendInvitationMailer().sendInvitation(email);
  await new ResendInvitationMailer().sendInvitation(email);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert(!keys[0]!.includes(email.token));
  const template = renderEmail({ eyebrow: "Test", title: "Test", paragraphs: ["<script>"], footer: "Concept project: listings are fictional" });
  assert(template.html.includes("&lt;script&gt;"));
  assert(template.text.includes("<script>"));
});

test("login and setting OTP emails render a prominent copyable six-digit code", async () => {
  process.env.EMAIL_ENABLED = "true";
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "onboarding@resend.dev";
  const bodies: Array<{ html: string; text: string }> = [];
  globalThis.fetch = async (_url, options) => {
    bodies.push(JSON.parse(String(options?.body)));
    return new Response(JSON.stringify({ id: "mock-id" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  for (const purpose of ["LOGIN", "SETTING"] as const) {
    await new ResendInvitationMailer().sendOtp({
      recipientName: "<Example Agent>",
      recipientEmail: "agent@example.test",
      code: "000042",
      challengeId: `challenge-${purpose}`,
      purpose,
    });
  }
  assert.equal(bodies.length, 2);
  for (const body of bodies) {
    assert.match(body.html, /<span style="[^"]*font-size:38px;[^"]*font-weight:700;letter-spacing:\.18em;[^"]*">000042<\/span>/);
    assert.match(body.html, /<td align="center" bgcolor="#f2f1ed"/);
    assert.match(body.html, /<meta name="viewport"/);
    assert.match(body.html, /@media\(max-width:620px\)/);
    assert.match(body.html, /five minutes/);
    assert.match(body.html, /Never share this code/);
    assert.match(body.html, /Concept project: listings are fictional/);
    assert.match(body.html, /Hello &lt;Example Agent&gt;/);
    assert(!body.html.includes("<Example Agent>"));
    assert(!body.html.includes("<img"));
    assert.match(body.text, /Enter this verification code to continue:\n\n000042\n\nThis code expires in five minutes/);
    assert.match(body.text, /Concept project: listings are fictional/);
  }
  const escaped = renderEmail({
    eyebrow: "Account security",
    title: "Your verification code",
    paragraphs: ["Hello"],
    verificationCode: "000<42",
    footer: "Concept project: listings are fictional",
  });
  assert(escaped.html.includes("000&lt;42"));
  assert(!escaped.html.includes("000<42"));
  assert(escaped.text.includes("000<42"));
});

test("definitive rejection and uncertain provider response remain distinct", async () => {
  const message = { recipientEmail: "test@example.test", recipientName: "Test", subject: "Test", html: "<p>Test</p>", text: "Test", idempotencyKey: "test/failure" };
  globalThis.fetch = async () => new Response(JSON.stringify({ name: "validation_error", message: "Rejected" }), { status: 422, headers: { "Content-Type": "application/json" } });
  await assert.rejects(sendTransactionalEmail(message), error => error instanceof EmailDeliveryError && !error.uncertain);
  globalThis.fetch = async () => new Response(JSON.stringify({ name: "internal_server_error", message: "Unavailable" }), { status: 503, headers: { "Content-Type": "application/json" } });
  await assert.rejects(sendTransactionalEmail(message), error => error instanceof EmailDeliveryError && error.uncertain);
  globalThis.fetch = async () => { throw new Error("Simulated network timeout"); };
  await assert.rejects(sendTransactionalEmail(message), error => error instanceof EmailDeliveryError && error.uncertain);
});
