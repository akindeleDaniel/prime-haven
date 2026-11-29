-- CreateEnum
CREATE TYPE "InquiryType" AS ENUM ('GENERAL', 'VIEWING_REQUEST');

-- CreateEnum
CREATE TYPE "InquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'VIEWING_SCHEDULED', 'CLOSED');

-- CreateEnum
CREATE TYPE "NotificationRecipient" AS ENUM ('OWNING_AGENT', 'ADMINISTRATOR', 'VISITOR');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'INQUIRY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'INQUIRY_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'INQUIRY_NOTE_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'INQUIRY_NOTIFICATION_RETRIED';

-- AlterEnum
ALTER TYPE "AuditSubjectType" ADD VALUE 'INQUIRY';

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "inquiryId" UUID;

-- CreateTable
CREATE TABLE "Inquiry" (
    "id" UUID NOT NULL,
    "propertyId" UUID,
    "propertyTitleSnapshot" TEXT,
    "propertySlugSnapshot" TEXT,
    "propertyReferenceSnapshot" TEXT,
    "name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "message" TEXT,
    "inquiryType" "InquiryType" NOT NULL,
    "preferredViewingDate" DATE,
    "preferredViewingTimeSlot" TEXT,
    "consentAcceptedAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "InquiryStatus" NOT NULL DEFAULT 'NEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "anonymizedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Inquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InquiryDuplicateGuard" (
    "id" UUID NOT NULL,
    "senderHmac" TEXT NOT NULL,
    "messageHmac" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InquiryDuplicateGuard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InquiryNote" (
    "id" UUID NOT NULL,
    "inquiryId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InquiryNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InquiryNotification" (
    "id" UUID NOT NULL,
    "inquiryId" UUID NOT NULL,
    "recipientKind" "NotificationRecipient" NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "sendToken" TEXT,
    "startedAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InquiryNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Inquiry_propertyId_createdAt_id_idx" ON "Inquiry"("propertyId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Inquiry_status_createdAt_id_idx" ON "Inquiry"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Inquiry_createdAt_id_idx" ON "Inquiry"("createdAt", "id");

-- CreateIndex
CREATE INDEX "InquiryDuplicateGuard_expiresAt_idx" ON "InquiryDuplicateGuard"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "InquiryDuplicateGuard_senderHmac_messageHmac_key" ON "InquiryDuplicateGuard"("senderHmac", "messageHmac");

-- CreateIndex
CREATE INDEX "InquiryNote_inquiryId_createdAt_id_idx" ON "InquiryNote"("inquiryId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "InquiryNotification_status_startedAt_idx" ON "InquiryNotification"("status", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InquiryNotification_inquiryId_recipientKind_key" ON "InquiryNotification"("inquiryId", "recipientKind");

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "Inquiry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Inquiry" ADD CONSTRAINT "Inquiry_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InquiryNote" ADD CONSTRAINT "InquiryNote_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "Inquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InquiryNote" ADD CONSTRAINT "InquiryNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InquiryNotification" ADD CONSTRAINT "InquiryNotification_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "Inquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Narrow checks preserve nullable fields for coordinated future anonymisation.
ALTER TABLE "Inquiry" ADD CONSTRAINT "Inquiry_version" CHECK ("version" > 0),
  ADD CONSTRAINT "Inquiry_name" CHECK ("name" IS NULL OR char_length(btrim("name")) BETWEEN 1 AND 120),
  ADD CONSTRAINT "Inquiry_phone" CHECK ("phone" IS NULL OR "phone" ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT "Inquiry_email" CHECK ("email" IS NULL OR ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254)),
  ADD CONSTRAINT "Inquiry_message" CHECK ("message" IS NULL OR char_length(btrim("message")) BETWEEN 10 AND 1000),
  ADD CONSTRAINT "Inquiry_viewing_property" CHECK ("inquiryType" <> 'VIEWING_REQUEST' OR "propertyId" IS NOT NULL),
  ADD CONSTRAINT "Inquiry_general_preferences" CHECK ("inquiryType" <> 'GENERAL' OR ("preferredViewingDate" IS NULL AND "preferredViewingTimeSlot" IS NULL)),
  ADD CONSTRAINT "Inquiry_preference_length" CHECK ("preferredViewingTimeSlot" IS NULL OR char_length(btrim("preferredViewingTimeSlot")) BETWEEN 1 AND 80);
ALTER TABLE "InquiryDuplicateGuard" ADD CONSTRAINT "Inquiry_guard_hashes" CHECK ("senderHmac" ~ '^[0-9a-f]{64}$' AND "messageHmac" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "Inquiry_guard_expiry" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '10 minutes');
ALTER TABLE "InquiryNote" ADD CONSTRAINT "Inquiry_note_body" CHECK ("body" IS NULL OR char_length(btrim("body")) BETWEEN 1 AND 2000);
ALTER TABLE "InquiryNotification" ADD CONSTRAINT "Inquiry_notification_claim" CHECK (("status" = 'SENDING') = ("sendToken" IS NOT NULL) AND ("status" <> 'SENDING' OR "startedAt" IS NOT NULL)),
  ADD CONSTRAINT "Inquiry_notification_sent" CHECK (("status" = 'SENT') = ("sentAt" IS NOT NULL)),
  ADD CONSTRAINT "Inquiry_notification_error" CHECK ("lastErrorCode" IS NULL OR "lastErrorCode" IN ('RECIPIENT_UNAVAILABLE','DELIVERY_FAILED','DELIVERY_UNCERTAIN'));
