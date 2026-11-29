-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'ACCOUNT_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACCOUNT_REACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROPERTY_BADGES_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'PROPERTY_REASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'PROPERTY_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'SETTINGS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'AMENITY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'AMENITY_UPDATED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditSubjectType" ADD VALUE 'SETTINGS';
ALTER TYPE "AuditSubjectType" ADD VALUE 'AMENITY';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Amenity" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_id_idx" ON "AuditLog"("createdAt", "id");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_id_idx" ON "AuditLog"("actorId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AuditLog_subjectType_subjectReference_createdAt_id_idx" ON "AuditLog"("subjectType", "subjectReference", "createdAt", "id");


ALTER TABLE "User" ADD CONSTRAINT "User_version" CHECK ("version" > 0);
ALTER TABLE "SiteSettings" ADD CONSTRAINT "Settings_version" CHECK ("version" > 0);
ALTER TABLE "Amenity" ADD CONSTRAINT "Amenity_version" CHECK ("version" > 0);

-- Preserve existing references while enforcing case-insensitive amenity names.
CREATE UNIQUE INDEX "Amenity_name_casefold_key" ON "Amenity" (lower(btrim("name")));

ALTER TYPE "AuditAction" ADD VALUE 'SIGN_IN_SUCCEEDED';
ALTER TYPE "AuditAction" ADD VALUE 'SIGN_IN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'SIGNED_OUT';
ALTER TYPE "AuditAction" ADD VALUE 'PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'INQUIRY_ANONYMIZED';
ALTER TYPE "AuditAction" ADD VALUE 'INQUIRY_DELETED';
