import test from "node:test";
import assert from "node:assert/strict";
import { reviewReceivablesWithVishn } from "../src/core/intelligence.js";

test("Vishn ranks overdue invoices and unmatched payments from assessment evidence", async () => {
  const assessment = {
    id: "assessment-1",
    type: "receivables_assessment",
    generatedAt: "2026-12-21T10:00:00.000Z",
    invoices: [
      { invoiceId: "INV-1", customerId: "C-1", currency: "USD", outstandingMinor: 50000, dueDate: "2026-12-01", status: "overdue" },
      { invoiceId: "INV-2", customerId: "C-2", currency: "USD", outstandingMinor: 10000, dueDate: "2026-12-30", status: "open" }
    ],
    unmatchedPayments: [
      { paymentId: "PAY-9", reason: "invoice_reference_missing", evidence: ["payment:PAY-9"] }
    ],
    exceptions: [
      { type: "payment_identity_or_currency_mismatch", invoiceId: "INV-1", paymentId: "PAY-10", evidence: ["invoice:INV-1"] }
    ]
  };

  const result = await reviewReceivablesWithVishn(assessment);
  assert.equal(result.engine, "vishn-independent-intelligence");
  assert.equal(result.mode, "model_free");
  assert.equal(result.status, "review_queue_ready");
  assert.equal(result.guardrails.external_models_used, false);
  assert.equal(result.guardrails.customer_contact_performed, false);
  assert.equal(result.guardrails.ledger_mutations_performed, false);
  assert.ok(result.priorities.length >= 2);
  assert.ok(result.priorities.every(item => item.evidence_refs.length > 0));
  assert.ok(result.priorities.some(item => item.id === "signal:overdue:INV-1"));
  assert.ok(result.priorities.some(item => item.id === "signal:unmatched:PAY-9"));
});

test("Vishn returns an empty review queue when the assessment has no exceptions", async () => {
  const result = await reviewReceivablesWithVishn({
    id: "assessment-2",
    type: "receivables_assessment",
    generatedAt: "2026-12-21T10:00:00.000Z",
    invoices: [{ invoiceId: "INV-3", customerId: "C-3", currency: "EUR", outstandingMinor: 0, dueDate: "2026-12-30", status: "paid" }],
    unmatchedPayments: [],
    exceptions: []
  });
  assert.equal(result.status, "no_exception_detected");
  assert.deepEqual(result.priorities, []);
});

test("Vishn rejects malformed assessment input", async () => {
  await assert.rejects(() => reviewReceivablesWithVishn({ invoices: [] }), /valid receivables assessment/);
});
