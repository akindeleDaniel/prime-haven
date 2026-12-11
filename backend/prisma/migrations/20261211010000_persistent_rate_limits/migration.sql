CREATE TABLE "RateLimitCounter" (
  "bucketKey" VARCHAR(64) NOT NULL,
  "count" BIGINT NOT NULL DEFAULT 1,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RateLimitCounter_pkey" PRIMARY KEY ("bucketKey")
);

CREATE INDEX "RateLimitCounter_expiresAt_idx" ON "RateLimitCounter"("expiresAt");
