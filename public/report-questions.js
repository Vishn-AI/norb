const clean = value => typeof value === "string" ? value.trim() : "";
const money = (minor, currency) => {
  const amount = Number(minor);
  if (!Number.isFinite(amount)) return "not available";
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: currency || "USD" }).format(amount / 100);
  } catch {
    return (amount / 100).toFixed(2) + " " + (currency || "");
  }
};
const unique = values => [...new Set(values.filter(Boolean).map(String))];
const asList = value => Array.isArray(value) ? value : typeof value === "string" && value.trim() ? [value.trim()] : [];

function evidenceRefs(findings) {
  return unique((findings || []).flatMap(f => (f.evidence || f.evidence_found || []).map(e => e.ref || e.source_ref)));
}

/**
 * Query one investigation report without a hosted language model.
 * Every answer is constrained to fields and evidence already present in that report.
 */
export function answerReportQuestion(question, report) {
  const q = clean(question);
  if (!q || q.length > 500) throw new TypeError("Question must contain 1–500 characters.");
  if (!report || typeof report !== "object" || !Array.isArray(report.findings) || !report.metrics) {
    throw new TypeError("A complete Sesha investigation report is required.");
  }

  const metrics = report.metrics || {};
  const finance = report.financial || {};
  const reconciliation = finance.reconciliation || {};
  const currency = finance.currency || "USD";
  const findings = report.findings || [];
  const result = (answer, selected = [], status = "answered") => ({
    status,
    answer,
    evidence_refs: evidenceRefs(selected),
    report_id: clean(report.report_id) || null,
    scope: "current_report_only",
    limitations: ["This deterministic query reads only the supplied investigation report. It is not open-ended reasoning and does not verify the underlying business source again."]
  });

  const requestedId = q.match(/\b(?:FIN|REV|REC|RISK|COM)-[A-Z0-9_-]+\b/i)?.[0];
  if (requestedId) {
    const selectedById = findings.filter(f => clean(f.id).toLowerCase() === requestedId.toLowerCase());
    if (selectedById.length) {
      const finding = selectedById[0];
      const conclusions = asList(finding.supported_conclusions || finding.reasoning);
      const uncertainties = asList(finding.uncertainties || finding.uncertainty);
      const actions = asList(finding.recommended_actions);
      return result([
        clean(finding.title) || clean(finding.id),
        conclusions.length ? "Supported conclusions: " + conclusions.join(" ") : "",
        uncertainties.length ? "Uncertainty: " + uncertainties.join(" ") : "",
        actions.length ? "Review actions: " + actions.join(" ") : ""
      ].filter(Boolean).join("\n"), selectedById);
    }
    return result("Finding " + requestedId + " is not present in this report.", [], "unsupported");
  }

  if (/\b(help|what can i ask|what can you answer)\b/i.test(q)) {
    return result("I can answer questions about this report's overall summary, overdue receivables, unmatched payments, expenses, or a finding by its ID or title. Ask about one of those subjects; I will cite the report evidence available for it.", []);
  }

  if (/\b(summary|overview|overall|brief me)\b/i.test(q)) {
    return result(clean(report.executive_summary) || "The report contains " + findings.length + " finding(s). No executive summary was recorded.", findings);
  }

  if (/\b(overdue|past due|late invoice|ageing|aging)\b/i.test(q)) {
    const selected = findings.filter(f => /receivables|overdue/i.test([f.category, f.id, f.title].join(" ")));
    const count = Number(metrics.overdue_invoice_count);
    const amount = metrics.total_overdue_minor;
    const debtors = Array.isArray(finance.top_debtors) ? finance.top_debtors.filter(d => Number(d.overdue_minor) > 0).slice(0, 3) : [];
    const debtorText = debtors.length ? " Largest recorded overdue balances: " + debtors.map(d => clean(d.customer) + " (" + money(d.overdue_minor, currency) + ")").join("; ") + "." : "";
    return result(
      (Number.isFinite(count) ? count : "An unrecorded number of") + " invoice(s) are overdue, totalling " + money(amount, currency) + "." + debtorText,
      selected
    );
  }

  if (/\b(unmatched|unapplied|orphan|unallocated)\b/i.test(q)) {
    const selected = findings.filter(f => /reconciliation|unapplied|payment/i.test([f.category, f.id, f.title].join(" ")));
    const count = Number(reconciliation.unmatched_payment_count ?? metrics.unmatched_payment_count);
    const orphan = Number(reconciliation.orphan_payment_count ?? metrics.orphan_payment_count);
    return result(
      (Number.isFinite(count) ? count : "The report does not record a count of") + " unmatched payment(s) and " +
      (Number.isFinite(orphan) ? orphan : "an unrecorded number of") + " orphan invoice reference(s) were recorded. " +
      "A payment is not allocated by this query; inspect the cited source rows before changing a ledger.",
      selected
    );
  }

  if (/\b(expense|spend|vendor cost|costs)\b/i.test(q)) {
    const selected = findings.filter(f => /expense|vendor|cost/i.test([f.category, f.id, f.title].join(" ")));
    const count = Number(metrics.expense_count);
    return result(
      "The report analysed " + (Number.isFinite(count) ? count : "an unrecorded number of") +
      " expense row(s), totalling " + money(metrics.total_expenses_minor, currency) + ". " +
      "This is a summary of supplied records, not a bank statement or proof of payment.",
      selected
    );
  }

  const terms = q.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 3);
  const selected = findings.filter(f => terms.some(term => [f.id, f.title, f.category].join(" ").toLowerCase().includes(term)));

  if (selected.length) {
    const finding = selected[0];
    const conclusions = finding.supported_conclusions || finding.reasoning || [];
    const uncertainties = finding.uncertainties || (finding.uncertainty ? [finding.uncertainty] : []);
    const actions = finding.recommended_actions || [];
    return result([
      clean(finding.title) || clean(finding.id),
      conclusions.length ? "Supported conclusions: " + conclusions.join(" ") : "",
      uncertainties.length ? "Uncertainty: " + uncertainties.join(" ") : "",
      actions.length ? "Review actions: " + actions.join(" ") : ""
    ].filter(Boolean).join("\n"), selected);
  }

  return result("I cannot answer that from this report. I can answer questions about the summary, overdue receivables, unmatched payments, expenses, or a finding ID/title. I will not infer information that the report does not contain.", [], "unsupported");
}
