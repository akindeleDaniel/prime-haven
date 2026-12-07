ALTER TYPE "AuditAction" ADD VALUE 'EMAIL_OTP_SETTING_CHANGED';

ALTER TABLE "User" ADD COLUMN "emailOtpEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "otpRequestCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "otpRequestWindowAt" TIMESTAMPTZ(3);
ALTER TABLE "Session" ADD COLUMN "otpVerifiedAt" TIMESTAMPTZ(3);

CREATE TABLE "EmailOtpChallenge" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tokenHash" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "codeExpiresAt" TIMESTAMPTZ(3) NOT NULL,
  "sentAt" TIMESTAMPTZ(3) NOT NULL,
  "resendCount" INTEGER NOT NULL DEFAULT 0,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "consumedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "previousSessionHash" TEXT,
  "purpose" TEXT NOT NULL DEFAULT 'LOGIN',
  "targetEnabled" BOOLEAN,
  "boundSessionHash" TEXT,
  CONSTRAINT "EmailOtpChallenge_token_hash" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "EmailOtpChallenge_code_hash" CHECK ("codeHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "EmailOtpChallenge_lifetime" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '10 minutes'),
  CONSTRAINT "EmailOtpChallenge_attempts" CHECK ("failedAttempts" BETWEEN 0 AND 5 AND "resendCount" BETWEEN 0 AND 3),
  CONSTRAINT "EmailOtpChallenge_purpose" CHECK (("purpose" = 'LOGIN' AND "targetEnabled" IS NULL AND "boundSessionHash" IS NULL) OR ("purpose" = 'SETTING' AND "targetEnabled" IS NOT NULL AND "boundSessionHash" ~ '^[0-9a-f]{64}$'))
);
CREATE UNIQUE INDEX "EmailOtpChallenge_tokenHash_key" ON "EmailOtpChallenge"("tokenHash");
CREATE INDEX "EmailOtpChallenge_userId_revokedAt_consumedAt_idx" ON "EmailOtpChallenge"("userId", "revokedAt", "consumedAt");
CREATE INDEX "EmailOtpChallenge_expiresAt_idx" ON "EmailOtpChallenge"("expiresAt");
