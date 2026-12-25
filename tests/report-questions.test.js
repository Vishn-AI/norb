import { test } from "node:test";
import assert from "node:assert/strict";
import { answerReportQuestion } from "../public/report-questions.js";

const report = {
  report_id: "INV-TEST-001",
  executive_summary: "Three invoices are open. One is overdue.",
  metrics: { overdue_invoice_count: 1, total_overdue_minor: 125000, expense_count: 2, total_expenses_minor: 55000 },
  financial: {
    currency: "INR",
    reconciliation: { unmatched_payment_count: 2, orphan_payment_count: 1 },
    top_debtors: [{ customer: "Example Ltd", overdue_minor: 125000 }]
  },
  findings: [
    { id: "FIN-AR-OVERDUE", category: "receivables", title: "One overdue invoice", supported_conclusions: ["The overdue amount is ₹1,250."], uncertainties: ["Disputes are not visible."], recommended_actions: ["Review the invoice."], evidence: [{ ref: "invoices.csv#row:2" }] },
    { id: "REC-UNAPPLIED-CASH", category: "reconciliation", title: "Two unmatched payments", evidence: [{ ref: "payments.csv#row:3" }] }
  ]
};

test("answers report summary with the recorded executive summary", () => {
  assert.match(answerReportQuestion("Give me an overview", report).answer, /Three invoices are open/);
});
test("answers overdue questions with report metrics and evidence", () => {
  const answer = answerReportQuestion("What is overdue?", report);
  assert.match(answer.answer, /₹1,250/);
  assert.deepEqual(answer.evidence_refs, ["invoices.csv#row:2"]);
});
test("answers unmatched-payment questions without suggesting ledger mutation", () => {
  const answer = answerReportQuestion("Which payments are unmatched?", report);
  assert.match(answer.answer, /2 unmatched payment/);
  assert.match(answer.answer, /before changing a ledger/);
});
test("answers expense questions from supplied totals", () => {
  assert.match(answerReportQuestion("How much did we spend?", report).answer, /₹550/);
});
test("returns a finding's conclusions, uncertainty and action", () => {
  const answer = answerReportQuestion("Explain FIN-AR-OVERDUE", report);
  assert.match(answer.answer, /Disputes are not visible/);
  assert.match(answer.answer, /Review the invoice/);
});
test("declines questions outside the report's supported query set", () => {
  const answer = answerReportQuestion("What will our revenue be next year?", report);
  assert.equal(answer.status, "unsupported");
  assert.match(answer.answer, /cannot answer that from this report/);
});
test("rejects empty or malformed input", () => {
  assert.throws(() => answerReportQuestion("", report), /Question/);
  assert.throws(() => answerReportQuestion("Summary", {}), /complete Sesha investigation report/);
});

test("handles production finding strings as well as array-shaped conclusions", () => {
  const reportWithString = {
    ...report,
    findings: [{ id: "RISK-001", title: "Risk finding", reasoning: "Evidence indicates a concentration risk.", uncertainty: "Customer ownership is not confirmed.", recommended_actions: ["Confirm ownership."], evidence: [{ ref: "risk.csv#row:1" }] }]
  };
  const answer = answerReportQuestion("Explain RISK-001", reportWithString);
  assert.match(answer.answer, /Evidence indicates a concentration risk/);
  assert.match(answer.answer, /Customer ownership is not confirmed/);
  assert.match(answer.answer, /Confirm ownership/);
});

test("handles a natural-language finding-title query with string conclusions", () => {
  const reportWithString = {
    ...report,
    findings: [{ id: "RISK-002", category: "risk", title: "Customer concentration exposure", reasoning: "Evidence indicates a concentration risk.", uncertainty: "Customer ownership is not confirmed.", recommended_actions: ["Confirm ownership."], evidence: [{ ref: "risk.csv#row:2" }] }]
  };
  const answer = answerReportQuestion("Describe the concentration risk", reportWithString);
  assert.match(answer.answer, /Evidence indicates a concentration risk/);
  assert.match(answer.answer, /Customer ownership is not confirmed/);
});
