import { getDeadline, waitUntil } from "@vercel/functions";

export function registerAfterResponse(task: Promise<void>): Promise<void> {
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "development") {
    let registered = false;
    try {
      if (getDeadline()) {
        waitUntil(task);
        registered = true;
      }
    } catch { /* Await below if the invocation context is unavailable. */ }
    if (registered) return Promise.resolve();
    console.error(JSON.stringify({ event: "VERCEL_WAIT_UNAVAILABLE" }));
  }
  return task;
}
