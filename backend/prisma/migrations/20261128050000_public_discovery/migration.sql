CREATE TABLE "PropertyViewAggregate" (
  "propertyId" UUID NOT NULL PRIMARY KEY,
  "viewCount" BIGINT NOT NULL DEFAULT 0 CHECK ("viewCount" >= 0),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PropertyViewAggregate_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "SiteSettings" (
  "id" INTEGER NOT NULL DEFAULT 1 PRIMARY KEY CHECK ("id" = 1),
  "contactEmail" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "whatsappNumber" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "socialLinks" JSONB,
  "updatedById" UUID,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "SiteSettings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "Property_status_publishedAt_id_idx" ON "Property"("status", "publishedAt", "id");
CREATE INDEX "Property_status_priceNaira_id_idx" ON "Property"("status", "priceNaira", "id");
