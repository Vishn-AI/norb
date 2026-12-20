import { randomUUID } from "node:crypto";

const dateOnly = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const id = (value, label) => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} requires an id.`);
  return value.trim().slice(0, 120);
};
const amount = (value, label) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} amountMinor must be a non-negative safe integer.`);
  return value;
};

/**
 * Deterministic receivables assessment. Amounts are integer minor units
 * (for example cents/paise); currency and invoice references must agree.
 * This function never infers that a payment belongs to an invoice.
 */
export function assessReceivables({ invoices, payments, asOf }) {
  if (!Array.isArray(invoices) || !Array.isArray(payments)) throw new Error("invoices and payments must be arrays.");
  if (!dateOnly(asOf)) throw new Error("asOf must be a valid YYYY-MM-DD date.");
  const invoiceIds = new Set();
  const paymentIds = new Set();
  const normalizedInvoices = invoices.map((invoice, index) => {
    if (!invoice || typeof invoice !== "object") throw new Error(`Invoice ${index + 1} is invalid.`);
    const invoiceId = id(invoice.id, "Invoice");
    if (invoiceIds.has(invoiceId)) throw new Error(`Duplicate invoice id: ${invoiceId}`);
    invoiceIds.add(invoiceId);
    if (!dateOnly(invoice.dueDate)) throw new Error(`Invoice ${invoiceId} requires a valid dueDate.`);
    const currency = String(invoice.currency || "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`Invoice ${invoiceId} requires a three-letter currency.`);
    return { id: invoiceId, customerId: id(invoice.customerId, "Invoice customer"), amountMinor: amount(invoice.amountMinor, "Invoice"), currency, dueDate: invoice.dueDate };
  });
  const normalizedPayments = payments.map((payment, index) => {
    if (!payment || typeof payment !== "object") throw new Error(`Payment ${index + 1} is invalid.`);
    const paymentId = id(payment.id, "Payment");
    if (paymentIds.has(paymentId)) throw new Error(`Duplicate payment id: ${paymentId}`);
    paymentIds.add(paymentId);
    if (!dateOnly(payment.paidAt)) throw new Error(`Payment ${paymentId} requires a valid paidAt date.`);
    const currency = String(payment.currency || "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`Payment ${paymentId} requires a three-letter currency.`);
    return { id: paymentId, invoiceId: payment.invoiceId ? String(payment.invoiceId).trim() : null, customerId: id(payment.customerId, "Payment customer"), amountMinor: amount(payment.amountMinor, "Payment"), currency, paidAt: payment.paidAt };
  });

  const allocations = new Map(normalizedInvoices.map(invoice => [invoice.id, []]));
  const unmatchedPayments = [];
  const exceptions = [];
  for (const payment of normalizedPayments) {
    if (payment.paidAt > asOf) {
      exceptions.push({ type: "payment_after_assessment_date", paymentId: payment.id, invoiceId: payment.invoiceId, evidence: [`payment:${payment.id}`] });
      continue;
    }
    if (!payment.invoiceId) {
      unmatchedPayments.push({ paymentId: payment.id, reason: "invoice_reference_missing", evidence: [`payment:${payment.id}`] });
      continue;
    }
    const invoice = normalizedInvoices.find(item => item.id === payment.invoiceId);
    if (!invoice) {
      unmatchedPayments.push({ paymentId: payment.id, reason: "invoice_not_found", evidence: [`payment:${payment.id}`] });
      continue;
    }
    if (invoice.customerId !== payment.customerId || invoice.currency !== payment.currency) {
      exceptions.push({ type: "payment_identity_or_currency_mismatch", invoiceId: invoice.id, paymentId: payment.id, evidence: [`invoice:${invoice.id}`, `payment:${payment.id}`] });
      continue;
    }
    allocations.get(invoice.id).push(payment);
  }

  const assessedInvoices = normalizedInvoices.map(invoice => {
    const matched = allocations.get(invoice.id);
    const paidMinor = matched.reduce((sum, payment) => sum + payment.amountMinor, 0);
    const outstandingMinor = Math.max(0, invoice.amountMinor - paidMinor);
    const status = paidMinor > invoice.amountMinor ? "overpaid"
      : paidMinor === invoice.amountMinor ? "paid"
      : paidMinor > 0 ? (invoice.dueDate < asOf ? "partially_paid_overdue" : "partially_paid")
      : invoice.dueDate < asOf ? "overdue" : "open";
    if (status === "overpaid") exceptions.push({ type: "overpayment", invoiceId: invoice.id, excessMinor: paidMinor - invoice.amountMinor, evidence: [`invoice:${invoice.id}`, ...matched.map(payment => `payment:${payment.id}`)] });
    return {
      invoiceId: invoice.id, customerId: invoice.customerId, currency: invoice.currency,
      invoiceAmountMinor: invoice.amountMinor, matchedPaymentMinor: paidMinor,
      outstandingMinor, dueDate: invoice.dueDate, status,
      paymentIds: matched.map(payment => payment.id),
      evidence: [`invoice:${invoice.id}`, ...matched.map(payment => `payment:${payment.id}`)]
    };
  });
  const totals = {};
  for (const invoice of assessedInvoices) {
    const current = totals[invoice.currency] ??= { outstandingMinor: 0, overdueMinor: 0, invoiceCount: 0, overdueCount: 0 };
    current.outstandingMinor += invoice.outstandingMinor;
    current.invoiceCount += 1;
    if (invoice.status === "overdue" || invoice.status === "partially_paid_overdue") {
      current.overdueMinor += invoice.outstandingMinor;
      current.overdueCount += 1;
    }
  }
  return {
    id: randomUUID(), type: "receivables_assessment", asOf,
    generatedAt: new Date().toISOString(),
    sourceCounts: { invoices: normalizedInvoices.length, payments: normalizedPayments.length },
    invoices: assessedInvoices, unmatchedPayments, exceptions, totals,
    verification: {
      method: "deterministic_reference_customer_currency_amount_and_due_date_checks",
      passed: true,
      limitations: ["Payments without an explicit invoiceId are not auto-allocated.", "This assessment does not prove bank settlement or independently confirm source-system completeness.", "Amounts use integer minor units and are not converted across currencies."]
    }
  };
}
