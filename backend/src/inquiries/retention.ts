import type { InquiryPrivacyService } from "./privacy.js";

// One process cannot overlap itself; database parent locks coordinate multiple instances.
// Committed rows survive interruptions. A failed pass is retried at the next interval.
export function retentionTask(service: Pick<InquiryPrivacyService, "runBatch">) {
  let running = false, stopped = false;
  return {
    async run() {
      if (running || stopped) return;
      running = true;
      try {
        for (let batch = 0; batch < 10 && !stopped; batch++) {
          const result = await service.runBatch(100);
          if (result.anonymized) console.info(JSON.stringify({ event: "INQUIRY_RETENTION_COMPLETED", ...result }));
          if (result.examined < 100) break;
        }
      } catch { console.error(JSON.stringify({ event: "INQUIRY_RETENTION_FAILED" })); }
      finally { running = false; }
    },
    stop() { stopped = true; },
  };
}
export function startInquiryRetention(service: Pick<InquiryPrivacyService, "runBatch">) {
  const task = retentionTask(service);
  void task.run();
  const timer = setInterval(() => { void task.run(); }, 15 * 60_000);
  timer.unref();
  return () => { task.stop(); clearInterval(timer); };
}
