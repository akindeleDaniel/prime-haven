ALTER TABLE "SiteSettings" ADD COLUMN "featuredPropertyCount" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "SiteSettings" ADD CONSTRAINT "SiteSettings_featuredPropertyCount" CHECK ("featuredPropertyCount" BETWEEN 0 AND 6);
