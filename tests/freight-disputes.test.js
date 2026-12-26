import test from "node:test";
import assert from "node:assert/strict";
import { evaluateFreightDispute } from "../src/core/ops-intel/freight-disputes.js";
import { handleOpsIntelRequest } from "../src/core/ops-intel/routes.js";

const evidence = [{
  id: "ev-pod-1", source_type: "proof_of_delivery", source_ref: "pod:shipment-44",
  observed_at: "2026-12-01T10:00:00Z", polarity: "supporting"
}];
const input = {
  invoice: { id: "inv-1", number: "FRT-1001", currency: "USD", total_minor: 100000 },
  remittance: { id: "rem-1", invoice_id: "inv-1", currency: "USD", paid_minor: 80000 },
  ledger_entries: [
    { id: "pay-1", invoice_id: "inv-1", kind: "payment", currency: "USD", status: "posted", amount_minor: 80000, source_ref: "bank:line-1" },
    { id: "credit-1", invoice_id: "inv-1", kind: "credit", currency: "USD", status: "posted", amount_minor: 20000, source_ref: "ledger:CN-1" }
  ],
  deductions: [{
    id: "ded-1", code: "accessorial", amount_minor: 20000, status: "accepted",
    credit_entry_id: "credit-1", decision_ref: "review:1", decision_reason: "Human reviewer accepted against source documents.",
    evidence
  }]
};
const post = (path, body) => new Request("https://sesha.pages.dev" + path, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
});

test("trusted server verifier can attest evidence; closure still requires exact ledger reconciliation", async () => {
  const result = await evaluateFreightDispute(input, {
    verifyEvidence: async item => ({
      verified: true, verifier_id: "read-only-document-adapter",
      receipt_id: "receipt:" + item.id, verified_at: "2026-12-01T10:02:00Z"
    })
  });
  assert.equal(result.status, "closed");
  assert.equal(result.can_close, true);
  assert.equal(result.balance_due_minor, 0);
  assert.equal(result.evidence_policy, "trusted_server_verifier");
  assert.deepEqual(result.anomalies, []);
});

test("public API ignores caller-claimed verification and refuses case closure", async () => {
  const forged = structuredClone(input);
  forged.deductions[0].evidence[0] = {
    ...forged.deductions[0].evidence[0],
    verification_status: "verified",
    verification: { verifier_id: "pretend", receipt_id: "fake", verified_at: "2026-12-01T10:02:00Z" }
  };
  const response = await handleOpsIntelRequest(post("/api/freight-disputes/evaluate", forged));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.result.can_close, false);
  assert.equal(body.result.status, "awaiting_source_verification");
  assert.equal(body.result.deductions[0].evidence[0].verification_status, "unverified");
  assert.equal(body.result.evidence_policy, "unverified_user_supplied_references");
});

test("flags payment reversals and remittance mismatch", async () => {
  const changed = structuredClone(input);
  changed.ledger_entries.push({
    id: "reversal-1", invoice_id: "inv-1", kind: "payment_reversal",
    currency: "USD", status: "posted", amount_minor: 5000,
    source_ref: "bank:reversal-1", reversal_of: "pay-1"
  });
  const result = await evaluateFreightDispute(changed);
  assert.equal(result.ledger.net_payments_minor, 75000);
  assert.ok(result.anomalies.some(x => x.code === "REMITTANCE_LEDGER_MISMATCH"));
  assert.equal(result.can_close, false);
});

test("contradictory source records block closure even when a verifier attests both", async () => {
  const changed = structuredClone(input);
  changed.deductions[0].evidence.push({
    id: "ev-inspection-2", source_type: "inspection_report", source_ref: "inspection:2",
    observed_at: "2026-12-02T10:00:00Z", polarity: "contradicting"
  });
  const result = await evaluateFreightDispute(changed, {
    verifyEvidence: async item => ({
      verified: true, verifier_id: "document-adapter",
      receipt_id: "receipt:" + item.id, verified_at: "2026-12-03T10:00:00Z"
    })
  });
  assert.equal(result.can_close, false);
  assert.ok(result.anomalies.some(x => x.code === "CONFLICTING_EVIDENCE"));
});

test("rejects invalid currencies, unsafe amounts, duplicate IDs and orphan reversals", async () => {
  await assert.rejects(() => evaluateFreightDispute({ ...input, invoice: { ...input.invoice, currency: "US" } }), /three-letter currency/);
  await assert.rejects(() => evaluateFreightDispute({ ...input, invoice: { ...input.invoice, total_minor: 10.5 } }), /positive integer/);
  const duplicate = structuredClone(input);
  duplicate.ledger_entries.push({ ...duplicate.ledger_entries[0] });
  await assert.rejects(() => evaluateFreightDispute(duplicate), /unique/);
  const orphan = structuredClone(input);
  orphan.ledger_entries.push({ id: "rev", invoice_id: "inv-1", kind: "payment_reversal", currency: "USD", status: "posted", amount_minor: 1, source_ref: "bank:r", reversal_of: "missing" });
  await assert.rejects(() => evaluateFreightDispute(orphan), /posted original/);
});

test("capabilities endpoint states source verification and external actions are disabled", async () => {
  const response = await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/freight-disputes/capabilities"));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.evidence_verification, "not_configured");
  assert.equal(body.external_actions, false);
  assert.equal(body.ledger_writes, false);
});
