import test from "node:test";
import assert from "node:assert/strict";
import { assessReceivables } from "../src/core/operations.js";

test("receivables assessment reconciles explicit references and identifies overdue balances", () => {
  const result = assessReceivables({
    asOf: "2026-12-20",
    invoices: [
      { id: "INV-1", customerId: "C-1", amountMinor: 10000, currency: "INR", dueDate: "2026-12-10" },
      { id: "INV-2", customerId: "C-2", amountMinor: 5000, currency: "INR", dueDate: "2026-12-25" }
    ],
    payments: [
      { id: "PAY-1", invoiceId: "INV-1", customerId: "C-1", amountMinor: 4000, currency: "INR", paidAt: "2026-12-15" },
      { id: "PAY-2", invoiceId: "INV-2", customerId: "C-2", amountMinor: 5000, currency: "INR", paidAt: "2026-12-18" }
    ]
  });
  assert.equal(result.invoices[0].status, "partially_paid_overdue");
  assert.equal(result.invoices[0].outstandingMinor, 6000);
  assert.equal(result.invoices[1].status, "paid");
  assert.equal(result.totals.INR.overdueMinor, 6000);
  assert.deepEqual(result.invoices[0].evidence, ["invoice:INV-1", "payment:PAY-1"]);
});

test("receivables assessment never silently allocates missing or invalid payment references", () => {
  const result = assessReceivables({
    asOf: "2026-12-20",
    invoices: [{ id: "INV-1", customerId: "C-1", amountMinor: 100, currency: "USD", dueDate: "2026-12-01" }],
    payments: [
      { id: "PAY-1", customerId: "C-1", amountMinor: 100, currency: "USD", paidAt: "2026-12-02" },
      { id: "PAY-2", invoiceId: "MISSING", customerId: "C-1", amountMinor: 100, currency: "USD", paidAt: "2026-12-02" },
      { id: "PAY-3", invoiceId: "INV-1", customerId: "OTHER", amountMinor: 100, currency: "USD", paidAt: "2026-12-02" }
    ]
  });
  assert.equal(result.invoices[0].status, "overdue");
  assert.deepEqual(result.unmatchedPayments.map(item => item.reason), ["invoice_reference_missing", "invoice_not_found"]);
  assert.equal(result.exceptions[0].type, "payment_identity_or_currency_mismatch");
});

test("receivables assessment rejects duplicate IDs, invalid dates and fractional minor units", () => {
  const base = { asOf: "2026-12-20", invoices: [], payments: [] };
  assert.throws(() => assessReceivables({ ...base, invoices: [
    { id: "X", customerId: "C", amountMinor: 10, currency: "USD", dueDate: "2026-12-01" },
    { id: "X", customerId: "C", amountMinor: 10, currency: "USD", dueDate: "2026-12-01" }
  ] }), /Duplicate invoice id/);
  assert.throws(() => assessReceivables({ ...base, invoices: [
    { id: "X", customerId: "C", amountMinor: 1.5, currency: "USD", dueDate: "2026-12-01" }
  ] }), /amountMinor/);
  assert.throws(() => assessReceivables({ ...base, asOf: "not-a-date" }), /asOf/);
});

test("receivables assessment excludes future payments and rejects impossible calendar dates", () => {
  const result = assessReceivables({
    asOf: "2026-12-20",
    invoices: [{ id: "INV-1", customerId: "C-1", amountMinor: 1000, currency: "USD", dueDate: "2026-12-01" }],
    payments: [{ id: "PAY-FUTURE", invoiceId: "INV-1", customerId: "C-1", amountMinor: 1000, currency: "USD", paidAt: "2026-12-21" }]
  });
  assert.equal(result.invoices[0].status, "overdue");
  assert.equal(result.invoices[0].matchedPaymentMinor, 0);
  assert.equal(result.exceptions[0].type, "payment_after_assessment_date");
  assert.throws(() => assessReceivables({ asOf: "2026-02-30", invoices: [], payments: [] }), /asOf/);
});
