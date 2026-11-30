ALTER TABLE "CloudinaryAsset" ADD COLUMN "profileForId" UUID, ADD COLUMN "cleanupToken" UUID;
CREATE UNIQUE INDEX "CloudinaryAsset_profileForId_key" ON "CloudinaryAsset"("profileForId");
ALTER TABLE "CloudinaryAsset" ADD CONSTRAINT "CloudinaryAsset_profileForId_fkey" FOREIGN KEY ("profileForId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CloudinaryAsset" ADD CONSTRAINT "CloudinaryAsset_profile_scope" CHECK ("profileForId" IS NULL OR ("propertyId" IS NULL AND "profileForId" = "uploadedById" AND "lifecycle" = 'READY' AND "cloudinaryPublicId" LIKE 'profiles/%'));
CREATE INDEX "CloudinaryAsset_uploadedById_lifecycle_idx" ON "CloudinaryAsset"("uploadedById", "lifecycle");
