import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { ImageService } from "../images/service.js";
import type { InquiryPrivacyService } from "../inquiries/privacy.js";
import { runRetentionBatches } from "../inquiries/retention.js";

const LEASE_MS = 6 * 60_000;

const MAINTENANCE_BUDGET_MS = 240_000;

const RATE_LIMIT_DELETE_LIMIT = 1000;

export class MaintenanceService {
  constructor(private db: PrismaClient, private images: Pick<ImageService, "cleanup">, private privacy: Pick<InquiryPrivacyService, "runBatch">) { }

  private async acquire(ownerToken: string): Promise<boolean> {
    // The database lease prevents overlapping cron invocations from doing the same cleanup.
    const rows = await this.db.$queryRaw<{
      name: string;
    }[]> `
      WITH lease_clock AS MATERIALIZED (SELECT clock_timestamp() AS instant)
      INSERT INTO "MaintenanceLease" ("name", "ownerToken", "expiresAt")
      SELECT 'daily', ${ownerToken}::uuid, lease_clock.instant + (${LEASE_MS} * INTERVAL '1 millisecond') FROM lease_clock
      ON CONFLICT ("name") DO UPDATE SET "ownerToken" = EXCLUDED."ownerToken", "expiresAt" = EXCLUDED."expiresAt"
      WHERE "MaintenanceLease"."expiresAt" <= (SELECT instant FROM lease_clock)
      RETURNING "name"`;
    return rows.length === 1;
  }

  private async renew(ownerToken: string): Promise<void> {
    const rows = await this.db.$queryRaw<{
      ownerToken: string;
    }[]> `
      WITH lease_clock AS MATERIALIZED (SELECT clock_timestamp() AS instant)
      UPDATE "MaintenanceLease" SET "expiresAt" = lease_clock.instant + (${LEASE_MS} * INTERVAL '1 millisecond')
      FROM lease_clock
      WHERE "name" = 'daily' AND "ownerToken" = ${ownerToken}::uuid AND "expiresAt" > lease_clock.instant
      RETURNING "ownerToken"`;
    if (rows.length !== 1)
      throw new Error("Daily maintenance lease was lost.");
  }

  private async release(ownerToken: string): Promise<void> {
    await this.db.$executeRaw`DELETE FROM "MaintenanceLease" WHERE "name" = 'daily' AND "ownerToken" = ${ownerToken}::uuid`;
  }

  private async deleteExpiredRateLimits(): Promise<number> {
    return this.db.$executeRaw`DELETE FROM "RateLimitCounter" WHERE "bucketKey" IN
      (SELECT "bucketKey" FROM "RateLimitCounter" WHERE "expiresAt" <= clock_timestamp()
       ORDER BY "expiresAt", "bucketKey" LIMIT ${RATE_LIMIT_DELETE_LIMIT} FOR UPDATE SKIP LOCKED)`;
  }

  async runDaily() {
    const ownerToken = randomUUID();
    if (!await this.acquire(ownerToken))
      return { state: "already_running" as const };
    const startedAt = Date.now();
    // This is a cooperative checkpoint budget, not a hard timeout for an active operation.
    const deadlineMs = startedAt + MAINTENANCE_BUDGET_MS;
    const failures: string[] = [];
    let imageCleanup = { examined: 0, deleted: 0, failed: 0 };
    let inquiryRetention = { examined: 0, anonymized: 0, missing: 0, budgetExceeded: false };
    let rateLimitCountersDeleted = 0;
    let budgetExceeded = false;
    try {
      await this.renew(ownerToken);
      try {
        imageCleanup = await this.images.cleanup(10);
        if (imageCleanup.failed > 0)
          failures.push("IMAGE_CLEANUP");
      } catch {
        failures.push("IMAGE_CLEANUP");
      }
      if (Date.now() < deadlineMs) {
        try {
          inquiryRetention = await runRetentionBatches(this.privacy, () => this.renew(ownerToken), deadlineMs);
          budgetExceeded = inquiryRetention.budgetExceeded;
        } catch {
          failures.push("INQUIRY_RETENTION");
          inquiryRetention = { examined: 0, anonymized: 0, missing: 0, budgetExceeded: false };
        }
      } else {
        budgetExceeded = true;
      }
      try {
        await this.renew(ownerToken);
        if (Date.now() < deadlineMs) {
          try {
            rateLimitCountersDeleted = await this.deleteExpiredRateLimits();
          } catch {
            failures.push("RATE_LIMIT_CLEANUP");
          }
        } else {
          budgetExceeded = true;
        }
      } catch {
        failures.push("LEASE_RENEWAL");
      }
      if (budgetExceeded)
        failures.push("EXECUTION_BUDGET");
      return {
        state: failures.length ? "partial" as const : "completed" as const,
        imageCleanup,
        inquiryRetention,
        rateLimitCountersDeleted,
        failures,
        budgetExceeded,
      };
    } finally {
      await this.release(ownerToken);
    }
  }
}
