import { runIntelligenceCycle } from "@vishn-ai/core";

/**
 * Review persisted operational responsibilities through Vishn's shared,
 * model-free intelligence. The review is advisory: it may prioritise work,
 * but it cannot grant permissions or execute external actions.
 */
export async function reviewResponsibilities(store, options = {}) {
  const items = await store.listResponsibilities();
  const evidence = [];
  const signals = [];

  for (const item of items) {
    if (["completed", "cancelled", "failed"].includes(item.status)) continue;
    const request = item.input?.clientRequest;
    const requestRef = "responsibility:" + item.id + ":request";
    if (typeof request === "string" && request.trim()) {
      evidence.push({
        ref: requestRef,
        source: "sesha_responsibility_intake",
        observed_at: item.createdAt,
        value: request,
        fields: { responsibility_id: item.id, title: item.title, status: item.status }
      });
    }
    const latestEvent = item.events?.at(-1);
    if (latestEvent) evidence.push({
      ref: "event:" + latestEvent.id,
      source: "sesha_activity_record",
      observed_at: latestEvent.at,
      value: latestEvent.type,
      fields: { responsibility_id: item.id, details: latestEvent.details || {} }
    });
    const refs = [requestRef, latestEvent ? "event:" + latestEvent.id : null].filter(Boolean);
    if (!refs.some(ref => evidence.some(entry => entry.ref === ref))) continue;
    const blocked = item.status === "blocked";
    signals.push({
      id: "responsibility:" + item.id,
      title: (blocked ? "Resolve blocked responsibility: " : "Review active responsibility: ") + item.title,
      kind: blocked ? "blocked_responsibility" : "active_responsibility",
      severity: blocked ? 0.95 : 0.35,
      confidence: 0.9,
      effort: 1,
      evidence_refs: refs
    });
  }

  return runIntelligenceCycle({
    workspace_id: options.workspaceId || "local",
    objective: options.objective || "Review active and blocked Sesha responsibilities and prioritise evidence-backed work.",
    now: options.now || new Date(),
    evidence,
    signals,
    policy: { max_actions: 10, resource_budget: 10 }
  });
}
