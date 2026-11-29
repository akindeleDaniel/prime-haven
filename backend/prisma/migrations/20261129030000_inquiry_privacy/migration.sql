-- One-use server-issued verification references, without identity evidence or raw references.
CREATE TABLE "InquiryDeletionVerification" (
  "referenceHash" TEXT PRIMARY KEY,
  "inquiryId" UUID NOT NULL REFERENCES "Inquiry"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "administratorId" UUID NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "inquiryVersion" INTEGER NOT NULL CHECK ("inquiryVersion" > 0),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "InquiryDeletionVerification_hash" CHECK ("referenceHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "InquiryDeletionVerification_expiry" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '1 hour')
);
CREATE INDEX "InquiryDeletionVerification_expiresAt_idx" ON "InquiryDeletionVerification" ("expiresAt");
-- UTC calendar-month arithmetic matches the application, including leap-day clamping.
CREATE INDEX "Inquiry_retention_due_idx" ON "Inquiry" ((("createdAt" AT TIME ZONE 'UTC') + INTERVAL '24 months'), id) WHERE "anonymizedAt" IS NULL;

-- Tie short-lived pseudonymous fingerprints to their inquiry for immediate verified removal.
ALTER TABLE "InquiryDuplicateGuard" ADD COLUMN "inquiryId" UUID;
CREATE UNIQUE INDEX "InquiryDuplicateGuard_inquiryId_key" ON "InquiryDuplicateGuard" ("inquiryId");
ALTER TABLE "InquiryDuplicateGuard" ADD CONSTRAINT "InquiryDuplicateGuard_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "Inquiry" (id) ON DELETE CASCADE ON UPDATE CASCADE;
