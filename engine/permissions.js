import { evaluateConstitutionalAction } from "./constitution.js";

// Vishn AI unified engine — autonomy tier model.
// L1 pre_authorized: low-risk, reversible, internal-only. Executes without approval.
// L2 controlled: consequential but bounded. Executes only when inside explicit limits; otherwise approval.
// L3 explicit_authorization: sensitive finance, legal, irreversible, or external commitments. Requires
//    an explicit unexpired grant PLUS per-execution approval. Never bypassed — including by AI output.
export const TIERS = { L1: "pre_authorized", L2: "controlled", L3: "explicit_authorization" };

const L1_TYPES = new Set(["merchant_review", "data_review", "margin_review", "internal_task", "report_generate", "memory_record", "task.create", "task.update_status", "lead.stage_update"]);
const L2_TYPES = new Set(["task.create_auto", "followup.schedule", "dataset.import", "lead.followup_draft"]);
const L3_TYPES = new Set(["customer_message_send", "campaign_publish", "price_change", "discount_issue", "payment_capture", "refund_issue", "legal_document", "external_commitment", "external_connector_write"]);

export function classifyAction(type) {
 const t = String(type || "");
 if (L1_TYPES.has(t)) return "L1";
 if (L2_TYPES.has(t)) return "L2";
 if (L3_TYPES.has(t)) return "L3";
 return "L3"; // unknown action types default to the most restrictive tier
}

function parseList(v) { try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : []; } catch { return []; } }

export function todayKey(d = new Date()) { return d.toISOString().slice(0, 10); }

// policy: {pause_all, allowed_l2_json, blocked_json, max_l2_per_day, max_daily_spend_minor}
// grant: optional L3 grant {action_type, expires_at, revoked}. counters: {date, l2_executed_today}
export function evaluatePermission(action, policy = {}, grant = null, counters = null) {
 const type = String(action?.type || "");
 const tier = classifyAction(type);
 const base = { tier, action_type: type };
 const constitutional = evaluateConstitutionalAction(action, { knownActionType: L1_TYPES.has(type) || L2_TYPES.has(type) || L3_TYPES.has(type) });
 if (constitutional.decision === "blocked") return { ...base, decision: "blocked", reason: constitutional.reason, constitutional_rule: constitutional.rule };
 if (Number(policy.pause_all) === 1) return { ...base, decision: "blocked", reason: "Kill switch engaged: all engine execution is paused." };
 const blocked = parseList(policy.blocked_json);
 if (blocked.includes(type)) return { ...base, decision: "blocked", reason: "Action type is blocked by operator policy." };
 if (tier === "L1") return { ...base, decision: "execute", reason: "Low-risk, reversible, internal-only action is pre-authorized." };
 if (tier === "L2") {
  const allowed = parseList(policy.allowed_l2_json);
  if (!allowed.includes(type)) return { ...base, decision: "approval_required", reason: "Controlled action is not in the explicitly allowed list." };
  const limit = Number(policy.max_l2_per_day);
  if (Number.isFinite(limit) && limit >= 0 && counters && String(counters.date) === todayKey() && Number(counters.l2_executed_today) >= limit) return { ...base, decision: "approval_required", reason: "Daily controlled-action limit reached; approval required to continue." };
  return { ...base, decision: "execute", reason: "Controlled action is within the allowed list and daily limits." };
 }
 if (!grant || grant.action_type !== type) return { ...base, decision: "approval_required", reason: "Sensitive action requires explicit operator authorization." };
 if (grant.revoked) return { ...base, decision: "blocked", reason: "Explicit authorization grant has been revoked." };
 if (grant.expires_at && Date.parse(grant.expires_at) < Date.now()) return { ...base, decision: "approval_required", reason: "Explicit authorization grant has expired." };
 return { ...base, decision: "approval_required", reason: "Grant is valid; per-execution approval is still required before any L3 action." };
}

// estimateMinor: projected cost in minor units. budget: {max_daily_spend_minor, spent_today_minor, date}
export function evaluateSpendLimit(estimateMinor, budget = {}) {
 const est = Math.max(0, Math.round(Number(estimateMinor) || 0));
 const cap = Number(budget.max_daily_spend_minor);
 const spent = Math.max(0, Math.round(Number(budget.spent_today_minor) || 0));
 if (!Number.isFinite(cap) || cap <= 0) return { allowed: false, reason: "No spend budget configured; spend-bearing actions require approval.", remaining_minor: 0 };
 if (String(budget.date || "") !== todayKey()) return { allowed: true, remaining_minor: cap, reason: "Spend ledger resets for the new day." };
 if (spent + est > cap) return { allowed: false, remaining_minor: Math.max(0, cap - spent), reason: "Projected spend exceeds the remaining daily budget." };
 return { allowed: true, remaining_minor: cap - spent - est, reason: "Within daily spend budget." };
}

export const ENGINE_EXPORTS = { TIERS, classifyAction, todayKey, evaluatePermission, evaluateSpendLimit };
