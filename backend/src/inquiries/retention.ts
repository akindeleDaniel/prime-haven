import type { InquiryPrivacyService } from "./privacy.js";

export async function runRetentionBatches(service: Pick<InquiryPrivacyService, "runBatch">, beforeBatch: () => Promise<void>, deadlineMs = Number.POSITIVE_INFINITY) {
  let examined = 0, anonymized = 0, missing = 0;
  for (let batch = 0; batch < 10; batch++) {
    if (Date.now() >= deadlineMs)
      return { examined, anonymized, missing, budgetExceeded: true };
    await beforeBatch();
    if (Date.now() >= deadlineMs)
      return { examined, anonymized, missing, budgetExceeded: true };
    const result = await service.runBatch(100, beforeBatch);
    examined += result.examined;
    anonymized += result.anonymized;
    missing += result.missing;
    if (result.examined < 100)
      break;
  }
  return { examined, anonymized, missing, budgetExceeded: false };
}
