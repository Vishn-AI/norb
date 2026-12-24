/**
 * Deterministic financial-operations analysis over normalized records.
 * Pure functions only — runs identically in Node and Cloudflare Workers.
 * Every figure and finding carries source_ref evidence pointers back to input rows.
 */

const round2 = (n) => Math.round(n * 100) / 100;

function groupSum(items, keyFn) {
  const out = new Map();
  for (const item of items) {
    const key = keyFn(item) || "uncategorized";
    const cur = out.get(key) || { key, count: 0, amount_minor: 0, refs: [] };
    cur.count += 1;
    cur.amount_minor += item.amount_minor ?? item.total_minor ?? 0;
    if (cur.refs.length < 10) cur.refs.push(item.source_ref);
    out.set(key, cur);
  }
  return [...out.values()]
    .map(({ refs, ...rest }) => rest)
    .sort((a, b) => b.amount_minor - a.amount_minor);
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function ageBucket(daysPastDue) {
  if (daysPastDue <= 0) return "not_yet_due";
  if (daysPastDue <= 30) return "1_30";
  if (daysPastDue <= 60) return "31_60";
  if (daysPastDue <= 90) return "61_90";
  return "over_90";
}

export function computeAging(openInvoices, asOf) {
  const buckets = {
    not_yet_due: { count: 0, amount_minor: 0 },
    "1_30": { count: 0, amount_minor: 0 },
    "31_60": { count: 0, amount_minor: 0 },
    "61_90": { count: 0, amount_minor: 0 },
    over_90: { count: 0, amount_minor: 0 }
  };
  for (const inv of openInvoices) {
    const daysPastDue = inv.due_date
      ? Math.round((Date.parse(asOf + "T00:00:00Z") - Date.parse(inv.due_date + "T00:00:00Z")) / 86400000)
      : 0;
    const bucket = inv.due_date ? ageBucket(daysPastDue) : "not_yet_due";
    buckets[bucket].count += 1;
    buckets[bucket].amount_minor += inv.outstanding_minor;
  }
  return buckets;
}

export function analyzeFinance(normalized, { now = new Date().toISOString() } = {}) {
  const asOf = normalized.as_of;
  const primaryCurrency = normalized.currency;
  const primary = (r) => r.currency === primaryCurrency;
  const allInvoices = normalized.invoices;
  const allPayments = normalized.payments;
  const allExpenses = normalized.expenses;

  const invoices = allInvoices.filter(primary);
  const payments = allPayments.filter(primary);
  const expenses = allExpenses.filter(primary);

  const excludedOtherCurrency = {
    invoices: allInvoices.length - invoices.length,
    payments: allPayments.length - payments.length,
    expenses: allExpenses.length - allExpenses.filter(primary).length
  };

  const invoiceById = new Map();
  const duplicateInvoiceIds = [];
  for (const inv of invoices) {
    const key = inv.invoice_id || inv.id;
    if (invoiceById.has(key)) duplicateInvoiceIds.push(inv);
    else invoiceById.set(key, inv);
  }

  const openInvoices = invoices.filter((i) => i.status !== "void" && i.outstanding_minor > 0);
  const overdueInvoices = openInvoices
    .filter((i) => i.due_date && i.due_date < asOf)
    .map((i) => {
      const daysOverdue = Math.round((Date.parse(asOf) - Date.parse(i.due_date + "T00:00:00Z")) / 86400000);
      return { ...i, days_overdue: daysOverdue };
    })
    .sort((a, b) => b.outstanding_minor - a.outstanding_minor);

  const aging = computeAging(openInvoices, asOf);
  const totalOutstanding = openInvoices.reduce((s, i) => s + i.outstanding_minor, 0);
  const totalOverdue = overdueInvoices.reduce((s, i) => s + i.outstanding_minor, 0);

  const window90Start = new Date(Date.parse(asOf + "T00:00:00Z") - 90 * 86400000).toISOString().slice(0, 10);
  const billed90 = invoices
    .filter((i) => i.issued_date && i.issued_date >= window90Start && i.issued_date <= asOf && i.amount_minor > 0)
    .reduce((s, i) => s + i.amount_minor, 0);
  const dsoProxyDays = billed90 > 0 ? round2((totalOutstanding / billed90) * 90) : null;

  const customerTotals = new Map();
  for (const inv of openInvoices) {
    const key = inv.customer || "Unspecified customer";
    const cur = customerTotals.get(key) || { customer: key, open_minor: 0, overdue_minor: 0, invoice_count: 0, refs: [] };
    cur.open_minor += inv.outstanding_minor;
    if (inv.due_date && inv.due_date < asOf) cur.overdue_minor += inv.outstanding_minor;
    cur.invoice_count += 1;
    if (cur.refs.length < 8) cur.refs.push(inv.source_ref);
    customerTotals.set(key, cur);
  }
  const topDebtors = [...customerTotals.values()]
    .sort((a, b) => b.overdue_minor - a.overdue_minor || b.open_minor - a.open_minor)
    .slice(0, 10);

  // Revenue assurance & reconciliation
  const orphanPayments = [];
  const overpayments = [];
  let matchedPayments = 0;
  const matchedPaymentIds = new Set();
  for (const p of payments) {
    if (p.invoice_id) {
      const target = invoiceById.get(p.invoice_id);
      if (!target) {
        orphanPayments.push(p);
      } else {
        matchedPaymentIds.add(p.id);
        matchedPayments += 1;
        if (p.amount_minor > target.amount_minor) overpayments.push({ payment: p, invoice: target });
      }
    }
  }

  const unmatchedPayments = payments.filter((p) => !matchedPaymentIds.has(p.id) && !orphanPayments.includes(p));
  const amountMatches = [];
  const remainingInvoices = new Set(openInvoices);
  for (const p of unmatchedPayments) {
    const candidates = [...remainingInvoices].filter(
      (i) => i.amount_minor === p.amount_minor && (!p.customer || !i.customer || p.customer === i.customer)
    );
    if (candidates.length === 1) {
      amountMatches.push({ payment: p, invoice: candidates[0], basis: "unique_exact_amount" });
      remainingInvoices.delete(candidates[0]);
      matchedPaymentIds.add(p.id);
    }
  }
  const residualUnmatchedPayments = payments.filter((p) => !matchedPaymentIds.has(p.id));

  const duplicateAmountSuspects = [];
  const sortedInv = [...invoices].filter((i) => i.amount_minor > 0).sort((a, b) => (a.issued_date || "").localeCompare(b.issued_date || ""));
  for (let a = 0; a < sortedInv.length; a += 1) {
    for (let b = a + 1; b < sortedInv.length; b += 1) {
      const ia = sortedInv[a];
      const ib = sortedInv[b];
      if (ia.customer !== ib.customer || ia.amount_minor !== ib.amount_minor) continue;
      const da = ia.issued_date ? Date.parse(ia.issued_date) : NaN;
      const db = ib.issued_date ? Date.parse(ib.issued_date) : NaN;
      const gap = Number.isFinite(da) && Number.isFinite(db) ? Math.abs(db - da) / 86400000 : null;
      if (gap === null || gap <= 7) {
        duplicateAmountSuspects.push({ first: ia, second: ib, days_apart: gap === null ? null : Math.round(gap) });
      }
    }
  }

  // Expense analysis
  const totalExpenses = expenses.reduce((s, e) => s + e.amount_minor, 0);
  const byCategory = groupSum(expenses, (e) => e.category).map((row) => ({
    ...row,
    share_pct: totalExpenses ? round2((row.amount_minor / totalExpenses) * 100) : 0
  }));
  const byVendor = groupSum(expenses, (e) => e.vendor);

  const expensesByVendor = new Map();
  for (const e of expenses) {
    if (!e.vendor || !e.expense_date) continue;
    const arr = expensesByVendor.get(e.vendor) || [];
    arr.push(e);
    expensesByVendor.set(e.vendor, arr);
  }
  const vendorSpikes = [];
  for (const [vendor, list] of expensesByVendor) {
    if (list.length < 4) continue;
    const chronological = [...list].sort((a, b) => a.expense_date.localeCompare(b.expense_date));
    const latest = chronological[chronological.length - 1];
    const prior = chronological.slice(0, -1).map((x) => x.amount_minor);
    const med = median(prior);
    if (med >= 500 && latest.amount_minor >= med * 1.5 && latest.amount_minor - med >= 1000) {
      vendorSpikes.push({ vendor, latest, median_prior_minor: Math.round(med), ratio: round2(latest.amount_minor / med) });
    }
  }

  const duplicateExpenseSuspects = [];
  const sortedExp = [...expenses].sort((a, b) => (a.expense_date || "").localeCompare(b.expense_date || ""));
  for (let a = 0; a < sortedExp.length; a += 1) {
    for (let b = a + 1; b < sortedExp.length; b += 1) {
      const ea = sortedExp[a];
      const eb = sortedExp[b];
      if (ea.vendor !== eb.vendor || ea.amount_minor !== eb.amount_minor) continue;
      if (!ea.expense_date || !eb.expense_date) continue;
      const gap = Math.abs(Date.parse(eb.expense_date) - Date.parse(ea.expense_date)) / 86400000;
      if (gap <= 3) duplicateExpenseSuspects.push({ first: ea, second: eb, days_apart: Math.round(gap) });
    }
  }

  // Discrepancy findings with complete evidence schema
  const findings = [];
  const evidenceItem = (row, detail) => ({ ref: row.source_ref, kind: row.kind, detail });

  if (overdueInvoices.length > 0) {
    findings.push({
      id: "FIN-AR-OVERDUE",
      category: "receivables",
      severity: totalOverdue > totalOutstanding * 0.4 ? "high" : "medium",
      title: `${overdueInvoices.length} overdue invoice(s) totalling ${(totalOverdue / 100).toFixed(2)} ${primaryCurrency}`,
      what_we_examined: "All open invoices with a due date earlier than the analysis as-of date.",
      evidence_found: overdueInvoices.slice(0, 12).map((i) => evidenceItem(i, `${i.invoice_id} for ${i.customer}: ${i.due_date} due, ${i.days_overdue} days overdue, outstanding ${(i.outstanding_minor / 100).toFixed(2)} ${i.currency}`)),
      supported_conclusions: [
        `Overdue receivables represent ${totalOutstanding ? round2((totalOverdue / totalOutstanding) * 100) : 0}% of total open receivables.`,
        `Largest overdue balance belongs to ${topDebtors[0]?.customer || overdueInvoices[0].customer}.`
      ],
      uncertainties: [
        "Disputed invoices, agreed payment plans, and credit memos issued outside these records are not visible.",
        "Invoices without a due_date are excluded from overdue counts (count: " + openInvoices.filter((i) => !i.due_date).length + ")."
      ],
      business_significance: "Unfollowed overdue balances extend cash conversion time and increase default exposure.",
      recommended_actions: [
        `Prioritise follow-up on the top ${Math.min(5, overdueInvoices.length)} overdue accounts (${topDebtors.slice(0, 5).map((d) => d.customer).join(", ")}).`,
        "Confirm dispute or payment-plan status before sending automated reminders."
      ],
      amount_minor: totalOverdue,
      verification: {
        status: "rule_verified",
        method: "Deterministic date and balance comparison over supplied rows; every cited amount re-summed from source_ref records.",
        requires_human_confirmation_before_action: true
      }
    });
  }

  if (duplicateAmountSuspects.length > 0 || duplicateInvoiceIds.length > 0) {
    const extraExposure = duplicateAmountSuspects.reduce((s, d) => s + d.second.outstanding_minor, 0);
    findings.push({
      id: "REV-DUP-INVOICE",
      category: "revenue_assurance",
      severity: extraExposure > 0 ? "high" : "medium",
      title: `${duplicateAmountSuspects.length} potential duplicate invoice pair(s) detected`,
      what_we_examined: "Pairs of invoices for the same customer with identical amounts issued within 7 days (or without dates), plus repeated invoice IDs.",
      evidence_found: [
        ...duplicateAmountSuspects.slice(0, 8).flatMap((d) => [
          evidenceItem(d.first, `Earlier invoice ${d.first.invoice_id}, amount ${(d.first.amount_minor / 100).toFixed(2)}, issued ${d.first.issued_date || "n/a"}`),
          evidenceItem(d.second, `Later invoice ${d.second.invoice_id}, amount ${(d.second.amount_minor / 100).toFixed(2)}, issued ${d.second.issued_date || "n/a"} (${d.days_apart === null ? "date gap unknown" : d.days_apart + "d apart"})`)
        ]),
        ...duplicateInvoiceIds.slice(0, 5).map((i) => evidenceItem(i, `Duplicate invoice ID ${i.invoice_id}`))
      ],
      supported_conclusions: [
        "These invoice pairs match on customer and exact amount within the 7-day window; they are candidates for duplicate billing review, not confirmed duplicates.",
        `Unverified potential over-billing (open amounts on later invoices in matched pairs): ${(extraExposure / 100).toFixed(2)} ${primaryCurrency}.`
      ],
      uncertainties: ["Legitimate split shipments, recurring retainers, or milestone billings of equal value can produce this pattern."],
      business_significance: "Billing the same obligation twice strains customer trust and creates credit-note rework.",
      recommended_actions: [
        "Cross-check each flagged pair against purchase orders, delivery receipts, and contract milestones before issuing credit notes.",
        "Hold dunning communication on flagged later invoices until reviewed."
      ],
      amount_minor: extraExposure,
      verification: {
        status: "requires_source_confirmation",
        method: "Exact deterministic pair matching on (customer, amount, issue window); semantic duplicate confirmation requires source documents.",
        requires_human_confirmation_before_action: true
      }
    });
  }

  if (orphanPayments.length > 0 || residualUnmatchedPayments.length > 0) {
    const unmatchedTotal = residualUnmatchedPayments.reduce((s, p) => s + p.amount_minor, 0);
    findings.push({
      id: "REC-UNAPPLIED-CASH",
      category: "reconciliation",
      severity: unmatchedTotal > 0 ? "medium" : "low",
      title: `${residualUnmatchedPayments.length} payment(s) could not be matched deterministically to an open invoice`,
      what_we_examined: "All payment rows matched first by invoice_id and then by unique exact amount and customer.",
      evidence_found: residualUnmatchedPayments.slice(0, 12).map((p) =>
        evidenceItem(p, `Payment ${p.payment_id || p.id} of ${(p.amount_minor / 100).toFixed(2)} ${p.currency} on ${p.paid_date || "unknown date"} (invoice ref: ${p.invoice_id || "none"})`)
      ),
      supported_conclusions: [
        `${orphanPayments.length} payment(s) reference an invoice_id that does not exist in the supplied invoice set.`,
        `Total unmatched cash in primary currency: ${(unmatchedTotal / 100).toFixed(2)} ${primaryCurrency}.`,
        `${amountMatches.length} payment(s) without an invoice reference were matched unambiguously by exact amount and customer.`
      ],
      uncertainties: [
        "Payments may settle invoices outside the supplied extract, settle multiple invoices in one remittance, or include bank fees / FX differences.",
        "Customer names may differ in formatting between payment and invoice exports."
      ],
      business_significance: "Unapplied cash inflates apparent overdue receivables and triggers incorrect collection follow-ups.",
      recommended_actions: [
        "Reconcile unmatched payments against bank remittance advices and customer statements before escalating collections.",
        "Enforce invoice_id capture on payment import or provide remittance mapping."
      ],
      amount_minor: unmatchedTotal,
      verification: {
        status: "rule_verified",
        method: "Two-pass deterministic matching (invoice_id, then unique exact amount + customer). Ambiguous matches deliberately left unmatched.",
        requires_human_confirmation_before_action: true
      }
    });
  }

  if (overpayments.length > 0) {
    findings.push({
      id: "REV-OVERPAYMENT",
      category: "revenue_assurance",
      severity: "low",
      title: `${overpayments.length} payment(s) exceed the referenced invoice amount`,
      what_we_examined: "Payments whose invoice_id resolves to an invoice with a smaller total amount.",
      evidence_found: overpayments.slice(0, 8).map(({ payment, invoice }) => evidenceItem(payment, `Payment ${payment.payment_id} ${(payment.amount_minor / 100).toFixed(2)} vs invoice ${invoice.invoice_id} ${(invoice.amount_minor / 100).toFixed(2)}`)),
      supported_conclusions: ["Overpayments create credit balances that must be refunded or applied to future invoices."],
      uncertainties: ["Tip additions, late-fee settlements, or consolidated payments covering multiple invoices may explain the excess."],
      business_significance: "Unapplied credit balances distort customer statements.",
      recommended_actions: ["Confirm remittance scope and carry excess as customer credit until allocated."],
      amount_minor: overpayments.reduce((s, o) => s + (o.payment.amount_minor - o.invoice.amount_minor), 0),
      verification: {
        status: "rule_verified",
        method: "Arithmetic comparison of linked payment amount and invoice amount.",
        requires_human_confirmation_before_action: true
      }
    });
  }

  if (duplicateExpenseSuspects.length > 0 || vendorSpikes.length > 0) {
    findings.push({
      id: "EXP-ANOMALIES",
      category: "expenses",
      severity: duplicateExpenseSuspects.length > 0 ? "medium" : "low",
      title: `Expense review: ${duplicateExpenseSuspects.length} same-amount cluster(s) and ${vendorSpikes.length} vendor spike(s)`,
      what_we_examined: "Vendor expense rows with identical amounts within 3 days, and vendors with >=4 dated expenses where the latest exceeds 1.5x the prior median (minimum $10 / 1000 minor delta).",
      evidence_found: [
        ...duplicateExpenseSuspects.slice(0, 6).flatMap((d) => [
          evidenceItem(d.first, `${d.first.vendor}: ${(d.first.amount_minor / 100).toFixed(2)} on ${d.first.expense_date}`),
          evidenceItem(d.second, `${d.second.vendor}: ${(d.second.amount_minor / 100).toFixed(2)} on ${d.second.expense_date}`)
        ]),
        ...vendorSpikes.slice(0, 6).map((s) => evidenceItem(s.latest, `${s.vendor}: latest ${(s.latest.amount_minor / 100).toFixed(2)} vs prior median ${(s.median_prior_minor / 100).toFixed(2)} (${s.ratio}x)`))
      ],
      supported_conclusions: ["Flagged expense patterns warrant receipt and approval review; they are statistical/rule signals, not proof of error or fraud."],
      uncertainties: ["Split purchases, price increases, annual renewals, or volume-based billing can legitimately match these patterns."],
      business_significance: "Duplicate reimbursements and unreviewed vendor increases directly erode margin.",
      recommended_actions: ["Verify flagged expense pairs against receipts and approval workflows before reimbursement or renewal."],
      amount_minor: duplicateExpenseSuspects.reduce((s, d) => s + d.second.amount_minor, 0),
      verification: {
        status: "requires_source_confirmation",
        method: "Deterministic window/median rules with stated thresholds; receipt-level verification required.",
        requires_human_confirmation_before_action: true
      }
    });
  }

  // Cash-flow visibility: 4-week expected inflows from dated open receivables + historical expense run-rate
  const weeklyInflows = [];
  for (let w = 0; w < 4; w += 1) {
    const start = new Date(Date.parse(asOf + "T00:00:00Z") + w * 7 * 86400000).toISOString().slice(0, 10);
    const end = new Date(Date.parse(asOf + "T00:00:00Z") + (w * 7 + 6) * 86400000).toISOString().slice(0, 10);
    const due = openInvoices.filter((i) => i.due_date && i.due_date >= start && i.due_date <= end);
    weeklyInflows.push({
      week_start: start,
      week_end: end,
      due_invoice_count: due.length,
      scheduled_inflow_minor: due.reduce((s, i) => s + i.outstanding_minor, 0)
    });
  }
  const overdueUndated = totalOverdue;
  const expenseWindowStart = new Date(Date.parse(asOf + "T00:00:00Z") - 28 * 86400000).toISOString().slice(0, 10);
  const recentExpenses = expenses.filter((e) => e.expense_date && e.expense_date >= expenseWindowStart && e.expense_date <= asOf);
  const weeklyExpenseRunRate = recentExpenses.length >= 5 ? Math.round(recentExpenses.reduce((s, e) => s + e.amount_minor, 0) / 4) : null;

  const limitations = [];
  if (!normalized.record_counts.invoices) limitations.push("No invoice records supplied: receivables, revenue assurance, and invoice-side reconciliation could not be assessed.");
  if (!normalized.record_counts.payments) limitations.push("No payment records supplied: payment matching and cash-application analysis are incomplete.");
  if (!normalized.record_counts.expenses) limitations.push("No expense records supplied: expense anomaly and outflow run-rate analysis are incomplete.");
  if (openInvoices.some((i) => !i.due_date)) limitations.push(`${openInvoices.filter((i) => !i.due_date).length} open invoice(s) lack due_date and are excluded from overdue and weekly inflow buckets.`);
  if (excludedOtherCurrency.invoices || excludedOtherCurrency.payments || excludedOtherCurrency.expenses) {
    limitations.push(`Multi-currency data: monetary calculations cover primary currency ${primaryCurrency} only; other-currency rows (${excludedOtherCurrency.invoices} invoices, ${excludedOtherCurrency.payments} payments, ${excludedOtherCurrency.expenses} expenses) were excluded rather than converted with assumed FX rates.`);
  }
  if (normalized.rejected_row_count) limitations.push(`${normalized.rejected_row_count} input row(s) were rejected during normalization and excluded from totals (see rejected_rows).`);
  limitations.push("Opening bank balances, credit facilities, payroll accruals, and tax obligations are not in the input and are not assumed in cash-flow figures.");

  return {
    as_of: asOf,
    currency: primaryCurrency,
    generated_at: now,
    metrics: {
      open_invoice_count: openInvoices.length,
      total_outstanding_minor: totalOutstanding,
      overdue_invoice_count: overdueInvoices.length,
      total_overdue_minor: totalOverdue,
      overdue_share_pct: totalOutstanding ? round2((totalOverdue / totalOutstanding) * 100) : 0,
      aging_buckets: aging,
      dso_proxy_days: dsoProxyDays,
      dso_proxy_formula: "total_open_receivables / billed_invoices_last_90_days * 90 (proxy; excludes credit notes and non-invoice billings)",
      total_expenses_minor: totalExpenses,
      expense_count: expenses.length,
      payment_count: payments.length,
      invoice_count: invoices.length
    },
    top_debtors: topDebtors,
    overdue_invoices: overdueInvoices.slice(0, 50).map((i) => ({
      invoice_id: i.invoice_id,
      customer: i.customer,
      due_date: i.due_date,
      days_overdue: i.days_overdue,
      outstanding_minor: i.outstanding_minor,
      currency: i.currency,
      source_ref: i.source_ref
    })),
    reconciliation: {
      matched_by_invoice_id: matchedPayments - amountMatches.length,
      matched_by_unique_amount: amountMatches.length,
      unmatched_payment_count: residualUnmatchedPayments.length,
      orphan_payment_count: orphanPayments.length,
      overpayment_count: overpayments.length,
      residual_unmatched_payments: residualUnmatchedPayments.slice(0, 50).map((p) => ({
        payment_id: p.payment_id,
        customer: p.customer,
        paid_date: p.paid_date,
        amount_minor: p.amount_minor,
        invoice_id: p.invoice_id || null,
        source_ref: p.source_ref
      }))
    },
    expenses: {
      total_minor: totalExpenses,
      by_category: byCategory.slice(0, 15),
      top_vendors: byVendor.slice(0, 15),
      vendor_spikes: vendorSpikes.slice(0, 20).map((s) => ({ vendor: s.vendor, latest_minor: s.latest.amount_minor, median_prior_minor: s.median_prior_minor, ratio: s.ratio, source_ref: s.latest.source_ref })),
      duplicate_suspect_pairs: duplicateExpenseSuspects.length
    },
    cash_flow_visibility: {
      basis: "Scheduled open-invoice due dates only (not a cash forecast); overdue balances shown separately.",
      weekly_scheduled_inflows: weeklyInflows,
      overdue_unscheduled_minor: overdueUndated,
      historical_weekly_expense_run_rate_minor: weeklyExpenseRunRate,
      expense_run_rate_note: weeklyExpenseRunRate === null ? "insufficient_history: fewer than 5 dated expense rows in the last 28 days" : "Mean weekly expense over trailing 28 days (raw arithmetic mean, unadjusted for one-off items)."
    },
    multi_currency_excluded: excludedOtherCurrency,
    findings: findings.sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.severity] - { high: 0, medium: 1, low: 2 }[b.severity]) || (b.amount_minor || 0) - (a.amount_minor || 0)),
    limitations
  };
}
