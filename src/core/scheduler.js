import { reviewResponsibilities } from "./intelligence.js";

/**
 * Runs the shared Vishn intelligence cycle on persisted Sesha state.
 * The intelligence core chooses eligible internal work and verifies the
 * resulting postconditions. External actions remain outside this scheduler.
 */
export function startAutonomousRuntime(store, options = {}) {
  const intervalMs = Math.max(5000, Number(options.intervalMs) || 15000);
  let running = true;
  let cyclePromise = null;
  let rerunRequested = false;
  let lastCycleAt = null;
  let lastError = null;
  let cycles = 0;
  let lastReview = null;

  async function cycle() {
    if (!running) return;
    if (cyclePromise) {
      rerunRequested = true;
      return cyclePromise;
    }
    cyclePromise = (async () => {
      lastCycleAt = new Date().toISOString();
      lastError = null;
      try {
        lastReview = await reviewResponsibilities(store, { execute: true });
        cycles += 1;
      } catch (error) {
        lastError = String(error.message || error);
      }
    })();
    try {
      await cyclePromise;
    } finally {
      cyclePromise = null;
      if (rerunRequested && running) {
        rerunRequested = false;
        void cycle();
      }
    }
  }

  const timer = setInterval(() => { void cycle(); }, intervalMs);
  timer.unref?.();
  void cycle();

  return {
    wake: cycle,
    status: () => ({
      running,
      mode: "vishn_intelligence_autonomy",
      intervalSeconds: Math.round(intervalMs / 1000),
      cycles,
      lastCycleAt,
      lastError,
      lastReviewAt: lastReview?.generated_at || lastCycleAt,
      externalActionsRequireApproval: true
    }),
    stop() {
      running = false;
      clearInterval(timer);
    }
  };
}
