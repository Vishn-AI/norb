import { runIntelligenceCycle } from "../engine/intelligence-cycle.js";
import { advanceResponsibility } from "./controller.js";

/**
 * Review and, only when explicitly requested, execute Sesha's internal proposal
 * workflow through the shared Vishn intelligence cycle. External actions are
 * not registered as specialists and cannot be performed by this adapter.
 */
export async function reviewResponsibilities(store, options = {}) {
  const items = await store.listResponsibilities();
  const evidence = [];
  const signals = [];
  const actionable = new Set();
  const outcomeHistory = items
    .filter(item => item.verification && typeof item.verification.passed === "boolean")
    .map(item => ({
      action_type: "signal.investigate",
      verified: true,
      success: item.verification.passed,
      weight: 1,
      outcome_ref: "responsibility:" + item.id + ":verification"
    }));

  for (const item of items) {
    if (["completed", "failed", "cancelled"].includes(item.status)) continue;
    const lastOperation = item.operations?.at(-1);
    const stage = item.currentState?.stage;
    const canAdvance = stage === "intake" || (stage === "blocked" && lastOperation?.state === "failed");
    if (!canAdvance) continue;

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
    const grounded = refs.filter(ref => evidence.some(entry => entry.ref === ref));
    if (!grounded.length) continue;
    actionable.add(item.id);
    signals.push({
      id: "responsibility:" + item.id,
      title: "Advance responsibility: " + item.title,
      kind: "internal_proposal_work",
      severity: item.status === "blocked" ? 0.9 : 0.65,
      confidence: 0.9,
      effort: 1,
      evidence_refs: grounded
    });
  }

  const specialist = {
    capability: "signal_investigation",
    async run({ candidate }) {
      const responsibilityId = String(candidate.action.signal_id || "").replace(/^responsibility:/, "");
      if (!actionable.has(responsibilityId)) throw new Error("Responsibility is not in the current actionable set.");
      const before = await store.getResponsibility(responsibilityId);
      if (!before) throw new Error("Responsibility not found.");
      const result = await advanceResponsibility(store, responsibilityId);
      return { responsibility_id: responsibilityId, before_operation_count: before.operations?.length || 0, result };
    },
    async verify({ result }) {
      const current = await store.getResponsibility(result.responsibility_id);
      const newSuccessfulOperations = (current?.operations || []).slice(result.before_operation_count)
        .filter(operation => operation.state === "succeeded");
      const verified = current?.verification?.passed === true &&
        current?.currentState?.stage === "proposal_prepared" &&
        newSuccessfulOperations.length >= 3;
      return {
        verified,
        checked_postcondition: "proposal_prepared_with_passed_verification",
        successful_internal_operations: newSuccessfulOperations.length,
        responsibility_id: result.responsibility_id,
        reason: verified ? "Sesha persisted a proposal whose independent verifier passed." : "The proposal workflow did not establish its required verified postcondition."
      };
    }
  };

  return runIntelligenceCycle({
    workspace_id: options.workspaceId || "local",
    objective: options.objective || "Advance evidence-backed Sesha proposal responsibilities and verify the resulting business asset.",
    now: options.now || new Date(),
    evidence,
    signals,
    outcome_history: outcomeHistory,
    execute: options.execute === true,
    policy: { max_actions: 10, resource_budget: 10 }
  }, { specialists: options.execute === true ? [specialist] : [] });
}


/**
 * Turn a persisted receivables assessment into an evidence-grounded review queue
 * using the shared Vishn decision engine. This ranks investigations; it does not
 * contact customers, alter ledgers, or claim that money has been collected.
 */
export async function reviewReceivablesWithVishn(assessment) {
  if (!assessment || assessment.type !== "receivables_assessment" || !Array.isArray(assessment.invoices)) {
    throw new Error("A valid receivables assessment is required.");
  }

  const evidence = [];
  const signals = [];
  const maxOutstandingByCurrency = new Map();
  for (const invoice of assessment.invoices) {
    const current = maxOutstandingByCurrency.get(invoice.currency) || 0;
    maxOutstandingByCurrency.set(invoice.currency, Math.max(current, Number(invoice.outstandingMinor) || 0));
  }

  for (const invoice of assessment.invoices) {
    const ref = "invoice:" + String(invoice.invoiceId);
    evidence.push({
      ref,
      source: "sesha_receivables_assessment",
      observed_at: assessment.generatedAt || null,
      value: {
        invoice_id: invoice.invoiceId,
        customer_id: invoice.customerId,
        currency: invoice.currency,
        outstanding_minor: invoice.outstandingMinor,
        due_date: invoice.dueDate,
        status: invoice.status
      }
    });
    if (invoice.status === "overdue" || invoice.status === "partially_paid_overdue") {
      const maximum = maxOutstandingByCurrency.get(invoice.currency) || 1;
      const relativeBalance = Math.max(0, Math.min(1, Number(invoice.outstandingMinor || 0) / maximum));
      signals.push({
        id: "overdue:" + String(invoice.invoiceId),
        title: "Investigate overdue invoice " + String(invoice.invoiceId),
        kind: "receivables_overdue",
        severity: 0.55 + relativeBalance * 0.45,
        confidence: 0.98,
        effort: 1,
        evidence_refs: [ref]
      });
    } else if (invoice.status === "overpaid") {
      signals.push({
        id: "overpayment:" + String(invoice.invoiceId),
        title: "Review overpayment on invoice " + String(invoice.invoiceId),
        kind: "receivables_exception",
        severity: 0.9,
        confidence: 0.99,
        effort: 1,
        evidence_refs: [ref]
      });
    }
  }

  for (const payment of assessment.unmatchedPayments || []) {
    const paymentId = String(payment.paymentId || "unknown");
    const ref = "payment:" + paymentId;
    evidence.push({
      ref,
      source: "sesha_receivables_assessment",
      observed_at: assessment.generatedAt || null,
      value: payment
    });
    signals.push({
      id: "unmatched:" + paymentId,
      title: "Investigate unmatched payment " + paymentId,
      kind: "receivables_exception",
      severity: 0.82,
      confidence: 0.97,
      effort: 1,
      evidence_refs: [ref]
    });
  }

  for (let index = 0; index < (assessment.exceptions || []).length; index += 1) {
    const exception = assessment.exceptions[index];
    const refs = Array.isArray(exception.evidence) ? exception.evidence.filter(ref =>
      evidence.some(item => item.ref === ref)
    ) : [];
    const ref = "receivables-exception:" + String(index + 1);
    evidence.push({
      ref,
      source: "sesha_receivables_assessment",
      observed_at: assessment.generatedAt || null,
      value: exception
    });
    signals.push({
      id: "exception:" + String(index + 1),
      title: "Review receivables exception: " + String(exception.type || "unclassified"),
      kind: "receivables_exception",
      severity: 0.88,
      confidence: 0.98,
      effort: 1,
      evidence_refs: [...new Set([...refs, ref])]
    });
  }

  const review = await runIntelligenceCycle({
    workspace_id: "sesha-local",
    objective: "Prioritise evidence-backed receivables investigations without executing external actions.",
    now: assessment.generatedAt || new Date(),
    evidence,
    signals,
    policy: { max_actions: 20, resource_budget: 20 },
    execute: false
  });

  return {
    engine: "vishn-independent-intelligence",
    mode: "model_free",
    status: signals.length ? "review_queue_ready" : "no_exception_detected",
    assessment_id: assessment.id,
    method: review.decision.mathematical_assessment.method,
    priorities: review.decision.selected.map(item => ({
      id: item.id,
      title: item.title,
      priority_score: item.priority_score,
      evidence_refs: item.evidence_refs,
      action: item.action
    })),
    ranked_options: review.decision.mathematical_assessment.ranked_options,
    execution: "recommendation_only",
    guardrails: {
      external_models_used: false,
      customer_contact_performed: false,
      ledger_mutations_performed: false,
      collection_outcome_claimed: false,
      evidence_required: true
    }
  };
}



/**
 * Bounded, model-free dialogue over Sesha's persisted operational records.
 * Unsupported questions remain unsupported; no language model is implied.
 */
export async function respondInWorkspace(store, message) {
  const text = typeof message === "string" ? message.trim() : "";
  const base = {
    engine: "vishn-independent-intelligence",
    mode: "model_free_native_dialogue",
    evidence: [],
    limitations: [
      "Answers are limited to records stored in this Sesha workspace.",
      "A record review does not establish that an external system or bank has changed."
    ]
  };
  if (!text) return { ...base, intent: "invalid_request", confidence: "limited", answer: "Describe the business records or responsibility you want to review." };

  const [responsibilities, assessments] = await Promise.all([
    store.listResponsibilities(),
    store.listReceivablesAssessments()
  ]);
  const q = text.toLowerCase();
  const assessment = assessments[0] || null;
  const evidenceForResponsibilities = items => items.map(item => ({
    ref: "responsibility:" + item.id,
    type: "responsibility_record",
    title: item.title,
    status: item.status
  }));
  const amountLabel = invoice => String(invoice.outstandingMinor ?? 0) + " minor units " + String(invoice.currency || "");

  if (/receivable|invoice|payment|outstanding balance|overdue balance/.test(q)) {
    if (!assessment) return {
      ...base,
      intent: "receivables_unavailable",
      confidence: "high",
      answer: "There is no receivables assessment in this workspace yet. Add the invoice and payment records, then run an assessment. I cannot infer balances without those records.",
      suggested_next_step: "Add invoice and payment CSV files in the source panel."
    };
    const overdue = (assessment.invoices || []).filter(item => ["overdue", "partially_paid_overdue"].includes(item.status));
    const unmatched = assessment.unmatchedPayments || [];
    const invoiceEvidence = (assessment.invoices || []).map(item => ({
      ref: "invoice:" + item.invoiceId,
      type: "receivables_assessment",
      status: item.status
    }));
    const paymentEvidence = unmatched.map(item => ({
      ref: "payment:" + item.paymentId,
      type: "unmatched_payment",
      reason: item.reason
    }));
    if (/unmatched|unallocated/.test(q)) return {
      ...base,
      intent: "unmatched_payments",
      confidence: "high",
      answer: unmatched.length
        ? unmatched.map(item => item.paymentId + " — " + item.reason).join("\n")
        : "The latest assessment contains no unmatched payments.",
      evidence: paymentEvidence,
      limitations: [...base.limitations, ...(assessment.verification?.limitations || [])]
    };
    if (/overdue|past due|late/.test(q)) return {
      ...base,
      intent: "overdue_receivables",
      confidence: "high",
      answer: overdue.length
        ? overdue.map(item => item.invoiceId + " — " + item.status + " — " + amountLabel(item)).join("\n")
        : "The latest assessment contains no invoices marked overdue.",
      evidence: invoiceEvidence.filter(item => overdue.some(invoice => invoice.invoiceId === item.ref.slice("invoice:".length))),
      limitations: [...base.limitations, ...(assessment.verification?.limitations || [])]
    };
    return {
      ...base,
      intent: "receivables_summary",
      confidence: "high",
      answer: "The latest assessment contains " + (assessment.invoices || []).length + " invoices, " + overdue.length + " overdue invoices and " + unmatched.length + " unmatched payments. Amounts are kept in their recorded currencies; no cross-currency total is calculated.",
      evidence: [...invoiceEvidence, ...paymentEvidence],
      limitations: [...base.limitations, ...(assessment.verification?.limitations || [])]
    };
  }

  if (/blocked|stuck|waiting|at risk/.test(q)) {
    const blocked = responsibilities.filter(item => item.status === "blocked" || item.status === "awaiting_approval");
    return {
      ...base,
      intent: "blocked_responsibilities",
      confidence: "high",
      answer: blocked.length
        ? blocked.map(item => item.title + " — " + item.status.replaceAll("_", " ") + (item.currentState?.blocker ? " — " + item.currentState.blocker : "")).join("\n")
        : "No blocked or approval-pending responsibilities are recorded.",
      evidence: evidenceForResponsibilities(blocked)
    };
  }

  if (/status|workspace|responsibilit|task|what is happening|what needs attention/.test(q)) {
    const count = status => responsibilities.filter(item => item.status === status).length;
    return {
      ...base,
      intent: "workspace_status",
      confidence: "high",
      answer: responsibilities.length + " responsibilities are recorded: " + count("active") + " active, " + count("blocked") + " blocked, " + count("awaiting_approval") + " awaiting approval and " + count("completed") + " completed.",
      evidence: evidenceForResponsibilities(responsibilities.slice(0, 100))
    };
  }

  return {
    ...base,
    intent: "outside_current_capability",
    confidence: "limited",
    answer: "I can review responsibilities, identify blocked work, summarise stored workspace state and inspect a saved receivables assessment. This request is outside the capabilities currently implemented in Sesha, so I will not invent an answer.",
    suggested_next_step: "Ask about workspace status, blocked responsibilities, overdue invoices or unmatched payments."
  };
}
