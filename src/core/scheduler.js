import { advanceResponsibility } from "./controller.js";
import { reviewResponsibilities } from "./intelligence.js";

/**
 * Persistent process-level scheduler for eligible internal work.
 * It never approves or sends external communications.
 */
export function startAutonomousRuntime(store, options = {}) {
  const intervalMs = Math.max(5000, Number(options.intervalMs) || 15000);
  let running = true;
  let cyclePromise = null;\n  let rerunRequested = false;
  let lastCycleAt = null;
  let lastError = null;
  let cycles = 0;
  let lastReview = null;

  async function cycle() {
    if (!running) return;
    if (cyclePromise) { rerunRequested = true; return cyclePromise; }
    cyclePromise = (async () => {
      lastCycleAt = new Date().toISOString();
      lastError = null;
      try {
        const items = await store.listResponsibilities();
        const eligible = items.filter(item =>
          item.status === "active" &&
          item.type === "client_proposal" &&
          item.currentState?.stage === "intake"
        ).slice(0, 5);
        for (const item of eligible) {
          await advanceResponsibility(store, item.id);
        }
        try { lastReview = await reviewResponsibilities(store); }
        catch (error) { lastError = "Intelligence review: " + String(error.message || error); }
        cycles += 1;
      } catch (error) {
        lastError = String(error.message || error);
      }
    })();
    try { await cyclePromise; } finally { cyclePromise = null; if (rerunRequested && running) { rerunRequested = false; void cycle(); } }
  }

  const timer = setInterval(() => { void cycle(); }, intervalMs);
  timer.unref?.();
  void cycle();

  return {
    wake: cycle,
    status: () => ({
      running,
      mode: "autonomous_internal_work",
      intervalSeconds: Math.round(intervalMs / 1000),
      cycles,
      lastCycleAt,
      lastError,
      lastReviewAt: lastReview?.timestamp || lastCycleAt,
      externalActionsRequireApproval: true
    }),
    stop() {
      running = false;
      clearInterval(timer);
    }
  };
}
