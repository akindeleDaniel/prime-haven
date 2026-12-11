import { ProfileService } from "../src/auth/profile.js";
import { initializeFictionalSettings } from "../src/admin/settings.js";
import { AdministrationService } from "../src/admin/service.js";
import "dotenv/config";
import { issueLocalAgentInvitation, localActivationOrigin } from "../scripts/lib/local-agent-invitation.js";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { readFile, access, cp, mkdtemp, symlink, unlink, rm } from "node:fs/promises";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import express from "express";
import { prisma, createDatabaseClient } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { AuthService, hashToken, IDLE_MS, ABSOLUTE_MS, revokeUserSessions } from "../src/auth/service.js";
import { hashPassword, verifyPassword } from "../src/auth/password.js";
import { parseInput, newPassword } from "../src/auth/validation.js";
import { ApiError, requestContext, errorHandler } from "../src/http/errors.js";
import { createApp } from "../src/app.js";
import { createRateLimiter, loginRateLimit, requireAuthentication, requireRoles, trustedTransport } from "../src/auth/middleware.js";
import { getEnvironment } from "../src/config/environment.js";
import { EmailDeliveryError, type InvitationEmail, ResendInvitationMailer } from "../src/auth/email.js";
import { InquiryService } from "../src/inquiries/service.js";
import { PublicDiscoveryService } from "../src/public/service.js";
import { PropertyService } from "../src/properties/service.js";
import { generatePropertySlug } from "../src/properties/identity.js";
import { contentSchema, normalizeContent, states } from "../src/properties/validation.js";
import sharp from "sharp";
import { ImageService } from "../src/images/service.js";
import { decodeImage } from "../src/images/validation.js";
import { MockCloudinary } from "./cloudinary.mock.js";
import { CloudinaryHttpProvider, CloudinaryUploadError } from "../src/images/cloudinary.js";
import { useOrdinaryAdministratorSessions } from "./test-environment.js";

const origin = "https://prime-haven.test";
const key = randomBytes(32).toString("hex");
const schema = `auth_test_${randomBytes(8).toString("hex")}`;
const password = `Test-${randomBytes(18).toString("hex")}`;
let time = Date.now();
let db: ReturnType<typeof createDatabaseClient>;
let service: AuthService;
let images: ImageService;
let inquiries: InquiryService;
let imageTime = Date.now();
const cloudinary = new MockCloudinary();
const originalCloudinaryEnvironment = { CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET };
let backend: Server;
let next: ChildProcess | undefined;
let api: string;
let bff: string;
let adminId: string;
let namespaceCreated = false;
const sentInvitationEmails: InvitationEmail[] = [];
const resetEmails: InvitationEmail[] = [];
const otpEmails: { code: string; challengeId: string; recipientEmail: string }[] = [];
let failResetEmail = false;
let failNextInvitationEmail = false;

const denied = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;
const restoreTestEnvironment = useOrdinaryAdministratorSessions();
async function loginSession(email: string, loginPassword: string, previousToken?: string) {
  const result = await service.login(email, loginPassword, previousToken);
  if ("token" in result) return result;
  throw new Error("Expected a session instead of an email verification challenge.");
}
async function listen(server: Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}
async function close(server?: Server) {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>(resolveClose => server.close(() => resolveClose()));
}
function apiFetch(path: string, options: RequestInit = {}) {
  return fetch(api + "/api/v1" + path, { ...options, headers: {
    "X-BFF-Key": key, "Origin": origin, "X-Prime-Haven-CSRF": "1", "Content-Type": "application/json",
    ...options.headers,
  } });
}

before(async () => {
  process.env.CLOUDINARY_CLOUD_NAME = "mock-cloud";
  process.env.CLOUDINARY_API_KEY = "123456789";
  process.env.CLOUDINARY_API_SECRET = "mock-only-signing-secret";
  const url = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  assert.match(schema, /^auth_test_[0-9a-f]{16}$/);
  // Create only a fresh random namespace; never reset/truncate public or pre-existing records.
  await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  namespaceCreated = true;
  url.searchParams.set("schema", schema);
  db = createDatabaseClient(url.toString());
  for (const migration of ["20261127010000_auth_foundation", "20261127020000_agent_invitations", "20261128010000_password_recovery", "20261128020000_property_drafts", "20261128030000_property_images", "20261128040000_property_moderation", "20261128050000_public_discovery", "20261129010000_inquiries", "20261129020000_administration", "20261129030000_inquiry_privacy", "20261130010000_backend_stabilization", "20261207010000_email_otp", "20261208010000_featured_property_count", "20261211010000_persistent_rate_limits"]) {
    const sql = await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8");
    for (const statement of sql.split(";").filter(part => part.trim())) await db.$executeRawUnsafe(statement);
  }
  service = new AuthService(db, () => new Date(time), { sendInvitation: async email => {
    sentInvitationEmails.push(email);
    if (failNextInvitationEmail) { failNextInvitationEmail = false; throw new Error("Mock delivery failure"); }
  }, sendOtp: async email => { otpEmails.push(email); }, sendPasswordReset: async email => {
    resetEmails.push(email);
    if (failResetEmail) throw new Error("Mock provider failure with sensitive data");
  } });
  const bootstrapResults = await Promise.allSettled(Array.from({ length: 2 }, () => service.bootstrap({ name: "Test Administrator", email: "admin@example.test", phone: "+2348000000001", password })));
  const created = bootstrapResults.filter(result => result.status === "fulfilled");
  assert.equal(created.length, 1, "Concurrent bootstrap must initialize only one administrator.");
  assert.equal(bootstrapResults.filter(result => result.status === "rejected").length, 1);
  assert(created[0].status === "fulfilled");
  adminId = created[0].value;
  images = new ImageService(db, cloudinary, key, () => new Date(imageTime));
  inquiries = new InquiryService(db, key, { sendInquiry: async () => {} }, () => new Date(time));
  backend = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, service, new PropertyService(db), images, new PublicDiscoveryService(db), inquiries, new AdministrationService(db, () => new Date(time)), new ProfileService(db, cloudinary), createRateLimiter(db, key)));
  api = await listen(backend);
}, { timeout: 30_000 });

after(async () => {
  try {
    await service?.waitForResetDeliveries();
    await inquiries?.notifications.waitForDeliveries();
    if (next && next.exitCode === null && next.signalCode === null) { const exited = once(next, "exit"); next.kill(); await exited; }
    await close(backend);
    if (db) await db.$disconnect();
    if (namespaceCreated && /^auth_test_[0-9a-f]{16}$/.test(schema)) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await prisma.$disconnect();
  } finally {
    restoreTestEnvironment();
    for (const [name, value] of Object.entries(originalCloudinaryEnvironment)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test("bootstrap is one-time and cannot replace any existing administrator", async () => {
  await assert.rejects(service.bootstrap({ name: "Replacement", email: "other@example.test", phone: "+2348000000002", password }), denied(409));
  assert.equal(await db.user.count({ where: { role: "ADMINISTRATOR" } }), 1);
  const user = await db.user.findUniqueOrThrow({ where: { id: adminId } });
  assert.notEqual(user.passwordHash, password);
  assert.match(user.passwordHash!, /^\$2[aby]\$12\$/);
});

test("migration/bootstrap guards refuse remote, production-named and redirected database targets", async () => {
  for (const connection of ["postgresql://example.test/prime_haven_dev", "postgresql://localhost/prime_haven_prod", "postgresql://localhost/prime_haven_dev?host=example.test"]) {
    await assert.rejects(confirmLocalDevelopmentDatabase(db, connection));
  }
});

test("authentication configuration refuses weak keys and non-loopback HTTP", () => {
  const oldOrigin = process.env.APP_ORIGIN;
  const oldKey = process.env.BFF_SHARED_SECRET;
  const oldAllow = process.env.AUTH_ALLOW_LOCAL_HTTP;
  try {
    process.env.APP_ORIGIN = "http://example.test";
    process.env.BFF_SHARED_SECRET = key;
    process.env.AUTH_ALLOW_LOCAL_HTTP = "true";
    assert.throws(getEnvironment);
    process.env.APP_ORIGIN = origin;
    process.env.BFF_SHARED_SECRET = "short";
    assert.throws(getEnvironment);
  } finally {
    for (const [name, value] of Object.entries({ APP_ORIGIN: oldOrigin, BFF_SHARED_SECRET: oldKey, AUTH_ALLOW_LOCAL_HTTP: oldAllow })) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test("email configuration requires an explicit flag and production credentials when enabled", () => {
  const saved = { APP_ORIGIN: process.env.APP_ORIGIN, BFF_SHARED_SECRET: process.env.BFF_SHARED_SECRET, NODE_ENV: process.env.NODE_ENV,
    EMAIL_ENABLED: process.env.EMAIL_ENABLED, RESEND_API_KEY: process.env.RESEND_API_KEY, RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL };
  try {
    process.env.APP_ORIGIN = origin;
    process.env.BFF_SHARED_SECRET = key;
    process.env.NODE_ENV = "production";
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    process.env.EMAIL_ENABLED = "false";
    assert.doesNotThrow(getEnvironment);
    process.env.EMAIL_ENABLED = "true";
    assert.throws(getEnvironment, /Enabled email requires Resend credentials/);
    process.env.RESEND_API_KEY = "mock-only-token";
    process.env.RESEND_FROM_EMAIL = "sender@example.test";
    assert.doesNotThrow(getEnvironment);
    process.env.EMAIL_ENABLED = "invalid";
    assert.throws(getEnvironment, /EMAIL_ENABLED must be true or false/);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test("OTP rollout configuration requires explicit verified delivery and a separate secret", () => {
  const names = ["APP_ORIGIN", "BFF_SHARED_SECRET", "EMAIL_ENABLED", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "OTP_ADMIN_ENFORCED", "OTP_EMAIL_READY", "OTP_HMAC_SECRET"] as const;
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    process.env.APP_ORIGIN = origin;
    process.env.BFF_SHARED_SECRET = key;
    process.env.EMAIL_ENABLED = "true";
    process.env.RESEND_API_KEY = "mock-only-token";
    process.env.RESEND_FROM_EMAIL = "sender@example.test";
    process.env.OTP_ADMIN_ENFORCED = "true";
    process.env.OTP_HMAC_SECRET = randomBytes(32).toString("hex");
    process.env.OTP_EMAIL_READY = "false";
    assert.throws(getEnvironment);
    process.env.OTP_EMAIL_READY = "true";
    assert.equal(getEnvironment().appOrigin, origin);
    process.env.OTP_HMAC_SECRET = key;
    assert.throws(getEnvironment);
  } finally {
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
});

test("bcrypt salts differ; 72-byte limit rejects Unicode truncation and weak passwords", async () => {
  const hash = await hashPassword(password);
  const user = await db.user.findUniqueOrThrow({ where: { id: adminId } });
  assert.notEqual(hash, user.passwordHash);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("wrong-password", hash), false);
  assert.throws(() => parseInput(newPassword, "🦉".repeat(19)), denied(422));
  assert.throws(() => parseInput(newPassword, "short"), denied(422));
});

test("login/me/logout use a hashed opaque token and only safe response fields", async () => {
  const response = await apiFetch("/auth/sign-in", { method: "POST", body: JSON.stringify({ email: " ADMIN@example.test ", password }) });
  assert.equal(response.status, 200);
  const token = response.headers.get("X-Session-Token")!;
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(response.headers.get("Set-Cookie"), null);
  const body = await response.json();
  assert.deepEqual(Object.keys(body.data).sort(), ["id","role","name","email","phone","photoUrl","biography"].sort());
  assert(!JSON.stringify(body).includes(token));
  const session = await db.session.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
  assert.notEqual(session.tokenHash, token);
  assert.equal(session.absoluteExpiresAt.getTime() - session.createdAt.getTime(), ABSOLUTE_MS);
  const me = await apiFetch("/me", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(me.status, 200);
  assert.match(me.headers.get("Cache-Control")!, /no-store/);
  assert(me.headers.get("ETag"));
  assert.equal((await apiFetch("/auth/sign-out", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: "{}" })).status, 204);
  assert.equal((await apiFetch("/me", { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  assert.equal((await apiFetch("/auth/sign-out", { method: "POST", body: "{}" })).status, 204);
  const events = await db.auditLog.findMany({ where: { affectedUserId: adminId, action: { in: ["SIGN_IN_SUCCEEDED", "SIGNED_OUT"] } } });
  assert(events.some(event => event.action === "SIGN_IN_SUCCEEDED")); assert(events.some(event => event.action === "SIGNED_OUT"));
  assert(!JSON.stringify(events).includes(token)); assert(!JSON.stringify(events).includes("admin@example.test"));
});

test("five concurrent failures persist a 15-minute lock; expiry resets failures", async () => {
  const responses = await Promise.all(Array.from({ length: 5 }, () => service.login("admin@example.test", "incorrect-password").catch(error => error)));
  assert(responses.every(response => response instanceof ApiError && response.status === 401));
  const locked = await db.user.findUniqueOrThrow({ where: { id: adminId } });
  assert.equal(locked.failedLoginCount, 5);
  assert.equal(locked.lockoutUntil!.getTime(), time + 15 * 60_000);
  await assert.rejects(service.login("admin@example.test", password), denied(401));
  time += 15 * 60_000;
  await loginSession("admin@example.test", password);
  const unlocked = await db.user.findUniqueOrThrow({ where: { id: adminId } });
  assert.equal(unlocked.failedLoginCount, 0);
  assert.equal(unlocked.lockoutUntil, null);
});

test("12-hour idle expiry and seven-day absolute expiry cannot be revived", async () => {
  const [zone] = await db.$queryRaw<{ zone: string }[]>`SELECT current_setting('TimeZone') AS zone`;
  assert.equal(zone.zone, "UTC");
  const first = await loginSession("admin@example.test", password);
  time += IDLE_MS;
  await assert.rejects(service.authenticate(first.token), denied(401));
  const active = await loginSession("admin@example.test", password);
  const start = time;
  for (let step = 1; step <= 15; step++) { time = start + step * 11 * 60 * 60_000; await service.authenticate(active.token); }
  const session = await db.session.findUniqueOrThrow({ where: { tokenHash: hashToken(active.token) } });
  assert.equal(session.absoluteExpiresAt.getTime(), start + ABSOLUTE_MS);
  assert.equal(session.idleExpiresAt.getTime(), start + ABSOLUTE_MS);
  time = start + ABSOLUTE_MS;
  await assert.rejects(service.authenticate(active.token), denied(401));
});

test("logout racing activity cannot resurrect a session; successful login rotates the current token", async () => {
  const session = await loginSession("admin@example.test", password);
  await Promise.allSettled([service.authenticate(session.token), service.logout(session.token), service.authenticate(session.token)]);
  await assert.rejects(service.authenticate(session.token), denied(401));
  const old = await loginSession("admin@example.test", password);
  const fresh = await loginSession("admin@example.test", password, old.token);
  assert.notEqual(old.token, fresh.token);
  await assert.rejects(service.authenticate(old.token), denied(401));
});

test("email OTP gates administrator sessions and agent opt-in, resends and replay", async () => {
  const saved = { EMAIL_ENABLED: process.env.EMAIL_ENABLED, OTP_HMAC_SECRET: process.env.OTP_HMAC_SECRET, OTP_ADMIN_ENFORCED: process.env.OTP_ADMIN_ENFORCED };
  try {
    process.env.EMAIL_ENABLED = "true";
    process.env.OTP_HMAC_SECRET = randomBytes(32).toString("hex");
    process.env.OTP_ADMIN_ENFORCED = "false";
    const oldAdmin = await loginSession("admin@example.test", password);
    assert(oldAdmin.challenge !== true);
    const agent = await db.user.create({ data: { name: "OTP Agent", email: "otp-agent@example.test", phone: "+2348000000099", role: "AGENT",
      passwordHash: await hashPassword(password), passwordActivatedAt: new Date(time) } });
    const original = await loginSession(agent.email, password);
    assert(original.challenge !== true);
    const setting = await service.requestOtpSetting(original.token, true, password);
    const settingCode = otpEmails.at(-1)!.code;
    await assert.rejects(service.verifyOtp(setting.challengeToken, settingCode === "999999" ? "888888" : "999999", original.token), denied(422));
    assert.deepEqual(await service.verifyOtp(setting.challengeToken, settingCode, original.token), { setting: true, enabled: true });
    await assert.rejects(service.authenticate(original.token), denied(401));
    const start = await service.login(agent.email, password);
    assert(start.challenge === true);
    const oldCode = otpEmails.at(-1)!.code;
    const stored = await db.emailOtpChallenge.findUniqueOrThrow({ where: { tokenHash: hashToken(start.challengeToken) } });
    assert.notEqual(stored.codeHash, oldCode);
    assert(!JSON.stringify(stored).includes(oldCode));
    await assert.rejects(service.verifyOtp(start.challengeToken, oldCode === "999999" ? "888888" : "999999"), denied(422));
    await assert.rejects(service.resendOtp(start.challengeToken), denied(429));
    time += 60_000;
    await service.resendOtp(start.challengeToken);
    assert.notEqual(otpEmails.at(-1)!.code, oldCode);
    await assert.rejects(service.verifyOtp(start.challengeToken, oldCode), denied(422));
    time += 60_000;
    await service.resendOtp(start.challengeToken);
    time += 60_000;
    await service.resendOtp(start.challengeToken);
    time += 60_000;
    await assert.rejects(service.resendOtp(start.challengeToken), denied(429));
    const code = otpEmails.at(-1)!.code;
    const concurrent = await Promise.allSettled([service.verifyOtp(start.challengeToken, code), service.verifyOtp(start.challengeToken, code)]);
    assert.equal(concurrent.filter(item => item.status === "fulfilled").length, 1);
    assert.equal(concurrent.filter(item => item.status === "rejected").length, 1);
    const verified = concurrent.find(item => item.status === "fulfilled")!.value;
    assert("token" in verified);
    assert.equal((await service.authenticate(verified.token)).id, agent.id);
    await assert.rejects(service.verifyOtp(start.challengeToken, code), denied(401));
    process.env.OTP_ADMIN_ENFORCED = "true";
    await assert.rejects(service.authenticate(oldAdmin.token), denied(401));
    assert.equal((await apiFetch("/me", { headers: { Authorization: `Bearer ${oldAdmin.token}` } })).status, 401);
    const adminStart = await service.login("admin@example.test", password);
    assert(adminStart.challenge === true);
    const adminCode = otpEmails.at(-1)!.code;
    const adminVerified = await service.verifyOtp(adminStart.challengeToken, adminCode);
    assert("token" in adminVerified);
    assert.equal((await service.authenticate(adminVerified.token)).role, "ADMINISTRATOR");
    const failing = new AuthService(db, () => new Date(time), { sendInvitation: async () => {}, sendPasswordReset: async () => {},
      sendOtp: async () => { throw new Error("Mock delivery failure"); } });
    await assert.rejects(failing.login("admin@example.test", password), denied(503));
    const failedDelivery = await db.emailOtpChallenge.findFirstOrThrow({ where: { userId: adminId, revokedAt: { not: null } }, orderBy: { createdAt: "desc" } });
    assert(failedDelivery.revokedAt);
    const httpStart = await apiFetch("/auth/sign-in", { method: "POST", body: JSON.stringify({ email: agent.email, password }) });
    assert.equal(httpStart.status, 202);
    const httpChallenge = httpStart.headers.get("X-OTP-Challenge")!;
    const httpBody = await httpStart.text();
    assert(!httpBody.includes(otpEmails.at(-1)!.code));
    assert(!httpBody.includes(httpChallenge));
    const httpVerified = await apiFetch("/auth/otp-verifications", { method: "POST", headers: { "X-OTP-Challenge": httpChallenge },
      body: JSON.stringify({ code: otpEmails.at(-1)!.code }) });
    assert.equal(httpVerified.status, 200);
    const attempts = await service.login(agent.email, password);
    assert(attempts.challenge === true);
    const wrong = otpEmails.at(-1)!.code === "999999" ? "888888" : "999999";
    for (let index = 0; index < 5; index++) await assert.rejects(service.verifyOtp(attempts.challengeToken, wrong), denied(422));
    await assert.rejects(service.verifyOtp(attempts.challengeToken, otpEmails.at(-1)!.code), denied(401));
    await assert.rejects(service.resendOtp(attempts.challengeToken), denied(401));
    const expiring = await service.login(agent.email, password);
    assert(expiring.challenge === true);
    time += 5 * 60_000;
    await assert.rejects(service.verifyOtp(expiring.challengeToken, otpEmails.at(-1)!.code), denied(401));
    time += 5 * 60_000;
    await assert.rejects(service.resendOtp(expiring.challengeToken), denied(401));
    const beforeReset = await service.login(agent.email, password);
    assert(beforeReset.challenge === true);
    await service.requestPasswordReset({ email: agent.email });
    await service.waitForResetDeliveries();
    const resetToken = resetEmails.at(-1)!.token;
    await service.resetPassword({ token: resetToken, newPassword: password + "new" });
    await assert.rejects(service.verifyOtp(beforeReset.challengeToken, otpEmails.at(-1)!.code), denied(401));
    const afterReset = await service.login(agent.email, password + "new");
    assert(afterReset.challenge === true);
    await db.user.update({ where: { id: agent.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(time) } });
    await assert.rejects(service.verifyOtp(afterReset.challengeToken, otpEmails.at(-1)!.code), denied(401));
  } finally {
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
});

test("current role, activation and account status are authoritative; revoked sessions remain revoked", async () => {
  const user = await db.user.create({ data: { name: "Agent", email: "agent@example.test", phone: "+2348000000003", role: "AGENT",
    passwordHash: await hashPassword(password), passwordActivatedAt: new Date(time) } });
  const session = await loginSession(user.email, password);
  assert.equal((await service.authenticate(session.token)).role, "AGENT");
  await db.user.update({ where: { id: user.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(time) } });
  await assert.rejects(service.authenticate(session.token), denied(401));
  await assert.rejects(service.login(user.email, password), denied(401));
  await db.user.update({ where: { id: user.id }, data: { accountStatus: "ACTIVE", deactivatedAt: null } });
  await assert.rejects(service.authenticate(session.token), denied(401));
  const active = await loginSession(user.email, password);
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
    await revokeUserSessions(tx, user.id, new Date(time));
  });
  await assert.rejects(service.authenticate(active.token), denied(401));
  await db.user.create({ data: { name: "Not activated", email: "inactive@example.test", phone: "+2348000000004", role: "AGENT" } });
  await assert.rejects(service.login("inactive@example.test", password), denied(401));
  await assert.rejects(service.login("unknown@example.test", password), denied(401));
});

test("database constraints protect normalized email, activation pairs, hashes and restrictive session relationships", async () => {
  await assert.rejects(db.user.create({ data: { name: "Invalid", email: "UPPER@example.test", phone: "+2348000000005", role: "AGENT" } }));
  await assert.rejects(db.user.create({ data: { name: "Invalid", email: "pair@example.test", phone: "+2348000000005", role: "AGENT", passwordHash: "hash" } }));
  await assert.rejects(db.session.create({ data: { userId: adminId, tokenHash: "raw-token", lastActivityAt: new Date(time), idleExpiresAt: new Date(time+IDLE_MS), absoluteExpiresAt: new Date(time+ABSOLUTE_MS) } }));
  await assert.rejects(db.user.delete({ where: { id: adminId } }));
});

test("only Administrators can create an unactivated agent; duplicate emails are rejected", async () => {
  const noSession = await apiFetch("/admin/agents", { method: "POST", body: JSON.stringify({ name: "Invited Agent", email: "invited@example.test", phone: "+2348000000010" }) });
  assert.equal(noSession.status, 401);
  const agentActor = await db.user.create({ data: { name: "Agent Actor", email: "actor@example.test", phone: "+2348000000011", role: "AGENT", passwordHash: await hashPassword(password), passwordActivatedAt: new Date(time) } });
  const agentSession = await loginSession(agentActor.email, password);
  assert.equal((await apiFetch(`/admin/agents/${agentActor.id}/invitations`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await apiFetch(`/admin/agents/${agentActor.id}/invitations`, { method: "POST", headers: { Authorization: `Bearer ${agentSession.token}` }, body: "{}" })).status, 403);
  const deniedCreate = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${agentSession.token}` }, body: JSON.stringify({ name: "Invited Agent", email: "invited@example.test", phone: "+2348000000010" }) });
  assert.equal(deniedCreate.status, 403);
  const adminSession = await loginSession("admin@example.test", password);
  const response = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}` }, body: JSON.stringify({ name: "Invited Agent", email: " INVITED@example.test ", phone: "+2348000000010" }) });
  assert.equal(response.status, 201);
  const result = await response.json();
  const agent = result.data.agent;
  assert.equal(result.data.invitationDelivery, "SENT");
  assert.equal(agent.accountStatus, "ACTIVE");
  assert.equal(agent.passwordActivatedAt, null);
  assert(!JSON.stringify(result).includes(sentInvitationEmails.at(-1)!.token));
  const user = await db.user.findUniqueOrThrow({ where: { id: agent.id } });
  assert.equal(user.role, "AGENT");
  assert.equal(user.passwordHash, null);
  await assert.rejects(service.login(user.email, password), denied(401));
  const sent = sentInvitationEmails.at(-1)!;
  const stored = await db.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(sent.token) } });
  assert.notEqual(stored.tokenHash, sent.token);
  assert.equal(stored.expiresAt.getTime() - stored.createdAt.getTime(), 48 * 60 * 60 * 1000);
  assert.equal(await db.auditLog.count({ where: { affectedUserId: user.id, action: "AGENT_CREATED" } }), 1);
  assert.equal(await db.auditLog.count({ where: { affectedUserId: user.id, action: "INVITATION_ISSUED" } }), 1);
  const duplicate = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}` }, body: JSON.stringify({ name: "Duplicate", email: "invited@example.test", phone: "+2348000000012" }) });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error.code, "EMAIL_IN_USE");
});

test("resending revokes prior invitation and acceptance activates exactly once", async () => {
  const adminSession = await loginSession("admin@example.test", password);
  const created = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}` }, body: JSON.stringify({ name: "Activation Agent", email: "activation@example.test", phone: "+2348000000013" }) });
  const firstAgent = (await created.json()).data.agent;
  const firstEmail = sentInvitationEmails.at(-1)!;
  const firstRow = await db.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(firstEmail.token) } });
  const resent = await apiFetch(`/admin/agents/${firstAgent.id}/invitations`, { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}`, "If-Match": firstAgent.etag }, body: "{}" });
  assert.equal(resent.status, 202);
  const secondEmail = sentInvitationEmails.at(-1)!;
  assert.notEqual(firstEmail.token, secondEmail.token);
  assert((await db.invitation.findUniqueOrThrow({ where: { id: firstRow.id } })).revokedAt);
  await assert.rejects(service.acceptInvitation({ token: firstEmail.token, password }), denied(422));
  const attempts = await Promise.allSettled([service.acceptInvitation({ token: secondEmail.token, password }), service.acceptInvitation({ token: secondEmail.token, password })]);
  assert.equal(attempts.filter(attempt => attempt.status === "fulfilled").length, 1);
  assert.equal(attempts.filter(attempt => attempt.status === "rejected").length, 1);
  const replay = await apiFetch("/auth/invitation-acceptances", { method: "POST", body: JSON.stringify({ token: secondEmail.token, password }) });
  assert.equal(replay.status, 422);
  const acceptedUser = await db.user.findUniqueOrThrow({ where: { id: firstAgent.id } });
  assert.equal(acceptedUser.role, "AGENT");
  assert(acceptedUser.passwordHash);
  assert(acceptedUser.passwordActivatedAt);
  assert.equal(await db.auditLog.count({ where: { affectedUserId: firstAgent.id, action: "PASSWORD_ACTIVATED" } }), 1);
  assert.equal((await loginSession(acceptedUser.email, password)).user.id, acceptedUser.id);
  await assert.rejects(service.resendAgentInvitation(adminSession.user.id, firstAgent.id, undefined, adminSession.token), denied(409));
});

test("expired or deactivated invitations cannot activate an account", async () => {
  const start = time;
  try {
    const adminSession = await loginSession("admin@example.test", password);
    const response = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}` }, body: JSON.stringify({ name: "Expired Agent", email: "expired@example.test", phone: "+2348000000014" }) });
    assert.equal(response.status, 201);
    const expiredToken = sentInvitationEmails.at(-1)!.token;
    time += 48 * 60 * 60 * 1000;
    await assert.rejects(service.acceptInvitation({ token: expiredToken, password }), denied(422));
    time = start;
    const second = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}` }, body: JSON.stringify({ name: "Deactivated Agent", email: "deactivated@example.test", phone: "+2348000000015" }) });
    const deactivated = (await second.json()).data.agent;
    const deactivatedToken = sentInvitationEmails.at(-1)!.token;
    await db.user.update({ where: { id: deactivated.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(time) } });
    await assert.rejects(service.acceptInvitation({ token: deactivatedToken, password }), denied(422));
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: deactivated.id } })).passwordHash, null);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: deactivated.id } })).accountStatus, "DEACTIVATED");
  } finally { time = start; }
});

test("email failure preserves an unactivated account and records delivery failure", async () => {
  failNextInvitationEmail = true;
  const adminSession = await loginSession("admin@example.test", password);
  const response = await apiFetch("/admin/agents", { method: "POST", headers: { Authorization: `Bearer ${adminSession.token}` }, body: JSON.stringify({ name: "Mail Failure", email: "mail-failure@example.test", phone: "+2348000000016" }) });
  assert.equal(response.status, 201);
  const data = (await response.json()).data;
  assert.equal(data.invitationDelivery, "FAILED");
  assert.equal(data.agent.invitation.status, "PENDING");
  const user = await db.user.findUniqueOrThrow({ where: { id: data.agent.id } });
  assert.equal(user.passwordHash, null);
  assert.equal(user.passwordActivatedAt, null);
  const invitation = await db.invitation.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(invitation.deliveryStatus, "FAILED");
});

test("disabled email leaves invitations failed and does not request reset delivery", async () => {
  const originalFetch = globalThis.fetch, previous = process.env.EMAIL_ENABLED;
  let requests = 0;
  try {
    process.env.EMAIL_ENABLED = "false";
    globalThis.fetch = async () => { requests++; throw new Error("Provider HTTP must be disabled"); };
    const adminSession = await loginSession("admin@example.test", password);
    const realMailerService = new AuthService(db, () => new Date(time));
    const result = await realMailerService.createAgent(adminSession.user.id,
      { name: "Paused Mail Agent", email: "paused-mail-agent@example.test", phone: "+2348000000098" }, adminSession.token);
    assert.equal(result.invitationDelivery, "FAILED");
    assert.equal(result.agent.invitation.status, "PENDING");
    const user = await db.user.findUniqueOrThrow({ where: { id: result.agent.id } });
    assert.equal(user.passwordHash, null);
    assert.equal(user.passwordActivatedAt, null);
    assert.equal((await db.invitation.findFirstOrThrow({ where: { userId: user.id } })).deliveryStatus, "FAILED");
    await assert.rejects(new ResendInvitationMailer().sendPasswordReset({ recipientName: "Test", recipientEmail: "recipient@example.test",
      token: "fictional-test-token", expiresAt: new Date(time + 30 * 60_000) }),
    error => error instanceof EmailDeliveryError && !error.uncertain);
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.EMAIL_ENABLED; else process.env.EMAIL_ENABLED = previous;
  }
});

test("Express rejects hostile origin/transport, unexpected keys, malformed JSON/query and oversized bodies", async () => {
  assert.equal((await fetch(api + "/api/v1/me")).status, 403);
  const invalidHeaders: Record<string, string>[] = [{ Origin: "https://evil.test" }, { "X-Prime-Haven-CSRF": "" }, { "Content-Type": "text/plain" }];
  for (const headers of invalidHeaders) {
    const response = await apiFetch("/auth/sign-in", { method: "POST", headers, body: "{}" });
    assert([403, 415].includes(response.status));
  }
  for (const body of ['{"email":"a@b.test","password":"test-password","role":"ADMINISTRATOR"}', '{"$x":{}}', '{"a.b":1}', '{']) {
    const response = await apiFetch("/auth/sign-in", { method: "POST", body });
    assert.equal(response.status, 400);
    const error = await response.json();
    assert.deepEqual(Object.keys(error.error).sort(), ["status","code","message","fields","requestId"].sort());
    assert(!JSON.stringify(error).includes("test-password"));
  }
  assert.equal((await apiFetch("/me?role=ADMINISTRATOR")).status, 400);
  const encodingHeaders: Record<string, string>[] = [{"Content-Type":"application/json;charset=iso-8859-1"}, {"Content-Encoding":"unsupported"}];
  for (const headers of encodingHeaders)
    assert.equal((await apiFetch("/auth/sign-in", {method:"POST",headers,body:"{}"})).status,415);
  assert.equal((await apiFetch("/auth/sign-in", { method: "POST", body: JSON.stringify({ padding: "x".repeat(9000) }) })).status, 413);
});

async function recoveryUser(email: string) {
  return db.user.create({ data: { name: "Recovery Test", email, phone: "+2348000000050", role: "AGENT",
    passwordHash: await hashPassword(password), passwordActivatedAt: new Date(time) } });
}

test("recovery returns equivalent responses for unknown, deactivated, unactivated and eligible accounts; mail failure stays generic", async () => {
  const user = await recoveryUser("recovery-generic@example.test");
  const deactivated = await recoveryUser("recovery-disabled@example.test");
  await db.user.update({ where: { id: deactivated.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(time) } });
  const beforeCount = resetEmails.length;
  for (const email of ["unknown-reset@example.test", deactivated.email, "inactive@example.test", user.email]) {
    const response = await apiFetch("/auth/password-reset-requests", { method: "POST", body: JSON.stringify({ email }) });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { data: { message: "If eligible, password reset instructions will be sent." } });
    assert.equal(response.headers.get("X-Session-Token"), null);
  }
  await service.waitForResetDeliveries();
  assert.equal(resetEmails.length, beforeCount + 1);
  assert.equal(await db.passwordResetToken.count({ where: { userId: deactivated.id } }), 0);
  const row = await db.passwordResetToken.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(row.tokenHash, hashToken(resetEmails.at(-1)!.token));
  assert.equal(row.expiresAt.getTime() - row.createdAt.getTime(), 30 * 60_000);
  const failureUser = await recoveryUser("recovery-email-failure@example.test");
  failResetEmail = true;
  try {
    const response = await apiFetch("/auth/password-reset-requests", { method: "POST", body: JSON.stringify({ email: failureUser.email }) });
    assert.equal(response.status, 202);
    await service.waitForResetDeliveries();
  } finally { failResetEmail = false; }
  assert(await db.passwordResetToken.findFirst({ where: { userId: failureUser.id } }));
});

test("reset cooldown persists, replacement invalidates old links, concurrent consumption succeeds once and revokes all sessions", async () => {
  const user = await recoveryUser("recovery-success@example.test");
  const firstSession = await loginSession(user.email, password);
  const secondSession = await loginSession(user.email, password);
  await service.requestPasswordReset({ email: user.email });
  await service.waitForResetDeliveries();
  const firstToken = resetEmails.at(-1)!.token;
  const count = resetEmails.length;
  await service.requestPasswordReset({ email: user.email });
  await service.waitForResetDeliveries();
  assert.equal(resetEmails.length, count);
  time += 60_000;
  await service.requestPasswordReset({ email: user.email });
  await service.waitForResetDeliveries();
  const token = resetEmails.at(-1)!.token;
  assert.notEqual(token, firstToken);
  await assert.rejects(service.resetPassword({ token: firstToken, newPassword: password + "x" }), denied(422));
  const attempts = await Promise.allSettled([service.resetPassword({ token, newPassword: password + "x" }), service.resetPassword({ token, newPassword: password + "x" })]);
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(attempts.filter(result => result.status === "rejected").length, 1);
  await assert.rejects(service.resetPassword({ token, newPassword: password }), denied(422));
  for (const session of [firstSession, secondSession]) await assert.rejects(service.authenticate(session.token), denied(401));
  await assert.rejects(service.login(user.email, password), denied(401));
  assert.equal((await loginSession(user.email, password + "x")).user.id, user.id);
  assert.equal(await db.auditLog.count({ where: { affectedUserId: user.id, action: "PASSWORD_RESET" } }), 1);
  assert.equal(await db.passwordResetToken.count({ where: { userId: user.id, consumedAt: null, revokedAt: null } }), 0);
});

test("expired, unknown and deactivated-account reset links fail without changing the password", async () => {
  const user = await recoveryUser("recovery-expired@example.test");
  await service.requestPasswordReset({ email: user.email });
  await service.waitForResetDeliveries();
  const token = resetEmails.at(-1)!.token;
  const start = time;
  time += 30 * 60_000;
  await assert.rejects(service.resetPassword({ token, newPassword: password + "x" }), denied(422));
  time = start;
  await db.user.update({ where: { id: user.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(time) } });
  await assert.rejects(service.resetPassword({ token, newPassword: password + "x" }), denied(422));
  await assert.rejects(service.resetPassword({ token: randomBytes(32).toString("base64url"), newPassword: password }), denied(422));
  assert(await verifyPassword(password, (await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash));
});

test("password change requires a live session and current password; success revokes sessions and outstanding reset tokens", async () => {
  const user = await recoveryUser("change-password@example.test");
  const session = await loginSession(user.email, password);
  const otherSession = await loginSession(user.email, password);
  await service.requestPasswordReset({ email: user.email });
  await service.waitForResetDeliveries();
  const token = resetEmails.at(-1)!.token;
  const body = JSON.stringify({ currentPassword: password, newPassword: password + "changed" });
  assert.equal((await apiFetch("/me/password", { method: "PUT", body })).status, 401);
  assert.equal((await apiFetch("/me/password", { method: "PUT", headers: { Authorization: `Bearer ${session.token}` }, body: JSON.stringify({ currentPassword: "incorrect-password", newPassword: password + "changed" }) })).status, 422);
  assert.equal((await service.authenticate(session.token)).id, user.id);
  const changed = await apiFetch("/me/password", { method: "PUT", headers: { Authorization: `Bearer ${session.token}` }, body });
  assert.equal(changed.status, 204);
  for (const credential of [session.token, otherSession.token]) await assert.rejects(service.authenticate(credential), denied(401));
  await assert.rejects(service.changePassword(session.token, { currentPassword: password + "changed", newPassword: password }), denied(401));
  await assert.rejects(service.resetPassword({ token, newPassword: password }), denied(422));
  assert.equal((await loginSession(user.email, password + "changed")).user.id, user.id);
  assert.equal(await db.auditLog.count({ where: { affectedUserId: user.id, action: "PASSWORD_CHANGED" } }), 1);
  const audit = await db.auditLog.findMany({ where: { affectedUserId: user.id } });
  for (const secret of [password, token, user.email]) assert(!JSON.stringify(audit).includes(secret));
});

test("recovery endpoints rate limit independently of account existence or spoofed forwarding headers", async () => {
  const server = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, service, undefined, undefined, undefined, undefined, undefined, undefined, createRateLimiter(db, key)));
  const base = await listen(server);
  try {
    for (let index = 0; index < 31; index++) {
      const response = await fetch(base + "/api/v1/auth/password-reset-requests", { method: "POST", headers: {
        "X-BFF-Key": key, Origin: origin, "X-Prime-Haven-CSRF": "1", "Content-Type": "application/json",
        "X-Rate-Limit-Client-IP": "192.0.2.200", "X-Forwarded-For": `192.0.2.${index}`,
      }, body: JSON.stringify({ email: "rate-unknown@example.test" }) });
      assert.equal(response.status, index < 30 ? 202 : 429);
      if (index === 30) assert(response.headers.get("Retry-After"));
    }
  } finally { await close(server); }
});

test("persistent rate limits enforce policy and reset after expiry", async () => {
  await db.rateLimitCounter.deleteMany();
  const app = express();
  app.use(requestContext);
  app.get("/limited", loginRateLimit(1, 60, db, key), (_request, response) => response.status(204).end());
  app.use(errorHandler);
  const server = createServer(app), base = await listen(server);
  try {
    assert.equal((await fetch(base + "/limited")).status, 204);
    const limited = await fetch(base + "/limited");
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("Retry-After"), "1");
    await db.$executeRaw`UPDATE "RateLimitCounter" SET "expiresAt" = clock_timestamp() - INTERVAL '1 second'`;
    assert.equal((await fetch(base + "/limited")).status, 204);
  } finally { await close(server); }
});

test("persistent rate-limit increments remain atomic across concurrent requests", async () => {
  await db.rateLimitCounter.deleteMany();
  const app = express();
  app.use(requestContext);
  app.get("/limited", loginRateLimit(5, 60_000, db, key), (_request, response) => response.status(204).end());
  app.use(errorHandler);
  const server = createServer(app), base = await listen(server);
  try {
    const responses = await Promise.all(Array.from({ length: 20 }, () => fetch(base + "/limited")));
    assert.equal(responses.filter(response => response.status === 204).length, 5);
    const limited = responses.filter(response => response.status === 429);
    assert.equal(limited.length, 15);
    assert(limited.every(response => response.headers.get("Retry-After")));
  } finally { await close(server); }
});

test("trusted rate-limit identity ignores spoofed forwarded headers and varies by authenticated BFF IP", async () => {
  await db.rateLimitCounter.deleteMany();
  const app = express();
  app.use(requestContext);
  app.use("/api/v1", trustedTransport({ appOrigin: origin, bffSharedSecret: key }));
  app.get("/api/v1/limited", loginRateLimit(1, 60_000, db, key), (_request, response) => response.status(204).end());
  app.use(errorHandler);
  const server = createServer(app), base = await listen(server), endpoint = base + "/api/v1/limited";
  const bffHeaders = { "X-BFF-Key": key };
  try {
    assert.equal((await fetch(endpoint, { headers: { ...bffHeaders, "X-Forwarded-For": "192.0.2.1" } })).status, 204);
    assert.equal((await fetch(endpoint, { headers: { ...bffHeaders, "X-Forwarded-For": "192.0.2.2" } })).status, 429);
    assert.equal((await fetch(endpoint, { headers: { ...bffHeaders, "X-Rate-Limit-Client-IP": "192.0.2.3" } })).status, 204);
    assert.equal((await fetch(endpoint, { headers: { ...bffHeaders, "X-Rate-Limit-Client-IP": "192.0.2.4" } })).status, 204);
    assert.equal((await fetch(endpoint, { headers: { "X-Rate-Limit-Client-IP": "192.0.2.5" } })).status, 403);
  } finally { await close(server); }
});

test("Resend reset uses a trusted origin, escaped content and bounded SDK request with mocked fetch", async () => {
  const originalFetch = globalThis.fetch;
  const saved = { APP_ORIGIN: process.env.APP_ORIGIN, EMAIL_ENABLED: process.env.EMAIL_ENABLED, RESEND_API_KEY: process.env.RESEND_API_KEY, RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL };
  let captured: Record<string, unknown> | undefined;
  try {
    process.env.APP_ORIGIN = origin;
    process.env.EMAIL_ENABLED = "true";
    process.env.RESEND_API_KEY = "mock-only-token";
    process.env.RESEND_FROM_EMAIL = "sender@example.test";
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.resend.com/emails");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer mock-only-token");
      assert(new Headers(init?.headers).get("Idempotency-Key"));
      assert(init?.signal);
      captured = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: "mock-message-id" }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    await new ResendInvitationMailer().sendPasswordReset({ recipientName: "<script>", recipientEmail: "recipient@example.test", token: "mock-reset-token", expiresAt: new Date(time + 30 * 60_000) });
    assert(captured);
    assert(String(captured.html).includes("&lt;script&gt;"));
    assert(String(captured.html).includes(origin + "/reset-password?token=mock-reset-token"));
    assert(String(captured.text).includes("30 minutes"));
    globalThis.fetch = async () => { throw new Error("Simulated failure"); };
    await assert.rejects(new ResendInvitationMailer().sendPasswordReset({ recipientName: "Name", recipientEmail: "recipient@example.test", token: "mock-reset-token", expiresAt: new Date(time) }));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test("role middleware rejects Agent for Administrator operation and limiter ignores spoofed forwarding headers", async () => {
  const app = express();
  app.use(requestContext);
  const agent = await loginSession("agent@example.test", password);
  app.get("/admin", requireAuthentication(service), requireRoles("ADMINISTRATOR"), (_req, res) => res.json({ ok:true }));
  app.get("/limited", loginRateLimit(1, 60_000, db, key), (_req, res) => res.end());
  app.use(errorHandler);
  const server = createServer(app);
  const base = await listen(server);
  try {
    assert.equal((await fetch(base+"/admin", { headers: { Authorization: `Bearer ${agent.token}` } })).status, 403);
    assert.equal((await fetch(base+"/limited", { headers: { "X-Forwarded-For": "1.1.1.1" } })).status, 200);
    const limited = await fetch(base+"/limited", { headers: { "X-Forwarded-For": "2.2.2.2" } });
    assert.equal(limited.status, 429);
    assert(limited.headers.get("Retry-After"));
  } finally { await close(server); }
});

test("draft Zod validation rejects invalid prices, fields, ranges and conditional contradictions", () => {
  for (const priceNaira of ["0","-1","1.5","1e6","9223372036854775808","abc",100]) {
    assert.throws(() => parseInput(contentSchema, { priceNaira }), denied(422));
  }
  for (const content of [{ bedrooms:21 }, { bedrooms:-1 }, { parkingSpaces:1.1 }, { floorAreaSqm:"0" }, { plotSizeSqm:"1.001" },
    { floorAreaSqm:"10000000000" }, { title:"short" }, { description:"short" }, { state:"Unknown" }, { showExactAddress:"false" }]) {
    assert.throws(() => parseInput(contentSchema, content), denied(422));
  }
  assert.equal(states.length,37);
  for (const state of states) assert.equal(parseInput(contentSchema, { state }).state,state);
  assert.throws(() => parseInput(contentSchema, { ownerId:adminId }),denied(400));
  assert.throws(() => normalizeContent({}, { propertyType:"LAND",bedrooms:1 }),denied(422));
  assert.throws(() => normalizeContent({}, { propertyType:"OFFICE",plotSizeSqm:"1" }),denied(422));
  assert.throws(() => normalizeContent({}, { purpose:"FOR_SALE",rentPeriod:"PER_MONTH" }),denied(422));
  assert.deepEqual(normalizeContent({ propertyType:"HOUSE",bedrooms:2,furnishing:"FURNISHED",floorAreaSqm:"50" }, { propertyType:"LAND" }),
    { propertyType:"LAND",bedrooms:null,furnishing:null,floorAreaSqm:null,bathrooms:null,toilets:null,parkingSpaces:null });
  assert.equal(generatePropertySlug("A prime home in Lagos", "PH-000123"),"a-prime-home-in-lagos-000123");
  assert.notEqual(generatePropertySlug("Same Title","PH-000123"),generatePropertySlug("Same Title","PH-000124"));
});

test("agents create, retrieve, filter and manually edit incomplete own drafts with stale-write protection", async () => {
  time = Date.now();
  const agent = await recoveryUser("draft-owner@example.test");
  const session = await loginSession(agent.email,password);
  const headers = { Authorization: `Bearer ${session.token}` };
  const amenity = await db.amenity.create({data:{name:"Draft test parking"}});
  const response = await apiFetch("/agent/properties",{method:"POST",headers,body:"{}"});
  assert.equal(response.status,201);
  const empty = (await response.json()).data;
  assert.match(empty.reference,/^PH-\d{6,}$/);
  assert.equal(empty.slug,null); assert.equal(empty.publishedAt,null); assert.equal(empty.status,"DRAFT");
  assert.equal(empty.content.negotiable,false); assert.equal(empty.content.showExactAddress,true);
  assert.equal(empty.content.title,null); assert(empty.missingRequirements.length > 0);
  assert.equal(response.headers.get("ETag"),empty.etag);
  assert.equal(response.headers.get("Location"),`/api/v1/agent/properties/${empty.id}`);
  assert.equal((await apiFetch(`/agent/properties/${empty.id}`,{headers})).status,200);
  const body = JSON.stringify({content:{title:"A private property draft",priceNaira:"9223372036854775807",propertyType:"HOUSE",bedrooms:0,exactAddress:"12 Example Street",showExactAddress:false},amenityIds:[amenity.id]});
  assert.equal((await apiFetch(`/agent/properties/${empty.id}`,{method:"PATCH",headers,body})).status,428);
  const changed = await apiFetch(`/agent/properties/${empty.id}`,{method:"PATCH",headers:{...headers,"If-Match":empty.etag},body});
  assert.equal(changed.status,200);
  const saved = (await changed.json()).data;
  assert.equal(saved.content.priceNaira,"9223372036854775807"); assert.equal(saved.content.exactAddress,"12 Example Street");
  assert.equal(saved.content.showExactAddress,false); assert.equal(saved.content.bedrooms,0); assert.equal(saved.version,2);
  assert.equal((await apiFetch(`/agent/properties/${empty.id}`,{method:"PATCH",headers:{...headers,"If-Match":empty.etag},body})).status,412);
  const outcomes = await Promise.all([1,2].map(index => apiFetch(`/agent/properties/${empty.id}`,{method:"PATCH",headers:{...headers,"If-Match":saved.etag},body:JSON.stringify({content:{city:"Test city "+index}})})));
  assert.deepEqual(outcomes.map(item=>item.status).sort(),[200,412]);
  const list = await apiFetch("/agent/properties?status=DRAFT&page=1&pageSize=1&sort=created_desc",{headers});
  assert.equal(list.status,200); const data = await list.json();
  assert.equal(data.pagination.total,1); assert.equal(data.data[0].id,empty.id); assert.match(list.headers.get("Cache-Control")!,/no-store/);
  assert.equal((await apiFetch("/agent/properties?ownerId="+agent.id,{headers})).status,400);
  assert.equal((await apiFetch("/agent/properties?page=1&page=2",{headers})).status,400);
  assert.equal((await apiFetch("/agent/properties?status=ARCHIVED",{headers})).status,422);
  assert.equal((await (await apiFetch("/agent/properties?rejectedOnly=true",{headers})).json()).pagination.total,0);
  const audit = await db.auditLog.findMany({where:{propertyId:empty.id}});
  assert.equal(audit.length,3); assert(!JSON.stringify(audit).includes("Example Street"));
  assert.equal((await apiFetch("/public/properties/"+empty.id)).status,404);
});

test("residential, commercial and land draft edits clear irrelevant fields and preserve valid partial values", async () => {
  const session = await loginSession("draft-owner@example.test",password);
  const headers = { Authorization: `Bearer ${session.token}` };
  const created = await apiFetch("/agent/properties",{method:"POST",headers,body:JSON.stringify({content:{propertyType:"HOUSE",bedrooms:3,bathrooms:2,toilets:2,furnishing:"FURNISHED",parkingSpaces:1,floorAreaSqm:"12.50",purpose:"FOR_RENT",rentPeriod:"PER_YEAR",state:"Akwa Ibom"}})});
  assert.equal(created.status,201); let draft = (await created.json()).data;
  assert.equal(draft.content.state,"Akwa Ibom");
  for (const content of [{propertyType:"OFFICE",floorAreaSqm:"0.01"},{propertyType:"LAND",plotSizeSqm:"250.50",titleDocumentType:"Owner-described document"},{purpose:"FOR_SALE"}]) {
    const edit = await apiFetch(`/agent/properties/${draft.id}`,{method:"PATCH",headers:{...headers,"If-Match":draft.etag},body:JSON.stringify({content})});
    assert.equal(edit.status,200); draft = (await edit.json()).data;
  }
  for (const key of ["bedrooms","bathrooms","toilets","furnishing","parkingSpaces","floorAreaSqm","rentPeriod"]) assert.equal(draft.content[key],null);
  assert.equal(draft.content.plotSizeSqm,"250.5");
  const inactive = await db.amenity.create({data:{name:"Inactive amenity",isActive:false}});
  assert.equal((await apiFetch("/agent/properties",{method:"POST",headers,body:JSON.stringify({amenityIds:[inactive.id]})})).status,422);
});

test("duplication copies content and amenities into a fresh neutral draft without source workflow identity", async () => {
  const session = await loginSession("draft-owner@example.test",password);
  const headers = { Authorization: `Bearer ${session.token}` };
  const source = await db.property.findFirstOrThrow({where:{ownerId:session.user.id,title:"A private property draft"}});
  await db.property.update({where:{id:source.id},data:{slug:generatePropertySlug(source.title!,source.reference),publishedAt:new Date(),verified:true,verifiedById:adminId,verifiedAt:new Date(),submittedAt:new Date(),rejectionReason:"Private rejection"}});
  const duplicate = await apiFetch(`/agent/properties/${source.id}/duplicates`,{method:"POST",headers,body:"{}"});
  assert.equal(duplicate.status,201); const copy = (await duplicate.json()).data;
  assert.notEqual(copy.reference,source.reference); assert.notEqual(copy.id,source.id);
  assert.equal(copy.content.exactAddress,source.exactAddress); assert.equal(copy.content.showExactAddress,false);
  assert.equal(copy.amenityIds.length,1); assert.equal(copy.version,1);
  for (const key of ["slug","publishedAt","submittedAt","archivedAt","rejectionReason","verifiedById","verifiedAt","featuredAt"]) assert.equal(copy[key],null);
  assert.equal(copy.verified,false); assert.equal(copy.featured,false); assert.equal(copy.viewCount,"0"); assert.deepEqual(copy.gallery,[]);
  const events = await db.auditLog.findMany({where:{propertyId:copy.id}});
  assert.equal(events.length,1); assert.equal(events[0].action,"PROPERTY_DUPLICATED");
  const current = (await (await apiFetch(`/agent/properties/${source.id}`,{headers})).json()).data;
  const materialEdit = await apiFetch(`/agent/properties/${source.id}`,{method:"PATCH",headers:{...headers,"If-Match":current.etag},body:JSON.stringify({content:{priceNaira:"100"}})});
  assert.equal(materialEdit.status,200);
  const materialResult = (await materialEdit.json()).data;
  assert.equal(materialResult.verified,false); assert.equal(materialResult.verifiedById,null); assert.equal(materialResult.verifiedAt,null);
});

test("ownership and role checks prevent direct and stale cross-agent property access", async () => {
  const other = await recoveryUser("other-draft-owner@example.test");
  const session = await loginSession(other.email,password);
  const admin = await loginSession("admin@example.test",password);
  const source = await db.property.findFirstOrThrow({where:{title:"A private property draft"}});
  const headers = { Authorization: `Bearer ${session.token}` };
  assert.equal((await apiFetch("/agent/properties",{method:"POST",body:"{}"})).status,401);
  assert.equal((await apiFetch("/agent/properties",{method:"POST",headers:{Authorization:`Bearer ${admin.token}`},body:"{}"})).status,403);
  for (const options of [{method:"GET"},{method:"PATCH",body:"{}",headers:{...headers,"If-Match":'"stale"'}},{method:"POST",body:"{}"}]) {
    const suffix = options.method === "POST" ? "/duplicates" : "";
    assert.equal((await apiFetch(`/agent/properties/${source.id}`+suffix,{...options,headers:options.headers??headers})).status,404);
  }
  assert.equal((await (await apiFetch("/agent/properties",{headers})).json()).pagination.total,0);
  const owner = await loginSession("draft-owner@example.test",password);
  await db.property.update({where:{id:source.id},data:{ownerId:other.id,version:{increment:1}}});
  assert.equal((await apiFetch(`/agent/properties/${source.id}`,{headers:{Authorization:`Bearer ${owner.token}`}})).status,404);
  await db.user.update({where:{id:other.id},data:{accountStatus:"DEACTIVATED",deactivatedAt:new Date()}});
  assert.equal((await apiFetch("/agent/properties",{headers})).status,401);
  await assert.rejects(db.property.update({where:{id:source.id},data:{priceNaira:0n}}));
});

test("concurrent references remain unique beyond six digits", async () => {
  const session = await loginSession("draft-owner@example.test",password);
  await db.$queryRaw`SELECT setval('property_reference_seq',999999)`;
  const requests = await Promise.all(Array.from({length:4},()=>apiFetch("/agent/properties",{method:"POST",headers:{Authorization:`Bearer ${session.token}`},body:"{}"})));
  assert(requests.every(response=>response.status===201));
  const drafts = await Promise.all(requests.map(response=>response.json()));
  assert.equal(new Set(drafts.map(({data})=>data.reference)).size,4);
  assert(drafts.every(({data})=>/^PH-100000[0-3]$/.test(data.reference)));
});

test("image decoder checks actual JPEG/PNG/WebP content, corrupt data and exact byte limits", async () => {
  for (const format of ["jpeg","png","webp"] as const) {
    const bytes = await sharp({create:{width:3,height:2,channels:3,background:"#668899"}}).toFormat(format).toBuffer();
    const decoded = await decodeImage(bytes);
    assert.equal(decoded.mimeType,format==="jpeg"?"image/jpeg":"image/"+format);
    assert.equal(decoded.width,3); assert.equal(decoded.height,2);
  }
  const jpeg = await sharp({create:{width:2,height:2,channels:3,background:"#ff0000"}}).jpeg().toBuffer();
  const padded = Buffer.concat([jpeg,Buffer.alloc(5_000_000-jpeg.length)]);
  assert.equal((await decodeImage(padded)).byteSize,5_000_000);
  await assert.rejects(decodeImage(Buffer.alloc(5_000_001)),denied(413));
  await assert.rejects(decodeImage(Buffer.from("GIF89a-corrupt")),denied(422));
  await assert.rejects(decodeImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")),denied(422));
  await assert.rejects(decodeImage(jpeg.subarray(0,40)),denied(422));
});

test("JPEG dimensions follow EXIF orientation while preserving pixel and byte limits", async () => {
  const landscape = await sharp({create:{width:120,height:80,channels:3,background:"#668899"}}).jpeg().toBuffer();
  const portrait = await sharp(landscape).rotate(90).jpeg().toBuffer();
  const square = await sharp(landscape).resize(80,80).jpeg().toBuffer();
  const rotatedRight = await sharp(landscape).withMetadata({orientation:6}).toBuffer();
  const rotatedLeft = await sharp(landscape).withMetadata({orientation:8}).toBuffer();
  for (const [bytes, width, height] of [[landscape,120,80],[portrait,80,120],[square,80,80],
    [rotatedRight,80,120],[rotatedLeft,80,120]] as const) {
    const decoded = await decodeImage(bytes);
    assert.equal(decoded.mimeType,"image/jpeg");
    assert.deepEqual([decoded.width,decoded.height],[width,height]);
    assert.equal(decoded.byteSize,bytes.length);
  }
});

async function imageFixture(email: string) {
  time=Date.now(); imageTime=time;
  const user=await recoveryUser(email), session=await loginSession(user.email,password);
  const property=await new PropertyService(db).create(session.user,session.token,{});
  const bytes=await sharp({create:{width:4,height:3,channels:3,background:"#88aabb"}}).png().toBuffer();
  return {user,session,property,bytes};
}
async function directMockUpload(intent: { assetId: string; parameters: { public_id: string } }, bytes: Buffer, createdAt = new Date(imageTime)) {
  assert.equal(intent.parameters.public_id.endsWith(`/${intent.assetId}`), true);
  await cloudinary.upload(intent.parameters.public_id, bytes);
  cloudinary.createdAt.set(intent.parameters.public_id, createdAt);
}
async function readyImage(fixture:Awaited<ReturnType<typeof imageFixture>>) {
  const {session,property,bytes}=fixture;
  const authorization=await images.authorize(session.user,session.token,property.id,{fileName:"front.png",byteSize:bytes.length,mimeType:"image/png"});
  await directMockUpload(authorization, bytes);
  await images.verify(session.user,session.token,property.id,authorization.assetId);
  return authorization.assetId;
}
const galleryItem=(assetId:string,isCover=false)=>({assetId,caption:"Front elevation of the property",altText:"Exterior showing the entrance and windows",isCover});

test("property verification accepts portrait, landscape, square and EXIF JPEGs but rejects a genuine provider dimension mismatch", async () => {
  const {session,property}=await imageFixture("jpeg-orientation-owner@example.test");
  const landscape=await sharp({create:{width:120,height:80,channels:3,background:"#668899"}}).jpeg().toBuffer();
  const cases=[
    {name:"landscape",bytes:landscape,width:120,height:80},
    {name:"portrait",bytes:await sharp(landscape).rotate(90).jpeg().toBuffer(),width:80,height:120},
    {name:"square",bytes:await sharp(landscape).resize(80,80).jpeg().toBuffer(),width:80,height:80},
    {name:"exif-right",bytes:await sharp(landscape).withMetadata({orientation:6}).toBuffer(),width:80,height:120},
    {name:"exif-left",bytes:await sharp(landscape).withMetadata({orientation:8}).toBuffer(),width:80,height:120},
  ];
  const createdIds:string[]=[];
  for(const item of cases){
    const intent=await images.authorize(session.user,session.token,property.id,{fileName:`${item.name}.jpg`,byteSize:item.bytes.length,mimeType:"image/jpeg"});
    createdIds.push(intent.assetId);
    await directMockUpload(intent, item.bytes);
    const verified=await images.verify(session.user,session.token,property.id,intent.assetId);
    assert.deepEqual([verified.width,verified.height],[item.width,item.height]);
  }
  const mismatch=cases[3];
  const intent=await images.authorize(session.user,session.token,property.id,{fileName:"mismatch.jpg",byteSize:mismatch.bytes.length,mimeType:"image/jpeg"});
  createdIds.push(intent.assetId);
  await directMockUpload(intent, mismatch.bytes);
  cloudinary.overrides={width:mismatch.width+1};
  try { await assert.rejects(images.verify(session.user,session.token,property.id,intent.assetId),denied(422)); }
  finally { cloudinary.overrides={}; }
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({where:{id:intent.assetId}})).lifecycle,"DELETE_PENDING");
  // Keep this test's unattached assets out of the separate bounded cleanup test.
  await db.cloudinaryAsset.updateMany({where:{id:{in:createdIds}},data:{deleteAfter:new Date(imageTime+10*86400_000)}});
});

test("mislabeled direct-upload WebP bytes cannot become a property image", async () => {
  const {session,property}=await imageFixture("mislabeled-webp-owner@example.test");
  const bytes=await sharp({create:{width:80,height:120,channels:3,background:"#668899"}}).webp().toBuffer();
  const intent=await images.authorize(session.user,session.token,property.id,{fileName:"portrait.png",byteSize:bytes.length,mimeType:"image/png"});
  await directMockUpload(intent, bytes);
  await assert.rejects(images.verify(session.user, session.token, property.id, intent.assetId), denied(422));
  const asset=await db.cloudinaryAsset.findUniqueOrThrow({where:{id:intent.assetId}});
  assert.equal(asset.lifecycle,"DELETE_PENDING");
  assert.equal(cloudinary.assets.has(asset.cloudinaryPublicId),true);
  await db.cloudinaryAsset.update({where:{id:intent.assetId},data:{deleteAfter:new Date(imageTime+10*86400_000)}});
});

test("direct upload verification accepts 5,000,000 bytes and rejects one byte more", async () => {
  const { session, property } = await imageFixture("direct-size-owner@example.test");
  const jpeg = await sharp({ create: { width: 6, height: 4, channels: 3, background: "#567890" } }).jpeg().toBuffer();
  const boundary = Buffer.concat([jpeg, Buffer.alloc(5_000_000 - jpeg.length)]);
  const valid = await images.authorize(session.user, session.token, property.id,
    { fileName: "boundary.jpg", byteSize: boundary.length, mimeType: "image/jpeg" });
  await directMockUpload(valid, boundary);
  assert.equal((await images.verify(session.user, session.token, property.id, valid.assetId)).byteSize, 5_000_000);
  const oversized = await images.authorize(session.user, session.token, property.id,
    { fileName: "another.jpg", byteSize: boundary.length, mimeType: "image/jpeg" });
  await directMockUpload(oversized, Buffer.concat([boundary, Buffer.alloc(1)]));
  await assert.rejects(images.verify(session.user, session.token, property.id, oversized.assetId), denied(422));
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: oversized.assetId } })).lifecycle, "DELETE_PENDING");
});

test("signed upload intents enforce role, ownership, expiry, replay and provider identity", async () => {
  const fixture=await imageFixture("image-owner@example.test"), {session,property,bytes}=fixture;
  const headers={Authorization:`Bearer ${session.token}`};
  const intent=await apiFetch(`/properties/${property.id}/uploads`,{method:"POST",headers,body:JSON.stringify({fileName:"front.png",byteSize:bytes.length,mimeType:"image/png"})});
  assert.equal(intent.status,201);
  const authorization=(await intent.json()).data;
  assert.equal(Date.parse(authorization.expiresAt)-imageTime,600000);
  assert.equal(authorization.uploadUrl,"https://api.cloudinary.com/v1_1/mock-cloud/image/upload");
  assert.equal(authorization.parameters.public_id,`properties/${property.id}/${authorization.assetId}`);
  assert.equal(authorization.parameters.overwrite,"false");
  assert.equal((await apiFetch(`/properties/${property.id}/uploads`,{method:"POST",body:"{}"})).status,401);
  assert.equal((await apiFetch(`/properties/${property.id}/uploads/${authorization.assetId}/content`,{method:"PUT",headers:{...headers,"Content-Type":"image/png"},body:new Uint8Array(bytes)})).status,404);
  await directMockUpload(authorization, bytes);
  await assert.rejects(directMockUpload(authorization, bytes));
  const verification=await apiFetch(`/properties/${property.id}/uploads/${authorization.assetId}/verification`,{method:"POST",headers,body:"{}"});
  assert.equal(verification.status,200); assert.equal((await verification.json()).data.state,"READY");
  assert.equal((await images.verify(session.user,session.token,property.id,authorization.assetId)).state,"READY");
  const other=await imageFixture("image-outsider@example.test");
  await assert.rejects(images.verify(other.session.user,other.session.token,property.id,authorization.assetId),denied(404));
  await assert.rejects(images.verify(session.user,session.token,other.property.id,authorization.assetId),denied(404));
  const expires=await images.authorize(session.user,session.token,property.id,{fileName:"expired.png",byteSize:bytes.length,mimeType:"image/png"});
  await directMockUpload(expires, bytes, new Date(expires.expiresAt.getTime() + 1000));
  await assert.rejects(images.verify(session.user,session.token,property.id,expires.assetId),denied(422));
  imageTime=Date.now();
  const spoof=await images.authorize(session.user,session.token,property.id,{fileName:"spoof.jpg",byteSize:bytes.length,mimeType:"image/jpeg"});
  await directMockUpload(spoof, bytes);
  await assert.rejects(images.verify(session.user,session.token,property.id,spoof.assetId),denied(422));
  const invalid=await images.authorize(session.user,session.token,property.id,{fileName:"metadata.png",byteSize:bytes.length,mimeType:"image/png"});
  await directMockUpload(invalid, bytes);
  cloudinary.overrides={public_id:"foreign-asset"};
  try {await assert.rejects(images.verify(session.user,session.token,property.id,invalid.assetId),denied(422));} finally {cloudinary.overrides={};}
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({where:{id:invalid.assetId}})).lifecycle,"DELETE_PENDING");
});

test("interrupted direct upload remains recoverable and expired intents release slots", async () => {
  const { session, property, bytes } = await imageFixture("image-retry-owner@example.test");
  const input = { fileName: "front.png", byteSize: bytes.length, mimeType: "image/png" };
  const failed = await images.authorize(session.user, session.token, property.id, input);
  cloudinary.failUpload = true;
  try {
    await assert.rejects(directMockUpload(failed, bytes));
  } finally { cloudinary.failUpload = false; }
  cloudinary.failInspect = true;
  try {
    await assert.rejects(images.verify(session.user, session.token, property.id, failed.assetId), denied(503));
  } finally { cloudinary.failInspect = false; }
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: failed.assetId } })).lifecycle, "UPLOADING");
  await assert.rejects(images.verify(session.user, session.token, property.id, failed.assetId),
    (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === "UPLOAD_NOT_READY");
  const pending = await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: failed.assetId } });
  assert.equal(pending.lifecycle, "UPLOADING");
  const retry = await images.authorize(session.user, session.token, property.id, input);
  await directMockUpload(retry, bytes);
  assert.equal((await images.verify(session.user, session.token, property.id, retry.assetId)).state, "READY");

  const abandoned = await Promise.all(Array.from({ length: 13 }, () => images.authorize(session.user, session.token, property.id, input)));
  await assert.rejects(images.authorize(session.user, session.token, property.id, input),
    (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === "UPLOAD_LIMIT");
  imageTime += 600_000;
  const afterExpiry = await images.authorize(session.user, session.token, property.id, input);
  assert(afterExpiry.assetId);
  assert.equal(await db.cloudinaryAsset.count({ where: { id: { in: abandoned.map(item => item.assetId) }, lifecycle: "DELETE_PENDING" } }), 13);
});

test("direct profile upload verifies before replacement and keeps the old photo on failure", async () => {
  time = Date.now(); imageTime = time;
  const user = await recoveryUser("direct-profile@example.test");
  const session = await loginSession(user.email, password);
  if (!("user" in session) || !("token" in session)) throw new Error("Expected a session.");
  const profiles = new ProfileService(db, cloudinary);
  const firstBytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#224466" } }).png().toBuffer();
  const secondBytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#668844" } }).png().toBuffer();
  const input = (bytes: Buffer) => ({ fileName: "portrait.png", byteSize: bytes.length, mimeType: "image/png" });
  const currentTag = async () => (await apiFetch("/me", { headers: { Authorization: `Bearer ${session.token}` } })).headers.get("ETag")!;
  const first = await profiles.authorizePhoto(session.user, session.token, input(firstBytes), await currentTag());
  await directMockUpload(first, firstBytes, new Date());
  const saved = await profiles.finalizePhoto(session.user, session.token, first.assetId, await currentTag());
  assert(saved.photoUrl);
  await assert.rejects(profiles.finalizePhoto(session.user, session.token, first.assetId, await currentTag()), denied(404));

  const invalid = await profiles.authorizePhoto(session.user, session.token, input(secondBytes), await currentTag());
  await directMockUpload(invalid, secondBytes, new Date(invalid.expiresAt.getTime() + 1000));
  await assert.rejects(profiles.finalizePhoto(session.user, session.token, invalid.assetId, await currentTag()), denied(422));
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).photoUrl, saved.photoUrl);

  const retry = await profiles.authorizePhoto(session.user, session.token, input(secondBytes), await currentTag());
  cloudinary.failInspect = true;
  try { await assert.rejects(profiles.finalizePhoto(session.user, session.token, retry.assetId, await currentTag()), denied(503)); }
  finally { cloudinary.failInspect = false; }
  await directMockUpload(retry, secondBytes, new Date());
  const replaced = await profiles.finalizePhoto(session.user, session.token, retry.assetId, await currentTag());
  assert.notEqual(replaced.photoUrl, saved.photoUrl);
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: first.assetId } })).lifecycle, "DELETE_PENDING");
  const other = await recoveryUser("direct-profile-outsider@example.test");
  const otherSession = await loginSession(other.email, password);
  if (!("user" in otherSession) || !("token" in otherSession)) throw new Error("Expected a session.");
  const otherTag = (await apiFetch("/me", { headers: { Authorization: `Bearer ${otherSession.token}` } })).headers.get("ETag")!;
  await assert.rejects(profiles.finalizePhoto(otherSession.user, otherSession.token, retry.assetId, otherTag), denied(404));
});

test("Cloudinary HTTP adapter signs restricted fields, validates provider URLs and handles absent deletion using mocked fetch", async () => {
  const originalFetch=globalThis.fetch;
  const saved={CLOUDINARY_CLOUD_NAME:process.env.CLOUDINARY_CLOUD_NAME,CLOUDINARY_API_KEY:process.env.CLOUDINARY_API_KEY,CLOUDINARY_API_SECRET:process.env.CLOUDINARY_API_SECRET};
  const bytes=await sharp({create:{width:2,height:2,channels:3,background:"#334455"}}).png().toBuffer();
  const publicId="properties/test-property/test-asset";
  let uploadPublicId=publicId;
  let badUrl=false, uploadFailure: "body" | "header" | "timeout" | "server" | false=false;
  try{
    process.env.CLOUDINARY_CLOUD_NAME="mock-cloud";process.env.CLOUDINARY_API_KEY="mock-key";process.env.CLOUDINARY_API_SECRET="mock-secret";
    globalThis.fetch=async(url,init)=>{
      const address=String(url);
      assert.equal(init?.redirect,"error");assert(init?.signal);
      if(address.endsWith("/image/upload")){
        assert(init?.body instanceof FormData);
        const form=init.body;
        assert.equal(form.get("public_id"),uploadPublicId);assert.equal(form.get("overwrite"),"false");
        assert.equal(form.get("asset_folder"),uploadPublicId.startsWith("profiles/")?"prime-haven/profiles":"prime-haven/properties");
        assert.equal(form.get("allowed_formats"),"jpg,png,webp");
        const fields=["allowed_formats","asset_folder","overwrite","public_id","timestamp"].map(key=>key+"="+form.get(key)).join("&");
        assert.equal(form.get("signature"),createHash("sha256").update(fields+"mock-secret").digest("hex"));
        if(uploadFailure === "body")return Response.json({error:{message:"Provider response must not be logged"}},{status:403});
        if(uploadFailure === "header")return Response.json({error:{message:"Provider response must not be logged"}},{status:403,
          headers:{"X-Cld-Error":"API key mock-key cannot upload with signature "+form.get("signature")}});
        if(uploadFailure === "timeout")throw new DOMException("Timed out", "TimeoutError");
        if(uploadFailure === "server")return Response.json({error:{message:"Provider response must not be logged"}},{status:503});
        return Response.json({});
      }
      if(address.includes("/resources/image/upload/")){
        assert.equal(new Headers(init?.headers).get("Authorization"),"Basic "+Buffer.from("mock-key:mock-secret").toString("base64"));
        return Response.json({public_id:publicId,resource_type:"image",type:"upload",format:"png",width:2,height:2,bytes:bytes.length,version:1,created_at:new Date().toISOString(),
          secure_url:badUrl?"https://evil.test/image.png":`https://res.cloudinary.com/mock-cloud/image/upload/v1/${publicId}.png`});
      }
      if(address.startsWith("https://res.cloudinary.com/mock-cloud/"))return new Response(new Uint8Array(bytes));
      if(address.endsWith("/image/destroy"))return Response.json({result:"not found"});
      throw new Error("Unexpected provider URL");
    };
    const provider=new CloudinaryHttpProvider();
    await provider.upload(publicId,bytes);
    uploadPublicId="profiles/test-user/test-asset";
    await provider.upload(uploadPublicId,bytes);
    uploadPublicId=publicId;
    assert.deepEqual((await provider.inspect(publicId)).bytes,bytes);
    badUrl=true;await assert.rejects(provider.inspect(publicId),denied(422));
    await provider.destroy(publicId);
    uploadFailure="body";
    const originalError=console.error, diagnostics:string[]=[];
    try {
      console.error=(value: string)=>{diagnostics.push(value);};
      await assert.rejects(provider.upload(publicId,bytes), (error: unknown) => error instanceof CloudinaryUploadError && error.outcome === "definitive");
      uploadFailure="header";
      await assert.rejects(provider.upload(publicId,bytes), (error: unknown) => error instanceof CloudinaryUploadError && error.outcome === "definitive");
      uploadFailure="timeout";
      await assert.rejects(provider.upload(publicId,bytes), (error: unknown) => error instanceof CloudinaryUploadError && error.outcome === "uncertain");
      uploadFailure="server";
      await assert.rejects(provider.upload(publicId,bytes), (error: unknown) => error instanceof CloudinaryUploadError && error.outcome === "uncertain");
      delete process.env.CLOUDINARY_API_KEY;
      await assert.rejects(provider.upload(publicId,bytes), (error: unknown) => error instanceof CloudinaryUploadError && error.outcome === "definitive");
    } finally { console.error=originalError; }
    assert.deepEqual(diagnostics.map(value=>JSON.parse(value)),[
      {event:"cloudinary_upload_failed",status:403,category:"provider_rejection"},
      {event:"cloudinary_upload_failed",status:403,category:"provider_rejection"},
      {event:"cloudinary_upload_failed",status:null,category:"timeout"},
      {event:"cloudinary_upload_failed",status:503,category:"provider_rejection"},
      {event:"cloudinary_upload_failed",status:null,category:"request_setup"},
    ]);
  }finally{globalThis.fetch=originalFetch;for(const[name,value]of Object.entries(saved)){if(value===undefined)delete process.env[name];else process.env[name]=value;}}
});

test("gallery attachment, cover and reorder are atomic; removal persists retryable cleanup and neutral duplication", async () => {
  const fixture=await imageFixture("gallery-owner@example.test"), {session,property}=fixture;
  const first=await readyImage(fixture), second=await readyImage(fixture), third=await readyImage(fixture);
  await assert.rejects(images.gallery(session.user,session.token,property.id,{gallery:[galleryItem(first)]},property.etag),denied(422));
  let result=await images.gallery(session.user,session.token,property.id,{gallery:[galleryItem(first,true),galleryItem(second),galleryItem(third)]},property.etag);
  assert.equal(result.gallery.length,3); assert(!result.missingRequirements.some(field=>field.path==="gallery"));
  const imageId=result.gallery[0].id;
  const outcomes=await Promise.allSettled([
    images.gallery(session.user,session.token,property.id,{gallery:[galleryItem(second,true),galleryItem(first),galleryItem(third)]},result.etag),
    images.gallery(session.user,session.token,property.id,{gallery:[galleryItem(first,true)]},result.etag),
  ]);
  assert.equal(outcomes.filter(item=>item.status==="fulfilled").length,1);
  result=await new PropertyService(db).read(session.user,session.token,property.id);
  assert.equal(result.gallery.filter(image=>image.isCover).length,1);
  assert.equal(result.gallery.find(image=>image.assetId===first)!.id,imageId);
  const copy=await new PropertyService(db).duplicate(session.user,session.token,property.id);
  assert.equal(copy.gallery.length,0);
  const removed=await images.gallery(session.user,session.token,property.id,{gallery:[]},result.etag);
  assert.equal(removed.gallery.length,0);
  cloudinary.failDelete=true;
  try {assert((await images.cleanup()).failed>0);} finally {cloudinary.failDelete=false;}
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({where:{id:first}})).lifecycle,"DELETE_PENDING");
  imageTime+=300000;
  assert((await images.cleanup()).deleted>0);
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({where:{id:first}})).lifecycle,"DELETED");
  await assert.rejects(images.verify(session.user,session.token,property.id,first),denied(409));
});

test("abandoned uploaded and unuploaded intents are cleaned safely, with late-upload tombstone reconciliation", async () => {
  const fixture=await imageFixture("abandoned-owner@example.test"),{session,property,bytes}=fixture;
  const unused=await images.authorize(session.user,session.token,property.id,{fileName:"unused.png",byteSize:bytes.length,mimeType:"image/png"});
  const ready=await readyImage(fixture);
  imageTime+=86400_000+1;
  const result=await images.cleanup();
  assert(result.deleted>=2);
  for(const id of [unused.assetId,ready])assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({where:{id}})).lifecycle,"DELETED");
  const row=await db.cloudinaryAsset.findUniqueOrThrow({where:{id:unused.assetId}});
  cloudinary.assets.set(row.cloudinaryPublicId,bytes);
  imageTime+=86400_000+1;
  await images.cleanup(100);
  assert(!cloudinary.assets.has(row.cloudinaryPublicId));
});

test("gallery max 15, unique assets/cover and cleanup-versus-attachment are concurrency safe", async () => {
  const fixture=await imageFixture("gallery-limit@example.test"),{session,property,bytes}=fixture;
  const ids:string[]=[];
  for(let index=0;index<15;index++)ids.push(await readyImage(fixture));
  await assert.rejects(images.authorize(session.user,session.token,property.id,{fileName:"extra.png",byteSize:bytes.length,mimeType:"image/png"}),denied(409));
  await assert.rejects(images.gallery(session.user,session.token,property.id,{gallery:[...ids,ids[0]].map((id,index)=>galleryItem(id,index===0))},property.etag),denied(422));
  await assert.rejects(images.gallery(session.user,session.token,property.id,{gallery:[galleryItem(ids[0],true),galleryItem(ids[0])]},property.etag),denied(422));
  const result=await images.gallery(session.user,session.token,property.id,{gallery:ids.map((id,index)=>galleryItem(id,index===0))},property.etag);
  assert.equal(result.gallery.length,15);
  await db.cloudinaryAsset.updateMany({where:{id:{in:ids}},data:{deleteAfter:new Date(imageTime-1)}});
  await Promise.all([images.cleanup(),images.gallery(session.user,session.token,property.id,{gallery:ids.map((id,index)=>galleryItem(id,index===1))},result.etag)]);
  assert.equal(await db.propertyImage.count({where:{propertyId:property.id}}),15);
  assert.equal(await db.cloudinaryAsset.count({where:{id:{in:ids},lifecycle:"READY"}}),15);
  await assert.rejects(db.propertyImage.update({where:{id:result.gallery[0].id},data:{isCover:true}}));
});

test("unattached asset cleanup racing attachment cannot delete an attached image", async () => {
  const fixture=await imageFixture("cleanup-attach-race@example.test"),{session,property}=fixture;
  const assetId=await readyImage(fixture);
  await db.cloudinaryAsset.update({where:{id:assetId},data:{createdAt:new Date(imageTime-86400_000),authorizedUntil:new Date(imageTime-86400_000+600000),deleteAfter:new Date(imageTime-1)}});
  const outcomes=await Promise.allSettled([images.cleanup(),images.gallery(session.user,session.token,property.id,{gallery:[galleryItem(assetId,true)]},property.etag)]);
  assert.equal(outcomes[0].status,"fulfilled");
  const attached=await db.propertyImage.findUnique({where:{assetId}});
  const asset=await db.cloudinaryAsset.findUniqueOrThrow({where:{id:assetId}});
  if(attached)assert.equal(asset.lifecycle,"READY");
  else assert(["DELETED","DELETE_PENDING"].includes(asset.lifecycle));
});

test("verification completing after cleanup cannot resurrect a retired asset", async () => {
  const fixture=await imageFixture("cleanup-verify-race@example.test"),{session,property,bytes}=fixture;
  const intent=await images.authorize(session.user,session.token,property.id,{fileName:"front.png",byteSize:bytes.length,mimeType:"image/png"});
  await directMockUpload(intent, bytes);
  let release!:()=>void,entered!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  const originalInspect=cloudinary.inspect.bind(cloudinary);
  cloudinary.inspect=async publicId=>{const result=await originalInspect(publicId);entered();await gate;return result;};
  const attempt=images.verify(session.user,session.token,property.id,intent.assetId);
  // Attach the rejection handler immediately while the provider call is deliberately pending.
  const rejected=assert.rejects(attempt,denied(409));
  try{
    await waiting;
    await db.cloudinaryAsset.update({where:{id:intent.assetId},data:{createdAt:new Date(imageTime-86400_000),authorizedUntil:new Date(imageTime-86400_000+600000),deleteAfter:new Date(imageTime-1)}});
    await images.cleanup();
    release();await rejected;
    assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({where:{id:intent.assetId}})).lifecycle,"DELETED");
  }finally{release();cloudinary.inspect=originalInspect;}
});

test("Next BFF authorizes signed property and profile uploads without receiving image bytes", { timeout: 60_000 }, async () => {
  const { session, property, bytes } = await imageFixture("direct-bff-owner@example.test");
  const frontend = resolve("../frontend");
  const isolatedFrontend = await mkdtemp(join(tmpdir(), "prime-haven-upload-bff-"));
  for (const name of ["src", "public", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "next-env.d.ts"])
    await cp(resolve(frontend, name), resolve(isolatedFrontend, name), { recursive: true });
  await symlink(resolve(frontend, "node_modules"), resolve(isolatedFrontend, "node_modules"), "junction");
  const reserve = createServer(), base = await listen(reserve), port = new URL(base).port;
  await close(reserve);
  bff = base;
  next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", port], {
    cwd: isolatedFrontend, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, APP_ORIGIN: origin, SITE_URL: origin,
      API_BASE_URL: api, BFF_SHARED_SECRET: key, AUTH_ALLOW_LOCAL_HTTP: "true" },
  });
  let startupError = "";
  next.stderr?.on("data", chunk => { startupError = (startupError + String(chunk)).slice(-2000); });
  next.stdout?.on("data", chunk => { startupError = (startupError + String(chunk)).slice(-2000); });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 200; attempt++) {
      if (next.exitCode !== null) throw new Error(`Next development server exited before ready: ${startupError}`);
      try { await fetch(bff + "/api/v1/me"); ready = true; break; }
      catch { await new Promise(resolveDelay => setTimeout(resolveDelay, 100)); }
    }
    assert(ready);
    const headers = { Origin: origin, "X-Prime-Haven-CSRF": "1", "Content-Type": "application/json",
      Cookie: `__Host-ph-session=${session.token}` };
    const input = JSON.stringify({ fileName: "front.png", byteSize: bytes.length, mimeType: "image/png" });
    const rejectedOrigin = await fetch(bff + `/api/v1/properties/${property.id}/uploads`, { method: "POST", headers: { ...headers, Origin: "https://evil.test" }, body: input });
    assert.equal(rejectedOrigin.status, 403, startupError);
    const authorized = await fetch(bff + `/api/v1/properties/${property.id}/uploads`, { method: "POST", headers, body: input });
    assert.equal(authorized.status, 201);
    const intent = (await authorized.json()).data;
    assert.equal(intent.uploadUrl, "https://api.cloudinary.com/v1_1/mock-cloud/image/upload");
    assert.equal(intent.parameters.public_id, `properties/${property.id}/${intent.assetId}`);
    assert.equal("uploadAuthorization" in intent.parameters, false);
    await directMockUpload(intent, bytes);
    const verified = await fetch(bff + `/api/v1/properties/${property.id}/uploads/${intent.assetId}/verification`, { method: "POST", headers, body: "{}" });
    assert.equal(verified.status, 200);
    assert.equal((await verified.json()).data.state, "READY");

    const me = await fetch(bff + "/api/v1/me", { headers });
    const photoHeaders = { ...headers, "If-Match": me.headers.get("ETag")! };
    const profileIntentResponse = await fetch(bff + "/api/v1/me/photo/uploads", { method: "POST", headers: photoHeaders, body: input });
    assert.equal(profileIntentResponse.status, 201);
    const profileIntent = (await profileIntentResponse.json()).data;
    assert.match(profileIntent.parameters.public_id, new RegExp(`^profiles/${session.user.id}/${profileIntent.assetId}$`));
    await directMockUpload(profileIntent, bytes, new Date());
    const photo = await fetch(bff + `/api/v1/me/photo/uploads/${profileIntent.assetId}/verification`, { method: "POST", headers: photoHeaders, body: "{}" });
    assert.equal(photo.status, 200);
    assert((await photo.json()).data.photoUrl);
  } finally {
    if (next && next.exitCode === null && next.signalCode === null) {
      const exited = once(next, "exit"); next.kill(); await exited;
    }
    next = undefined;
    await unlink(resolve(isolatedFrontend, "node_modules"));
    await rm(isolatedFrontend, { recursive: true, force: true });
  }
});

test("real Next BFF sets secure host-only cookie, strips secrets, enforces CSRF and forwards only the cookie credential", { timeout: 40_000 }, async () => {
  // Restore wall clock before issuing browser cookies after expiry tests used a fake clock.
  time = Date.now();
  const frontend = resolve("../frontend");
  await access(resolve(frontend, ".next/BUILD_ID"));
  const reserve = createServer();
  const base = await listen(reserve);
  const port = new URL(base).port;
  await close(reserve);
  bff = base;
  next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", port], {
    cwd: frontend, windowsHide: true, stdio: "ignore", env: { ...process.env, APP_ORIGIN: origin, SITE_URL: origin,
      API_BASE_URL: api, BFF_SHARED_SECRET: key, AUTH_ALLOW_LOCAL_HTTP: "true" },
  });
  let ready = false;
  for (let attempt=0; attempt<150; attempt++) {
    if (next.exitCode !== null) throw new Error("Next test server exited before ready.");
    try { await fetch(bff+"/api/v1/me"); ready=true; break; } catch { await new Promise(resolveDelay=>setTimeout(resolveDelay,100)); }
  }
  assert(ready, "Build frontend before running authentication tests.");
  const activationPage = await fetch(bff + "/activate");
  assert.equal(activationPage.status, 200);
  assert.match(activationPage.headers.get("cache-control") ?? "", /no-store/);
  const activationHtml = await activationPage.text();
  assert.match(activationHtml, /name="robots" content="[^"]*noindex/);
  assert.match(activationHtml, /name="referrer" content="no-referrer"/);
  assert.match(activationHtml, /This invitation is unavailable/);
  const formPage = await fetch(bff + "/activate?token=" + "a".repeat(43));
  const formHtml = await formPage.text();
  assert.match(formHtml, /Create password/);
  assert.match(formHtml, /Confirm password/);
  assert.match(formHtml, /Very long passwords with emoji or accented letters may need shortening/);
  const body = JSON.stringify({ email:"admin@example.test",password });
  const headers = { "Content-Type":"application/json", "Origin":origin,"X-Prime-Haven-CSRF":"1", "Sec-Fetch-Site":"same-origin" };
  assert.equal((await fetch(bff+"/api/v1/auth/sign-in", { method:"POST", headers:{"Content-Type":"application/json"},body })).status,403);
  assert.equal((await fetch(bff+"/api/v1/auth/sign-in", { method:"POST", headers:{...headers,Origin:"https://evil.test"},body })).status,403);
  assert.equal((await fetch(bff+"/api/v1/auth/sign-in", { method:"POST", headers:{...headers,"X-Prime-Haven-CSRF":""},body })).status,403);
  assert.equal((await fetch(bff+"/api/v1/auth/sign-in", { method:"POST", headers:{...headers,"Sec-Fetch-Site":"same-site"},body })).status,403);
  const response = await fetch(bff+"/api/v1/auth/sign-in", { method:"POST",headers,body });
  assert.equal(response.status,200);
  const cookie = response.headers.get("Set-Cookie")!;
  assert.match(cookie,/^__Host-ph-session=/);
  for (const attribute of [/HttpOnly/i,/Secure/i,/SameSite=strict/i,/Path=\//i]) assert.match(cookie,attribute);
  assert(!/Domain=/i.test(cookie));
  assert.equal(response.headers.get("X-Session-Token"),null);
  assert.equal(response.headers.get("X-Session-Expires"),null);
  const sessionCookie = cookie.split(";")[0];
  assert.equal((await fetch(bff+"/api/v1/me", {headers:{Cookie:sessionCookie+"; "+sessionCookie}})).status,400);
  assert.equal((await fetch(bff+"/api/v1/auth/sign-in", {method:"POST",headers,body:JSON.stringify({padding:"x".repeat(9000)})})).status,413);
  const me = await fetch(bff+"/api/v1/me", {headers:{Cookie:sessionCookie,Authorization:"Bearer attacker","X-BFF-Key":"attacker"}});
  assert.equal(me.status,200);
  assert.equal((await me.json()).data.id,adminId);
  assert.match(me.headers.get("Cache-Control")!,/no-store/);
  assert.equal((await fetch(bff+"/api/v1/me", {headers:{Authorization:"Bearer attacker"}})).status,401);
  const adminCookie = { ...headers, Cookie: sessionCookie };
  const deniedCreate = await fetch(bff+"/api/v1/admin/agents", { method:"POST",headers,body:JSON.stringify({name:"No Session",email:"bff-denied@example.test",phone:"+2348000000020"}) });
  assert.equal(deniedCreate.status,401);
  const createAgent = await fetch(bff+"/api/v1/admin/agents", { method:"POST",headers:adminCookie,body:JSON.stringify({name:"BFF Agent",email:"bff-agent@example.test",phone:"+2348000000021"}) });
  assert.equal(createAgent.status,201);
  const createResult = await createAgent.json();
  const bffAgentId = createResult.data.agent.id as string;
  const firstInvitationToken = sentInvitationEmails.at(-1)!.token;
  assert(!JSON.stringify(createResult).includes(firstInvitationToken));
  const resend = await fetch(bff+`/api/v1/admin/agents/${bffAgentId}/invitations`, { method:"POST",headers:{...adminCookie,"If-Match":createResult.data.agent.etag},body:"{}" });
  assert.equal(resend.status,202);
  const replacementToken = sentInvitationEmails.at(-1)!.token;
  assert.notEqual(replacementToken, firstInvitationToken);
  const activate = await fetch(bff+"/api/v1/auth/invitation-acceptances", { method:"POST",headers,body:JSON.stringify({token:replacementToken,password}) });
  assert.equal(activate.status,204);
  const resetRequest = await fetch(bff+"/api/v1/auth/password-reset-requests", { method:"POST", headers, body:JSON.stringify({email:"bff-agent@example.test"}) });
  assert.equal(resetRequest.status,202);
  await service.waitForResetDeliveries();
  const resetToken = resetEmails.at(-1)!.token;
  assert.equal((await fetch(bff+"/api/v1/auth/password-resets", { method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({token:resetToken,newPassword:password+"bff"}) })).status,403);
  const reset = await fetch(bff+"/api/v1/auth/password-resets", { method:"POST", headers,body:JSON.stringify({token:resetToken,newPassword:password+"bff"}) });
  assert.equal(reset.status,204);
  assert.match(reset.headers.get("Set-Cookie")!,/Max-Age=0/);
  const newLogin = await fetch(bff+"/api/v1/auth/sign-in", { method:"POST", headers,body:JSON.stringify({email:"bff-agent@example.test",password:password+"bff"}) });
  assert.equal(newLogin.status,200);
  const newCookie = newLogin.headers.get("Set-Cookie")!.split(";")[0];
  assert.equal((await fetch(bff+"/api/v1/me/password", { method:"PUT",headers,body:JSON.stringify({currentPassword:password+"bff",newPassword:password+"final"}) })).status,401);
  const change = await fetch(bff+"/api/v1/me/password", { method:"PUT",headers:{...headers,Cookie:newCookie},body:JSON.stringify({currentPassword:password+"bff",newPassword:password+"final"}) });
  assert.equal(change.status,204);
  assert.match(change.headers.get("Set-Cookie")!,/Max-Age=0/);
  assert.equal((await fetch(bff+"/api/v1/me", {headers:{Cookie:newCookie}})).status,401);
  const propertyLogin = await fetch(bff+"/api/v1/auth/sign-in", {method:"POST",headers,body:JSON.stringify({email:"bff-agent@example.test",password:password+"final"})});
  assert.equal(propertyLogin.status,200);
  const propertyCookie = propertyLogin.headers.get("Set-Cookie")!.split(";")[0];
  const propertyHeaders = {...headers,Cookie:propertyCookie};
  assert.equal((await fetch(bff+"/api/v1/agent/properties",{method:"POST",headers:{...headers,Cookie:sessionCookie},body:"{}"})).status,403);
  assert.equal((await fetch(bff+"/api/v1/agent/properties",{method:"POST",headers:{...propertyHeaders,Origin:"https://evil.test"},body:"{}"})).status,403);
  const propertyCreate = await fetch(bff+"/api/v1/agent/properties",{method:"POST",headers:propertyHeaders,body:JSON.stringify({content:{title:"BFF property draft",exactAddress:"Private test address",showExactAddress:false}})});
  assert.equal(propertyCreate.status,201);
  assert.equal(propertyCreate.headers.get("X-Session-Token"),null);
  const propertyDraft = (await propertyCreate.json()).data;
  const propertyRead = await fetch(bff+"/api/v1/agent/properties/"+propertyDraft.id,{headers:propertyHeaders});
  assert.equal(propertyRead.status,200); assert.match(propertyRead.headers.get("Cache-Control")!,/no-store/);
  const propertyEdit = await fetch(bff+"/api/v1/agent/properties/"+propertyDraft.id,{method:"PATCH",headers:{...propertyHeaders,"If-Match":propertyDraft.etag},body:JSON.stringify({content:{priceNaira:"123456789012345"}})});
  assert.equal(propertyEdit.status,200); assert.equal((await propertyEdit.json()).data.content.priceNaira,"123456789012345");
  const dashboard = await fetch(bff+"/api/v1/agent/dashboard", {headers:propertyHeaders});
  assert.equal(dashboard.status,200); assert.equal((await dashboard.json()).data.countsByStatus.DRAFT,1);
  const preview = await fetch(bff+"/api/v1/properties/"+propertyDraft.id+"/preview", {headers:propertyHeaders});
  assert.equal(preview.status,200); assert.equal(preview.headers.get("X-Robots-Tag"),"noindex, nofollow");
  assert.equal((await preview.json()).data.isPreview,true);
  const ownProfile = await fetch(bff+"/api/v1/me", {headers:propertyHeaders});
  const profileHeaders = {...propertyHeaders,"If-Match":ownProfile.headers.get("ETag")!};
  assert.equal((await fetch(bff+"/api/v1/me",{method:"PATCH",headers:{...profileHeaders,Origin:"https://evil.test"},body:JSON.stringify({biography:"Fictional profile"})})).status,403);
  const profileUpdate = await fetch(bff+"/api/v1/me",{method:"PATCH",headers:profileHeaders,body:JSON.stringify({biography:"Fictional profile"})});
  assert.equal(profileUpdate.status,200); assert.equal((await profileUpdate.json()).data.biography,"Fictional profile");
  const photoBytes = await sharp({create:{width:2,height:2,channels:3,background:"#334455"}}).png().toBuffer();
  const photoHeaders = {Origin:origin,"X-Prime-Haven-CSRF":"1",Cookie:propertyCookie,"If-Match":profileUpdate.headers.get("ETag")!};
  const photoAuthorization = await fetch(bff+"/api/v1/me/photo/uploads",{method:"POST",headers:{...photoHeaders,"Content-Type":"application/json"},
    body:JSON.stringify({fileName:"portrait.png",byteSize:photoBytes.length,mimeType:"image/png"})});
  assert.equal(photoAuthorization.status,201);
  const photoIntent=(await photoAuthorization.json()).data;
  await directMockUpload(photoIntent,photoBytes,new Date());
  const photoUpload = await fetch(bff+`/api/v1/me/photo/uploads/${photoIntent.assetId}/verification`,{method:"POST",headers:{...photoHeaders,"Content-Type":"application/json"},body:"{}"});
  assert.equal(photoUpload.status,200); assert((await photoUpload.json()).data.photoUrl); assert.equal(photoUpload.headers.get("X-Session-Token"),null);
  const propertyCopy = await fetch(bff+"/api/v1/agent/properties/"+propertyDraft.id+"/duplicates",{method:"POST",headers:propertyHeaders,body:"{}"});
  assert.equal(propertyCopy.status,201);
  const propertyList = await fetch(bff+"/api/v1/agent/properties?status=DRAFT&pageSize=1",{headers:propertyHeaders});
  assert.equal(propertyList.status,200); assert.equal((await propertyList.json()).pagination.total,2);
  assert.equal((await fetch(bff+"/api/v1/agent/properties?ownerId="+adminId,{headers:propertyHeaders})).status,400);
  assert.equal((await fetch(bff+"/api/v1/agent/properties",{headers:{Authorization:`Bearer ${propertyCookie}`}})).status,401);
  const imageBytes=await sharp({create:{width:2,height:2,channels:3,background:"#112233"}}).png().toBuffer();
  const imageAuthorize=await fetch(bff+`/api/v1/properties/${propertyDraft.id}/uploads`,{method:"POST",headers:propertyHeaders,
    body:JSON.stringify({fileName:"front.png",byteSize:imageBytes.length,mimeType:"image/png"})});
  assert.equal(imageAuthorize.status,201);
  const imageIntent=(await imageAuthorize.json()).data;
  await directMockUpload(imageIntent,imageBytes);
  const imageVerify=await fetch(bff+`/api/v1/properties/${propertyDraft.id}/uploads/${imageIntent.assetId}/verification`,{method:"POST",headers:propertyHeaders,body:"{}"});
  assert.equal(imageVerify.status,200);
  const latestProperty=(await(await fetch(bff+"/api/v1/agent/properties/"+propertyDraft.id,{headers:propertyHeaders})).json()).data;
  const imageGallery=await fetch(bff+`/api/v1/properties/${propertyDraft.id}/images`,{method:"PUT",headers:{...propertyHeaders,"If-Match":latestProperty.etag},
    body:JSON.stringify({gallery:[galleryItem(imageIntent.assetId,true)]})});
  assert.equal(imageGallery.status,200);
  const galleryResult=(await imageGallery.json()).data;
  assert.equal(galleryResult.gallery.length,1);assert.equal(galleryResult.gallery[0].isCover,true);
  assert.equal((await(await fetch(bff+"/api/v1/agent/properties/"+propertyDraft.id,{headers:propertyHeaders})).json()).data.gallery.length,1);
  assert.equal((await fetch(bff+`/api/v1/properties/${propertyDraft.id}/uploads`,{method:"POST",headers:{...propertyHeaders,Origin:"https://evil.test"},body:"{}"})).status,403);
  const bffSubmissionFixture = await moderationFixture("bff-submission@example.test");
  const bffLogin = await fetch(bff+"/api/v1/auth/sign-in", { method:"POST",headers,body:JSON.stringify({email:bffSubmissionFixture.user.email,password}) });
  assert.equal(bffLogin.status,200);
  const submissionHeaders = {...headers,Cookie:bffLogin.headers.get("Set-Cookie")!.split(";")[0],"If-Match":bffSubmissionFixture.property.etag};
  const submitUrl=bff+"/api/v1/agent/properties/"+bffSubmissionFixture.property.id+"/submissions";
  assert.equal((await fetch(submitUrl,{method:"POST",headers:{...submissionHeaders,Origin:"https://evil.test"},body:JSON.stringify(bffSubmissionFixture.submission)})).status,403);
  const submitted=await fetch(submitUrl,{method:"POST",headers:submissionHeaders,body:JSON.stringify(bffSubmissionFixture.submission)});
  assert.equal(submitted.status,200);
  const pending=(await submitted.json()).data; assert.equal(pending.status,"PENDING_REVIEW");
  assert.equal((await fetch(bff+"/api/v1/admin/properties",{headers:submissionHeaders})).status,403);
  const moderationHeaders={...headers,Cookie:sessionCookie};
  const queueResponse=await fetch(bff+"/api/v1/admin/properties?status=PENDING_REVIEW&ownerId="+bffSubmissionFixture.user.id,{headers:moderationHeaders});
  assert.equal(queueResponse.status,200); assert.equal((await queueResponse.json()).data[0].id,pending.id);
  const inspect=await fetch(bff+"/api/v1/admin/properties/"+pending.id,{headers:moderationHeaders});
  assert.equal(inspect.status,200); assert.equal(inspect.headers.get("ETag"),pending.etag);
  const statusUrl=bff+"/api/v1/admin/properties/"+pending.id+"/status";
  assert.equal((await fetch(statusUrl,{method:"PATCH",headers:{...moderationHeaders,"If-Match":bffSubmissionFixture.property.etag},body:JSON.stringify({status:"PUBLISHED"})})).status,412);
  const publication=await fetch(statusUrl,{method:"PATCH",headers:{...moderationHeaders,"If-Match":pending.etag},body:JSON.stringify({status:"PUBLISHED"})});
  assert.equal(publication.status,200); const published=(await publication.json()).data; assert(published.slug);assert(published.publishedAt);
  assert.match(publication.headers.get("Cache-Control")!,/no-store/);assert.equal(publication.headers.get("X-Session-Token"),null);
  const underOffer=await fetch(bff+"/api/v1/agent/properties/"+pending.id+"/status",{method:"PATCH",headers:{...submissionHeaders,"If-Match":published.etag},body:JSON.stringify({status:"UNDER_OFFER"})});
  assert.equal(underOffer.status,200);const underOfferData=(await underOffer.json()).data;assert.equal(underOfferData.status,"UNDER_OFFER");
  const publicList=await fetch(bff+"/api/v1/public/properties?id="+pending.id,{headers:{Authorization:"Bearer ignored-public-header",Cookie:"ph-session=ignored"}});
  assert.equal(publicList.status,200);assert.equal((await publicList.json()).data[0].slug,published.slug);
  const publicDetail=await fetch(bff+"/api/v1/public/properties/"+published.slug);
  assert.equal(publicDetail.status,200);assert.match(publicDetail.headers.get("Cache-Control")!,/no-store/);
  const publicData=(await publicDetail.json()).data;assert(!("exactAddress" in publicData));assert(!("ownerId" in publicData));assert(!("email" in publicData.agent));assert(!("assetId" in publicData.images[0]));
  assert.equal(publicData.conceptNotice,"Concept project: listings are fictional");
  const publicSimilar=await fetch(bff+"/api/v1/public/properties/"+published.slug+"/similar");assert.equal(publicSimilar.status,200);
  assert.equal((await fetch(bff+"/api/v1/public/amenities")).status,200);
  assert.equal((await fetch(bff+"/api/v1/public/settings")).status,503);
  const siteMap=await fetch(bff+"/api/v1/public/sitemap");assert.equal(siteMap.status,200);assert((await siteMap.json()).data.some((row:{slug:string})=>row.slug===published.slug));
  const invalidPublicFilter=await fetch(bff+"/api/v1/public/properties?sort=privateField");assert.equal(invalidPublicFilter.status,422);
  const publicError=(await invalidPublicFilter.json()).error;assert.equal(publicError.code,"VALIDATION_FAILED");assert.equal(publicError.fields[0].path,"sort");
  assert.equal((await fetch(bff+"/api/v1/public/properties?ownerId="+adminId)).status,400);
  const viewUrl=bff+"/api/v1/public/properties/"+published.slug+"/views";
  assert.equal((await fetch(viewUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,403);
  assert.equal((await fetch(viewUrl,{method:"POST",headers,body:JSON.stringify({viewCount:999})})).status,400);
  const viewed=await fetch(viewUrl,{method:"POST",headers,body:"{}"});assert.equal(viewed.status,200);assert.equal((await viewed.json()).data.viewCount,"1");
  const inquiryInput={propertyId:pending.id,name:"Fictional BFF visitor",phone:"08012345678",email:"bff-visitor@example.test",message:"Fictional BFF inquiry about this property",inquiryType:"GENERAL",consent:true,website:""};
  const inquiryUrl=bff+"/api/v1/public/inquiries";
  assert.equal((await fetch(inquiryUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(inquiryInput)})).status,403);
  const inquiryCreated=await fetch(inquiryUrl,{method:"POST",headers,body:JSON.stringify(inquiryInput)});assert.equal(inquiryCreated.status,201);
  const inquiryId=(await inquiryCreated.json()).data.id;await inquiries.notifications.waitForDeliveries();
  const inquiryPath=bff+"/api/v1/inquiries/"+inquiryId;
  assert.equal((await fetch(inquiryPath)).status,401);
  const inquiryRead=await fetch(inquiryPath,{headers:submissionHeaders});assert.equal(inquiryRead.status,200);
  const inquiryData=(await inquiryRead.json()).data;assert.equal(inquiryData.email,"bff-visitor@example.test");assert(!JSON.stringify(inquiryData).includes("sendToken"));
  const inquiryStatus=await fetch(inquiryPath+"/status",{method:"PATCH",headers:{...submissionHeaders,"If-Match":inquiryRead.headers.get("ETag")!},body:JSON.stringify({status:"CONTACTED"})});assert.equal(inquiryStatus.status,200);
  const noteResponse=await fetch(inquiryPath+"/notes",{method:"POST",headers:submissionHeaders,body:JSON.stringify({body:"Fictional private BFF note"})});assert.equal(noteResponse.status,201);
  assert.equal((await fetch(inquiryPath+"/notes",{headers:submissionHeaders})).status,200);
  assert.equal((await fetch(bff+"/api/v1/agent/inquiries?status=CONTACTED",{headers:submissionHeaders})).status,200);
  assert.equal((await fetch(bff+"/api/v1/admin/inquiries",{headers:moderationHeaders})).status,200);
  assert.equal((await fetch(bff+"/api/v1/admin/inquiries/"+inquiryId+"/notifications",{headers:submissionHeaders})).status,403);
  const notificationsResponse=await fetch(bff+"/api/v1/admin/inquiries/"+inquiryId+"/notifications",{headers:moderationHeaders});assert.equal(notificationsResponse.status,200);
  const notificationData=(await notificationsResponse.json()).data;assert.equal(notificationData.length,3);assert(!JSON.stringify(notificationData).includes("sendToken"));
  const failedNotification=notificationData.find((item:{status:string})=>item.status==="FAILED");assert(failedNotification);
  const retryResponse=await fetch(bff+"/api/v1/admin/inquiries/"+inquiryId+"/notifications/"+failedNotification.id+"/retries",{method:"POST",headers:moderationHeaders,body:"{}"});assert.equal(retryResponse.status,202);
  const unpublished=await fetch(statusUrl,{method:"PATCH",headers:{...moderationHeaders,"If-Match":underOfferData.etag},body:JSON.stringify({status:"DRAFT",reason:"Fictional test unpublication"})});assert.equal(unpublished.status,200);
  const unavailable=await fetch(bff+"/api/v1/public/properties/"+published.slug);assert.equal(unavailable.status,200);assert.match(unavailable.headers.get("X-Robots-Tag")!,/noindex/);
  assert.deepEqual((await unavailable.json()).data,{availability:"UNAVAILABLE",noindex:true,message:"This property is unavailable."});
  assert.equal((await fetch(bff+"/api/v1/public/properties/"+propertyDraft.id)).status,404);

  // Remaining administration routes through the real built Next.js BFF.
  assert.equal((await fetch(bff+"/api/v1/admin/agents",{headers:propertyHeaders})).status,403);
  const agentsResponse=await fetch(bff+"/api/v1/admin/agents?activated=true&pageSize=1",{headers:adminCookie});assert.equal(agentsResponse.status,200);
  assert(!JSON.stringify(await agentsResponse.json()).includes("passwordHash"));
  const accountResponse=await fetch(bff+"/api/v1/admin/agents/"+bffAgentId,{headers:adminCookie});assert.equal(accountResponse.status,200);
  await initializeFictionalSettings(db, "local");
  const settingsResponse=await fetch(bff+"/api/v1/admin/settings",{headers:adminCookie});assert.equal(settingsResponse.status,200);
  const settingsEtag=settingsResponse.headers.get("etag")!;
  assert.equal((await fetch(bff+"/api/v1/admin/settings",{method:"PATCH",headers:{...adminCookie,Origin:"https://evil.test","If-Match":settingsEtag},body:JSON.stringify({address:"Fictional agency address"})})).status,403);
  const settingsChanged=await fetch(bff+"/api/v1/admin/settings",{method:"PATCH",headers:{...adminCookie,"If-Match":settingsEtag},body:JSON.stringify({address:"Fictional agency address"})});assert.equal(settingsChanged.status,200);
  assert.equal((await fetch(bff+"/api/v1/public/settings")).status,200);
  const amenityResponse=await fetch(bff+"/api/v1/admin/amenities",{method:"POST",headers:adminCookie,body:JSON.stringify({name:"Fictional BFF amenity"})});assert.equal(amenityResponse.status,201);
  const amenityData=(await amenityResponse.json()).data;
  assert.equal((await fetch(bff+"/api/v1/admin/amenities/"+amenityData.id,{method:"PATCH",headers:{...adminCookie,"If-Match":amenityData.etag},body:JSON.stringify({isActive:false})})).status,200);
  assert.equal((await fetch(bff+"/api/v1/admin/amenities?isActive=false",{headers:adminCookie})).status,200);
  const badgeUrl=bff+"/api/v1/admin/properties/"+propertyDraft.id+"/badges";
  const badgeResponse=await fetch(badgeUrl,{method:"PATCH",headers:{...adminCookie,"If-Match":galleryResult.etag},body:JSON.stringify({verified:true})});assert.equal(badgeResponse.status,200);
  const badgeData=(await badgeResponse.json()).data;assert(badgeData.verified);
  const directEdit=await fetch(bff+"/api/v1/admin/properties/"+propertyDraft.id,{method:"PATCH",headers:{...adminCookie,"If-Match":badgeData.etag},body:JSON.stringify({content:{priceNaira:"2000000"}})});assert.equal(directEdit.status,405);
  const ownerChange=await fetch(bff+"/api/v1/admin/properties/"+propertyDraft.id+"/owner",{method:"PATCH",headers:{...adminCookie,"If-Match":badgeData.etag},body:JSON.stringify({ownerId:bffSubmissionFixture.user.id})});assert.equal(ownerChange.status,200);
  assert.equal((await fetch(bff+"/api/v1/agent/properties/"+propertyDraft.id,{headers:propertyHeaders})).status,404);
  const copiedData=(await propertyCopy.json()).data;
  assert.equal((await fetch(bff+"/api/v1/admin/properties/"+copiedData.id,{method:"DELETE",headers:{...adminCookie,"If-Match":copiedData.etag}})).status,204);
  const ownDelete=await fetch(bff+"/api/v1/agent/properties",{method:"POST",headers:propertyHeaders,body:"{}"});const ownDeleteData=(await ownDelete.json()).data;
  assert.equal((await fetch(bff+"/api/v1/agent/properties/"+ownDeleteData.id,{method:"DELETE",headers:{...propertyHeaders,"If-Match":ownDeleteData.etag}})).status,204);
  const statusAccount=(await accountResponse.json()).data;
  const deactivate=await fetch(bff+"/api/v1/admin/agents/"+bffAgentId+"/account-status",{method:"PATCH",headers:{...adminCookie,"If-Match":statusAccount.etag},body:JSON.stringify({accountStatus:"DEACTIVATED",mode:"NORMAL"})});assert.equal(deactivate.status,200);
  const inactiveData=(await deactivate.json()).data;
  assert.equal((await fetch(bff+"/api/v1/me",{headers:propertyHeaders})).status,401);
  assert.equal((await fetch(bff+"/api/v1/admin/agents/"+bffAgentId+"/account-status",{method:"PATCH",headers:{...adminCookie,"If-Match":inactiveData.etag},body:JSON.stringify({accountStatus:"ACTIVE"})})).status,200);
  const auditResponse=await fetch(bff+"/api/v1/admin/audit-logs?action=PROPERTY_DELETED&pageSize=1",{headers:adminCookie});assert.equal(auditResponse.status,200);
  const auditData=(await auditResponse.json()).data;assert.equal(auditData.length,1);assert(!("propertyId" in auditData[0]));

  await inquiries.notifications.waitForDeliveries();
  const deletionRead=await fetch(inquiryPath,{headers:adminCookie});assert.equal(deletionRead.status,200);
  const deletionEtag=deletionRead.headers.get("ETag")!;
  const deletionUrl=bff+"/api/v1/admin/inquiries/"+inquiryId;
  const invalidDeletionBody=JSON.stringify({verification:{confirmed:true,reference:"x".repeat(43)}});
  assert.equal((await fetch(deletionUrl,{method:"DELETE",headers:{...adminCookie,Origin:"https://evil.test","If-Match":deletionEtag},body:invalidDeletionBody})).status,403);
  assert.equal((await fetch(deletionUrl,{method:"DELETE",headers:headers,body:invalidDeletionBody})).status,401);
  assert.equal((await fetch(deletionUrl,{method:"DELETE",headers:{...submissionHeaders,"If-Match":deletionEtag},body:invalidDeletionBody})).status,403);
  assert.equal((await fetch(deletionUrl,{method:"DELETE",headers:{...adminCookie,"If-Match":deletionEtag},body:invalidDeletionBody})).status,422);
  const deletionProof=await inquiries.privacy.authorizeDeletion(adminId,inquiryId,deletionEtag);
  assert.equal(await db.inquiryDuplicateGuard.count({where:{inquiryId}}),1);
  const deletedInquiry=await fetch(deletionUrl,{method:"DELETE",headers:{...adminCookie,"If-Match":deletionEtag},body:JSON.stringify({verification:{confirmed:true,reference:deletionProof.reference}})});
  assert.equal(deletedInquiry.status,204);assert.match(deletedInquiry.headers.get("Cache-Control")!,/no-store/);assert.equal(deletedInquiry.headers.get("X-Session-Token"),null);
  assert.equal((await fetch(inquiryPath,{headers:adminCookie})).status,404);assert.equal(await db.inquiryDuplicateGuard.count({where:{inquiryId}}),0);

  assert.equal((await fetch(bff+"/api/v1/auth/sign-out",{method:"POST",headers:{...headers,Cookie:sessionCookie},body:"{}"})).status,204);
  const replay = await fetch(bff+"/api/v1/me", {headers:{Cookie:sessionCookie}});
  assert.equal(replay.status,401);
  assert.match(replay.headers.get("Set-Cookie")!,/Max-Age=0/);
});

const completeHouse = {
  title: "Fictional family home in Lagos", description: "A fictional test property with bright rooms and a sheltered entrance for local workflow verification.",
  purpose: "FOR_SALE" as const, propertyType: "HOUSE" as const, priceNaira: "25000000", negotiable: false,
  state: "Lagos" as const, city: "Ikeja", neighbourhood: "Test neighbourhood", exactAddress: "12 Fictional Test Street", showExactAddress: false,
  bedrooms: 3, bathrooms: 2, toilets: 3, furnishing: "UNFURNISHED" as const, parkingSpaces: 1,
};
async function moderationFixture(email: string) {
  const fixture = await imageFixture(email);
  const gallery = [];
  for (let index = 0; index < 3; index++) gallery.push(galleryItem(await readyImage(fixture), index === 0));
  return { ...fixture, submission: { content: completeHouse, amenityIds: [] as string[], gallery } };
}

test("submission, oldest-first moderation, rejection and first approval preserve private current content", async () => {
  const f = await moderationFixture("moderation-owner@example.test"), properties = new PropertyService(db);
  const admin = await loginSession("admin@example.test", password);
  let row = await properties.submit(f.session.user, f.session.token, f.property.id, f.submission, f.property.etag);
  assert.equal(row.status, "PENDING_REVIEW"); assert(row.submittedAt); assert.equal(row.slug, null); assert.equal(row.publishedAt, null);
  assert.equal(row.gallery.length, 3); assert.equal(row.content.showExactAddress, false);
  await assert.rejects(properties.edit(f.session.user, f.session.token, row.id, { content: { title: "Pending overwrite attempt" } }, row.etag), denied(409));
  const queue = await properties.adminList(admin.user, admin.token, new URLSearchParams({ status: "PENDING_REVIEW", ownerId: f.user.id }));
  assert.equal(queue.pagination.total, 1); assert.equal(queue.data[0].id, row.id);
  assert.equal((await properties.adminRead(admin.user, admin.token, row.id)).content.exactAddress, completeHouse.exactAddress);
  for (const reason of [undefined, "", "   ", "x".repeat(1001)]) {
    await assert.rejects(properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT", ...(reason === undefined ? {} : { reason }) }, row.etag, true), denied(422));
  }
  const reason = "Please clarify the supplied property information.";
  const rejected = await properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT", reason }, row.etag, true);
  assert.equal(rejected.status, "DRAFT"); assert("rejectionReason" in rejected); assert.equal(rejected.rejectionReason, reason);
  assert.equal((await properties.list(f.session.user, f.session.token, new URLSearchParams({ rejectedOnly: "true" }))).pagination.total, 1);
  assert("etag" in rejected);
  row = await properties.submit(f.session.user, f.session.token, row.id, f.submission, rejected.etag);
  assert.equal(row.rejectionReason, null);
  const approved = await properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true);
  assert("slug" in approved); assert.equal(approved.slug, generatePropertySlug(completeHouse.title, row.reference)); assert(approved.publishedAt);
  assert.equal(approved.verified, false); assert.equal(approved.featured, false);
  const audits = await db.auditLog.findMany({ where: { propertyId: row.id } });
  assert(audits.some(event => event.action === "PROPERTY_SUBMITTED")); assert(audits.some(event => event.action === "PROPERTY_APPROVED"));
  assert(audits.some(event => event.action === "PROPERTY_REJECTED"));
  for (const event of audits) for (const privateValue of [reason, completeHouse.exactAddress, completeHouse.title]) assert(!event.summary.includes(privateValue));
});

test("invalid complete submissions report missing fields and leave stored draft or public content unchanged", async () => {
  const f = await moderationFixture("submission-validation@example.test"), properties = new PropertyService(db);
  const admin = await loginSession("admin@example.test", password);
  await assert.rejects(properties.submit(f.session.user, f.session.token, f.property.id, { content: {}, amenityIds: [], gallery: [] }, f.property.etag), error => {
    assert(error instanceof ApiError); assert.equal(error.status, 422);
    const paths = error.fields!.map(field => field.path);
    for (const field of ["title", "description", "purpose", "propertyType", "priceNaira", "negotiable", "state", "city", "neighbourhood", "exactAddress"]) assert(paths.includes("content." + field));
    assert(paths.includes("gallery")); return true;
  });
  for (const content of [
    { ...completeHouse, bedrooms: null }, { ...completeHouse, purpose: "FOR_RENT", rentPeriod: null },
    { title: completeHouse.title, description: completeHouse.description, purpose: "FOR_SALE", propertyType: "LAND", priceNaira: "1", negotiable: false, state: "Lagos", city: "Ikeja", neighbourhood: "Test", exactAddress: "Test" },
    { ...completeHouse, propertyType: "OFFICE", bedrooms: null, bathrooms: null, toilets: null, furnishing: null, floorAreaSqm: null },
    { ...completeHouse, priceNaira: "0" },
  ]) await assert.rejects(properties.submit(f.session.user, f.session.token, f.property.id, { ...f.submission, content }, f.property.etag), denied(422));
  for (const gallery of [f.submission.gallery.slice(0, 2), f.submission.gallery.map(item => ({ ...item, isCover: false })),
    f.submission.gallery.map(item => ({ ...item, isCover: true })), Array.from({ length: 16 }, () => f.submission.gallery[0]),
    f.submission.gallery.map(item => ({ ...item, caption: "image" }))])
    await assert.rejects(properties.submit(f.session.user, f.session.token, f.property.id, { ...f.submission, gallery }, f.property.etag), denied(422));
  assert.equal((await properties.read(f.session.user, f.session.token, f.property.id)).version, 1);
  assert.equal(await db.propertyImage.count({ where: { propertyId: f.property.id } }), 0);
  const pending = await properties.submit(f.session.user, f.session.token, f.property.id, f.submission, f.property.etag);
  const published = await properties.changeStatus(admin.user, admin.token, pending.id, { status: "PUBLISHED" }, pending.etag, true);
  assert("etag" in published);
  await assert.rejects(properties.submit(f.session.user, f.session.token, pending.id, { ...f.submission, content: { ...completeHouse, exactAddress: null } }, published.etag), denied(422));
  const unchanged = await properties.read(f.session.user, f.session.token, pending.id);
  assert.equal(unchanged.status, "PUBLISHED"); assert.equal(unchanged.etag, published.etag); assert.equal(unchanged.content.exactAddress, completeHouse.exactAddress);
});

test("Published and Under Offer edit submissions clear badges atomically and preserve original publication identity", async () => {
  const f = await moderationFixture("public-edit@example.test"), properties = new PropertyService(db);
  const admin = await loginSession("admin@example.test", password);
  let row = await properties.submit(f.session.user, f.session.token, f.property.id, f.submission, f.property.etag);
  await properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true);
  row = await properties.read(f.session.user, f.session.token, row.id);
  const slug = row.slug, date = row.publishedAt!.toISOString();
  for (const source of ["PUBLISHED", "UNDER_OFFER"] as const) {
    if (source === "UNDER_OFFER") { await properties.changeStatus(f.session.user, f.session.token, row.id, { status: source }, row.etag); row = await properties.read(f.session.user, f.session.token, row.id); }
    await db.property.update({ where: { id: row.id }, data: { featured: true, featuredAt: new Date(), verified: true, verifiedById: adminId, verifiedAt: new Date() } });
    const newAsset = await readyImage(f); // Public candidate uploads do not attach or change the live record.
    assert.equal((await properties.read(f.session.user, f.session.token, row.id)).gallery.length, 3);
    await assert.rejects(images.gallery(f.session.user, f.session.token, row.id, { gallery: f.submission.gallery }, row.etag), denied(409));
    const content = { ...completeHouse, title: "An updated fictional family home", priceNaira: source === "PUBLISHED" ? "27000000" : "29000000" };
    row = await properties.submit(f.session.user, f.session.token, row.id, { ...f.submission, content, gallery: [galleryItem(newAsset, true), ...f.submission.gallery.slice(1)] }, row.etag);
    assert.equal(row.status, "PENDING_REVIEW"); assert.equal(row.featured, false); assert.equal(row.featuredAt, null);
    assert.equal(row.verified, false); assert.equal(row.verifiedAt, null); assert.equal(row.verifiedById, null);
    assert.equal(row.slug, slug); assert.equal(row.publishedAt!.toISOString(), date);
    assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: f.submission.gallery[0].assetId } })).lifecycle, "DELETE_PENDING");
    await properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true);
    row = await properties.read(f.session.user, f.session.token, row.id);
    f.submission.gallery = row.gallery.map(item => galleryItem(item.assetId, item.isCover));
  }
  await db.property.update({ where: { id: row.id }, data: { verified: true, verifiedById: adminId, verifiedAt: new Date() } });
  row = await properties.submit(f.session.user, f.session.token, row.id, { ...f.submission, content: { ...row.content, title: "Title-only nonmaterial revision" } }, row.etag);
  assert.equal(row.verified, true);
  await properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT", reason: "Clarify the revised content" }, row.etag, true);
  row = await properties.read(f.session.user, f.session.token, row.id);
  assert.equal(row.content.title, "Title-only nonmaterial revision");
  assert.equal(row.slug, slug); assert.equal(row.publishedAt!.toISOString(), date);
});

test("moderation and submission reject unauthorized, stale, ineligible-owner and competing requests", async () => {
  const f = await moderationFixture("moderation-security@example.test"), other = await recoveryUser("moderation-other@example.test");
  const otherSession = await loginSession(other.email, password), admin = await loginSession("admin@example.test", password), properties = new PropertyService(db);
  await assert.rejects(properties.submit(otherSession.user, otherSession.token, f.property.id, f.submission, f.property.etag), denied(404));
  await assert.rejects(properties.submit(admin.user, admin.token, f.property.id, f.submission, f.property.etag), denied(403));
  await assert.rejects(properties.adminRead(f.session.user, f.session.token, f.property.id), denied(403));
  await assert.rejects(properties.submit(f.session.user, f.session.token, f.property.id, f.submission), denied(428));
  const results = await Promise.allSettled([1, 2].map(() => properties.submit(f.session.user, f.session.token, f.property.id, f.submission, f.property.etag)));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert(results.some(result => result.status === "rejected" && denied(412)(result.reason)));
  const row = await properties.read(f.session.user, f.session.token, f.property.id);
  await db.user.update({ where: { id: f.user.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date() } });
  await assert.rejects(properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true), denied(409));
  await db.user.update({ where: { id: f.user.id }, data: { accountStatus: "ACTIVE", deactivatedAt: null } });
  const competing = await Promise.allSettled([
    properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true),
    properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT", reason: "Requires clarification" }, row.etag, true),
  ]);
  assert.equal(competing.filter(result => result.status === "fulfilled").length, 1);
  assert(competing.some(result => result.status === "rejected" && denied(412)(result.reason)));
  assert.equal(await db.auditLog.count({ where: { propertyId: row.id, action: { in: ["PROPERTY_APPROVED", "PROPERTY_REJECTED"] } } }), 1);
  const h = { Authorization: "Bearer " + f.session.token };
  assert.equal((await apiFetch("/admin/properties", { headers: h })).status, 403);
  assert.equal((await apiFetch("/admin/properties/" + row.id + "/status", { method: "PATCH", headers: h, body: JSON.stringify({ status: "PUBLISHED" }) })).status, 403);
  assert.equal((await apiFetch("/agent/properties/" + row.id + "/submissions", { method: "POST", body: JSON.stringify(f.submission) })).status, 401);
  assert.equal((await apiFetch("/admin/properties?status=PENDING_REVIEW&status=DRAFT", { headers: { Authorization: "Bearer " + admin.token } })).status, 400);
});

test("approved status matrix supports withdrawal, Under Offer, close, unpublish and archival without self-approval", async () => {
  const f = await moderationFixture("status-matrix@example.test"), admin = await loginSession("admin@example.test", password), properties = new PropertyService(db);
  await assert.rejects(properties.changeStatus(f.session.user, f.session.token, f.property.id, { status: "PUBLISHED" }, f.property.etag), denied(409));
  await assert.rejects(properties.changeStatus(admin.user, admin.token, f.property.id, { status: "PUBLISHED" }, f.property.etag, true), denied(409));
  let row = await properties.submit(f.session.user, f.session.token, f.property.id, f.submission, f.property.etag);
  await properties.changeStatus(f.session.user, f.session.token, row.id, { status: "DRAFT" }, row.etag);
  row = await properties.read(f.session.user, f.session.token, row.id);
  row = await properties.submit(f.session.user, f.session.token, row.id, f.submission, row.etag);
  await properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true);
  row = await properties.read(f.session.user, f.session.token, row.id);
  for (const status of ["UNDER_OFFER", "PUBLISHED", "CLOSED"] as const) {
    await properties.changeStatus(f.session.user, f.session.token, row.id, { status }, row.etag);
    row = await properties.read(f.session.user, f.session.token, row.id); assert.equal(row.status, status);
  }
  await assert.rejects(properties.submit(f.session.user, f.session.token, row.id, f.submission, row.etag), denied(409));
  const archived = await properties.changeStatus(f.session.user, f.session.token, row.id, { status: "ARCHIVED" }, row.etag);
  assert.deepEqual(archived, { id: row.id, status: "ARCHIVED" });
  await assert.rejects(properties.read(f.session.user, f.session.token, row.id), denied(404));
  row = await properties.adminRead(admin.user, admin.token, row.id);
  await properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT" }, row.etag, true);
  row = await properties.read(f.session.user, f.session.token, row.id);
  row = await properties.submit(f.session.user, f.session.token, row.id, f.submission, row.etag);
  await properties.changeStatus(admin.user, admin.token, row.id, { status: "PUBLISHED" }, row.etag, true);
  row = await properties.read(f.session.user, f.session.token, row.id);
  await assert.rejects(properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT" }, row.etag, true), denied(422));
  await properties.changeStatus(admin.user, admin.token, row.id, { status: "DRAFT", reason: "Manual unpublication" }, row.etag, true);
});


test("submission rejects foreign or unverified assets; approval rechecks images and queue uses latest submission ordering", async () => {
  const f = await moderationFixture("submission-assets@example.test"), foreign = await imageFixture("submission-foreign@example.test");
  const properties = new PropertyService(db), admin = await loginSession("admin@example.test", password);
  const foreignId = await readyImage(foreign);
  await assert.rejects(properties.submit(f.session.user, f.session.token, f.property.id, { ...f.submission,
    gallery: [galleryItem(foreignId, true), ...f.submission.gallery.slice(1)] }, f.property.etag), denied(404));
  const intent = await images.authorize(f.session.user, f.session.token, f.property.id, { fileName: "front.png", byteSize: f.bytes.length, mimeType: "image/png" });
  await assert.rejects(properties.submit(f.session.user, f.session.token, f.property.id, { ...f.submission,
    gallery: [galleryItem(intent.assetId, true), ...f.submission.gallery.slice(1)] }, f.property.etag), denied(409));
  assert.equal((await properties.read(f.session.user, f.session.token, f.property.id)).version, 1);
  assert.equal(await db.propertyImage.count({ where: { propertyId: f.property.id } }), 0);
  let pending = await properties.submit(f.session.user, f.session.token, f.property.id, f.submission, f.property.etag);
  const assetId = f.submission.gallery[0].assetId;
  await db.cloudinaryAsset.update({ where: { id: assetId }, data: { lifecycle: "DELETE_PENDING" } });
  await assert.rejects(properties.changeStatus(admin.user, admin.token, pending.id, { status: "PUBLISHED" }, pending.etag, true), denied(422));
  assert.equal((await properties.read(f.session.user, f.session.token, pending.id)).status, "PENDING_REVIEW");
  await db.cloudinaryAsset.update({ where: { id: assetId }, data: { lifecycle: "READY" } });
  const other = await properties.create(f.session.user, f.session.token, {});
  const otherFixture = { ...f, property: other }, otherGallery = [];
  for (let i = 0; i < 3; i++) otherGallery.push(galleryItem(await readyImage(otherFixture), i === 0));
  await properties.submit(f.session.user, f.session.token, other.id, { ...f.submission, gallery: otherGallery }, other.etag);
  const query = new URLSearchParams({ ownerId: f.user.id, status: "PENDING_REVIEW" });
  const queue = await properties.adminList(admin.user, admin.token, query);
  assert.deepEqual(queue.data.map(row => row.id), [pending.id, other.id]);
  await properties.changeStatus(f.session.user, f.session.token, pending.id, { status: "DRAFT" }, pending.etag);
  pending = await properties.read(f.session.user, f.session.token, pending.id);
  pending = await properties.submit(f.session.user, f.session.token, pending.id, f.submission, pending.etag);
  assert.deepEqual((await properties.adminList(admin.user, admin.token, query)).data.map(row => row.id), [other.id, pending.id]);
  const competing = await Promise.all([
    apiFetch("/admin/properties/" + pending.id + "/status", { method: "PATCH", headers: { Authorization: "Bearer " + admin.token, "If-Match": pending.etag }, body: JSON.stringify({ status: "PUBLISHED" }) }),
    apiFetch("/agent/properties/" + pending.id + "/status", { method: "PATCH", headers: { Authorization: "Bearer " + f.session.token, "If-Match": pending.etag }, body: JSON.stringify({ status: "DRAFT" }) }),
  ]);
  assert.deepEqual(competing.map(response => response.status).sort(), [200, 412]);
});

test("local invitations reuse hashed, audited replacement and never send email", async () => {
  const administrator = await loginSession("admin@example.test", password);
  const created = await service.createAgent(administrator.user.id, { name: "Local Invitation Agent", email: "local-invite@example.test", phone: "+2348000000087" }, administrator.token);
  const previousToken = sentInvitationEmails.at(-1)!.token;
  const logs: string[] = [];
  const originalInfo = console.info, originalWarn = console.warn, originalFetch = globalThis.fetch;
  let networkRequests = 0;
  console.info = (...values: unknown[]) => { logs.push(values.map(String).join(" ")); };
  console.warn = (...values: unknown[]) => { logs.push(values.map(String).join(" ")); };
  globalThis.fetch = async () => { networkRequests++; throw new Error("Unexpected network request"); };
  try {
    const input = { connection: process.env.DATABASE_URL!, origin: "https://localhost:3000", actorId: administrator.user.id, agentId: created.agent.id, etag: created.agent.etag, sessionToken: administrator.token };
    const issued = await issueLocalAgentInvitation(db, input);
    const token = new URL(issued.link).searchParams.get("token")!;
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(token, previousToken);
    assert.equal(new URL(issued.link).pathname, "/activate");
    const row = await db.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    assert.equal(row.deliveryStatus, "FAILED");
    assert.equal(row.tokenHash, hashToken(token));
    assert(!JSON.stringify(row).includes(token));
    assert(Math.abs(row.expiresAt.getTime() - row.createdAt.getTime() - 48 * 60 * 60 * 1000) < 1000);
    assert((await db.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(previousToken) } })).revokedAt);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: created.agent.id } })).passwordHash, null);
    assert.equal(await db.auditLog.count({ where: { affectedUserId: created.agent.id, actorId: administrator.user.id, action: "INVITATION_ISSUED" } }), 2);
    assert(!logs.join(" ").includes(token));
    assert(!logs.join(" ").includes(administrator.token));
    assert.equal(networkRequests, 0);
    await assert.rejects(issueLocalAgentInvitation(db, input), denied(412));
    await assert.rejects(service.acceptInvitation({ token: previousToken, password }), denied(422));
    const acceptance = await Promise.allSettled([service.acceptInvitation({ token, password }), service.acceptInvitation({ token, password })]);
    assert.equal(acceptance.filter(value => value.status === "fulfilled").length, 1);
    assert.equal(acceptance.filter(value => value.status === "rejected").length, 1);
    const fresh = await new AdministrationService(db).agent(administrator.user, administrator.token, created.agent.id);
    await assert.rejects(issueLocalAgentInvitation(db, { ...input, etag: fresh.etag }), denied(409));
  } finally {
    console.info = originalInfo; console.warn = originalWarn; globalThis.fetch = originalFetch;
    await service.logout(administrator.token);
  }
});

test("local invitation guards refuse remote origins, production and remote database targets", async () => {
  const previousNode = process.env.NODE_ENV, previousHttp = process.env.AUTH_ALLOW_LOCAL_HTTP;
  try {
    process.env.AUTH_ALLOW_LOCAL_HTTP = "true";
    assert.equal(localActivationOrigin("http://localhost:3000").origin, "http://localhost:3000");
    for (const value of [undefined, "https://example.com", "http://localhost:3000/activate", "http://user:pass@localhost:3000", "http://localhost:3000?token=test"]) assert.throws(() => localActivationOrigin(value));
    process.env.AUTH_ALLOW_LOCAL_HTTP = "false";
    assert.throws(() => localActivationOrigin("http://localhost:3000"));
    assert.equal(localActivationOrigin("https://127.0.0.1:3000").hostname, "127.0.0.1");
    process.env.NODE_ENV = "production";
    assert.throws(() => localActivationOrigin("https://localhost:3000"));
    process.env.NODE_ENV = "test";
    const input = { origin: "https://localhost:3000", actorId: adminId, agentId: adminId, etag: "not-used", sessionToken: "not-used" };
    for (const connection of ["postgresql://localhost/prime_haven_production", "postgresql://remote.example/prime_haven_dev", "postgresql://localhost/prime_haven_dev?host=remote.example"]) {
      await assert.rejects(issueLocalAgentInvitation(db, { ...input, connection }));
    }
  } finally {
    if (previousNode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNode;
    if (previousHttp === undefined) delete process.env.AUTH_ALLOW_LOCAL_HTTP; else process.env.AUTH_ALLOW_LOCAL_HTTP = previousHttp;
  }
});

test("local invitation service still rejects agents and revoked administrator sessions", async () => {
  const administrator = await loginSession("admin@example.test", password);
  const created = await service.createAgent(administrator.user.id, { name: "Local Guard Agent", email: "local-guard@example.test", phone: "+2348000000088" }, administrator.token);
  const input = { connection: process.env.DATABASE_URL!, origin: "https://localhost:3000", actorId: administrator.user.id, agentId: created.agent.id, etag: created.agent.etag, sessionToken: administrator.token };
  await db.user.create({ data: { name: "Local Actor Agent", email: "local-actor@example.test", phone: "+2348000000089", role: "AGENT", passwordHash: await hashPassword(password), passwordActivatedAt: new Date(time) } });
  const agentSession = await loginSession("local-actor@example.test", password);
  await assert.rejects(issueLocalAgentInvitation(db, { ...input, actorId: agentSession.user.id, sessionToken: agentSession.token }), denied(403));
  await db.user.update({ where: { id: created.agent.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(time) } });
  await assert.rejects(issueLocalAgentInvitation(db, input), denied(409));
  await db.user.update({ where: { id: created.agent.id }, data: { accountStatus: "ACTIVE", deactivatedAt: null } });
  await service.logout(administrator.token);
  await assert.rejects(issueLocalAgentInvitation(db, input), denied(401));
  assert.equal(await db.invitation.count({ where: { userId: created.agent.id } }), 1);
  await service.logout(agentSession.token);
});
