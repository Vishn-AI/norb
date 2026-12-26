/**
 * Freight invoice short-pay and dispute case evaluator.
 *
 * This is a deterministic accounting and evidence gate, not a collections agent.
 * Evidence supplied by a user is unverified unless a trusted server-side verifier
 * adapter independently attests to its source. No adapter is configured by default.
 * Amounts are integer minor units. No network or external side effects occur here.
 */
const object = value => !!value && typeof value === "object" && !Array.isArray(value);
const str = (value, max = 240) => typeof value === "string" ? value.trim().slice(0, max) : "";
const amount = (value, label, allowZero = false) => {
  if (!Number.isSafeInteger(value) || (allowZero ? value < 0 : value <= 0)) {
    throw new Error(label + (allowZero ? " must be a non-negative integer in minor units." : " must be a positive integer in minor units."));
  }
  return value;
};
const sum = values => values.reduce((a, b) => a + b, 0);
const unique = values => new Set(values).size === values.length;
const kinds = new Set(["payment", "payment_reversal", "credit", "credit_reversal"]);
const states = new Set(["pending", "accepted", "rejected"]);
const codes = new Set(["rate_variance", "detention", "layover", "lumper", "fuel_surcharge", "shortage", "damage", "late_delivery", "accessorial", "other"]);
const polarities = new Set(["supporting", "contradicting", "neutral"]);

function normalizeEvidence(items, deductionId, verifier) {
  if (!Array.isArray(items)) throw new Error("Each deduction evidence field must be an array.");
  return items.map(async (raw, index) => {
    if (!object(raw)) throw new Error("Evidence item " + index + " must be an object.");
    const id = str(raw.id, 160), sourceType = str(raw.source_type, 80);
    const sourceRef = str(raw.source_ref, 500), observedAt = str(raw.observed_at, 80);
    const polarity = str(raw.polarity, 20);
    if (!id || !sourceType || !sourceRef || !Number.isFinite(Date.parse(observedAt)) || !polarities.has(polarity)) {
      throw new Error("Evidence requires id, source_type, source_ref, valid observed_at and supported polarity.");
    }
    let attestation = null;
    if (typeof verifier === "function") {
      attestation = await verifier({ id, deduction_id: deductionId, source_type: sourceType, source_ref: sourceRef, observed_at: new Date(observedAt).toISOString() });
    }
    const verified = attestation?.verified === true
      && !!str(attestation.verifier_id, 160)
      && !!str(attestation.receipt_id, 240)
      && Number.isFinite(Date.parse(attestation.verified_at));
    return {
      id, deduction_id: deductionId, source_type: sourceType, source_ref: sourceRef,
      observed_at: new Date(observedAt).toISOString(), polarity,
      verification_status: verified ? "verified" : "unverified",
      verification: verified ? {
        verifier_id: str(attestation.verifier_id, 160),
        receipt_id: str(attestation.receipt_id, 240),
        verified_at: new Date(attestation.verified_at).toISOString()
      } : null
    };
  });
}

function normalizeLedger(entries, invoice) {
  if (!Array.isArray(entries)) throw new Error("ledger_entries must be an array.");
  const ids = entries.map(x => str(x?.id, 160));
  if (ids.some(x => !x) || !unique(ids)) throw new Error("Ledger entry IDs must be present and unique.");
  const byId = new Map();
  const normalized = entries.map(raw => {
    if (!object(raw)) throw new Error("Ledger entries must be objects.");
    const id = str(raw.id, 160), invoiceId = str(raw.invoice_id, 160);
    const kind = str(raw.kind, 40), currency = str(raw.currency, 3).toUpperCase();
    const status = str(raw.status, 20), sourceRef = str(raw.source_ref, 500);
    const value = amount(raw.amount_minor, "Ledger amount");
    if (invoiceId !== invoice.id || currency !== invoice.currency) throw new Error("Ledger entry " + id + " does not match invoice identity and currency.");
    if (!kinds.has(kind) || !["posted", "pending", "void"].includes(status) || !sourceRef) throw new Error("Ledger entry " + id + " has an invalid kind, status or source reference.");
    const reversalOf = str(raw.reversal_of, 160) || null;
    if (kind.endsWith("_reversal") !== !!reversalOf) throw new Error("Reversal entries must reference exactly one original entry.");
    const entry = { id, invoice_id: invoiceId, kind, currency, status, amount_minor: value, source_ref: sourceRef, reversal_of: reversalOf };
    byId.set(id, entry);
    return entry;
  });
  for (const entry of normalized.filter(x => x.reversal_of)) {
    const original = byId.get(entry.reversal_of);
    const expected = entry.kind === "payment_reversal" ? "payment" : "credit";
    if (!original || original.kind !== expected || original.status !== "posted") throw new Error("Reversal " + entry.id + " must reference a posted original " + expected + ".");
  }
  for (const original of normalized.filter(x => x.kind === "payment" || x.kind === "credit")) {
    const reversed = sum(normalized.filter(x => x.kind === original.kind + "_reversal" && x.reversal_of === original.id && x.status === "posted").map(x => x.amount_minor));
    if (reversed > original.amount_minor) throw new Error("Reversals exceed original ledger entry " + original.id + ".");
  }
  return { entries: normalized, byId };
}

export async function evaluateFreightDispute(input = {}, { verifyEvidence } = {}) {
  const invoiceRaw = input.invoice, remittanceRaw = input.remittance;
  if (!object(invoiceRaw)) throw new Error("invoice is required.");
  const invoice = {
    id: str(invoiceRaw.id, 160), number: str(invoiceRaw.number, 100),
    currency: str(invoiceRaw.currency, 3).toUpperCase(),
    total_minor: amount(invoiceRaw.total_minor, "Invoice total")
  };
  if (!invoice.id || !invoice.number || !/^[A-Z]{3}$/.test(invoice.currency)) throw new Error("Invoice requires id, number and a three-letter currency.");
  if (!object(remittanceRaw) || str(remittanceRaw.invoice_id, 160) !== invoice.id) throw new Error("A remittance for this invoice is required.");
  const remittance = {
    id: str(remittanceRaw.id, 160), invoice_id: invoice.id,
    currency: str(remittanceRaw.currency, 3).toUpperCase(),
    paid_minor: amount(remittanceRaw.paid_minor, "Remittance paid amount", true)
  };
  if (!remittance.id || remittance.currency !== invoice.currency) throw new Error("Remittance identity or currency does not match the invoice.");

  const ledger = normalizeLedger(input.ledger_entries || [], invoice);
  const posted = ledger.entries.filter(x => x.status === "posted");
  const netPayments = sum(posted.filter(x => x.kind === "payment").map(x => x.amount_minor))
    - sum(posted.filter(x => x.kind === "payment_reversal").map(x => x.amount_minor));
  const netCredits = sum(posted.filter(x => x.kind === "credit").map(x => x.amount_minor))
    - sum(posted.filter(x => x.kind === "credit_reversal").map(x => x.amount_minor));

  if (!Array.isArray(input.deductions)) throw new Error("deductions must be an array.");
  const deductionIds = input.deductions.map(x => str(x?.id, 160));
  if (deductionIds.some(x => !x) || !unique(deductionIds)) throw new Error("Deduction IDs must be present and unique.");
  const deductions = [];
  for (const raw of input.deductions) {
    if (!object(raw)) throw new Error("Deduction must be an object.");
    const id = str(raw.id, 160), code = str(raw.code, 80), status = str(raw.status, 20);
    const value = amount(raw.amount_minor, "Deduction amount");
    if (!codes.has(code) || !states.has(status)) throw new Error("Deduction " + id + " has an unsupported code or status.");
    const evidence = await Promise.all(normalizeEvidence(raw.evidence || [], id, verifyEvidence));
    const decisionRef = str(raw.decision_ref, 500), decisionReason = str(raw.decision_reason, 1000);
    const creditEntryId = str(raw.credit_entry_id, 160) || null;
    if (status !== "pending" && (!decisionRef || !decisionReason)) throw new Error("Resolved deductions require a decision reference and reason.");
    if (status === "accepted" && !creditEntryId) throw new Error("Accepted deductions must link to a posted credit ledger entry.");
    if (status === "rejected" && creditEntryId) throw new Error("Rejected deductions cannot link to a credit entry.");
    deductions.push({ id, code, status, amount_minor: value, evidence, decision_ref: decisionRef || null, decision_reason: decisionReason || null, credit_entry_id: creditEntryId });
  }

  const anomalies = [];
  const evidenceIds = deductions.flatMap(x => x.evidence.map(e => e.id));
  if (!unique(evidenceIds)) anomalies.push({ code: "EVIDENCE_ID_REUSED" });
  if (netPayments !== remittance.paid_minor) anomalies.push({ code: "REMITTANCE_LEDGER_MISMATCH", expected_minor: remittance.paid_minor, observed_minor: netPayments });
  const deductionTotal = sum(deductions.map(x => x.amount_minor));
  if (remittance.paid_minor + deductionTotal !== invoice.total_minor) anomalies.push({ code: "REMITTANCE_TOTAL_MISMATCH", expected_minor: invoice.total_minor, observed_minor: remittance.paid_minor + deductionTotal });

  const accepted = deductions.filter(x => x.status === "accepted");
  const acceptedCreditIds = accepted.map(x => x.credit_entry_id);
  if (!unique(acceptedCreditIds)) anomalies.push({ code: "CREDIT_ENTRY_REUSED" });
  for (const deduction of accepted) {
    const credit = ledger.byId.get(deduction.credit_entry_id);
    if (!credit || credit.kind !== "credit" || credit.status !== "posted" || credit.amount_minor !== deduction.amount_minor) {
      anomalies.push({ code: "ACCEPTED_DEDUCTION_CREDIT_MISMATCH", deduction_id: deduction.id });
    }
    if (!deduction.evidence.length) anomalies.push({ code: "ACCEPTED_DEDUCTION_WITHOUT_EVIDENCE", deduction_id: deduction.id });
    if (deduction.evidence.some(e => e.verification_status !== "verified")) anomalies.push({ code: "ACCEPTED_DEDUCTION_WITH_UNVERIFIED_EVIDENCE", deduction_id: deduction.id });
  }
  const linkedCredits = new Set(acceptedCreditIds);
  for (const credit of posted.filter(x => x.kind === "credit")) {
    if (!linkedCredits.has(credit.id)) anomalies.push({ code: "UNALLOCATED_CREDIT", credit_entry_id: credit.id });
  }
  for (const deduction of deductions) {
    const polarities = new Set(deduction.evidence.map(x => x.polarity));
    if (deduction.status === "pending") anomalies.push({ code: "UNRESOLVED_DEDUCTION", deduction_id: deduction.id });
    if (polarities.has("supporting") && polarities.has("contradicting")) anomalies.push({ code: "CONFLICTING_EVIDENCE", deduction_id: deduction.id });
    if (deduction.status !== "pending" && !deduction.evidence.length) anomalies.push({ code: "DECISION_WITHOUT_EVIDENCE", deduction_id: deduction.id });
    for (const evidence of deduction.evidence) {
      if (evidence.verification_status !== "verified") anomalies.push({ code: "UNVERIFIED_EVIDENCE", deduction_id: deduction.id, evidence_id: evidence.id });
    }
  }
  if (ledger.entries.some(x => x.status === "pending")) anomalies.push({ code: "PENDING_LEDGER_ENTRY" });
  const balanceDue = invoice.total_minor - netPayments - netCredits;
  if (balanceDue < 0) anomalies.push({ code: "OVER_CREDITED_OR_OVERPAID", balance_minor: balanceDue });
  if (balanceDue > 0) anomalies.push({ code: "BALANCE_REMAINS", balance_minor: balanceDue });

  const blocking = anomalies.length > 0;
  const status = !blocking && balanceDue === 0 ? "closed"
    : anomalies.some(x => x.code.includes("CONFLICT") || x.code.includes("MISMATCH") || x.code === "UNRESOLVED_DEDUCTION") ? "needs_review"
    : anomalies.some(x => x.code.includes("UNVERIFIED")) ? "awaiting_source_verification" : "open";
  return {
    case_id: "freight-dispute:" + invoice.id + ":" + remittance.id,
    status, can_close: status === "closed",
    invoice, remittance: { ...remittance, deductions_minor: deductionTotal },
    ledger: { net_payments_minor: netPayments, net_credits_minor: netCredits },
    balance_due_minor: balanceDue,
    short_paid_minor: Math.max(0, invoice.total_minor - netPayments),
    deductions, anomalies,
    evidence_policy: typeof verifyEvidence === "function" ? "trusted_server_verifier" : "unverified_user_supplied_references",
    evaluated_at: new Date().toISOString(),
    closure_rule: "A case closes only when posted ledger arithmetic, accepted deduction credits, independently attested source evidence and the invoice balance reconcile. User-supplied evidence references and model output are never verification attestations."
  };
}
