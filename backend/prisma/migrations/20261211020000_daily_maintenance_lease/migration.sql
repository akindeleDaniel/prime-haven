CREATE TABLE "MaintenanceLease" (
  "name" VARCHAR(32) NOT NULL,
  "ownerToken" UUID NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MaintenanceLease_pkey" PRIMARY KEY ("name")
);
