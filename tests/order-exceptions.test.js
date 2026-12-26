import test from "node:test";
import assert from "node:assert/strict";
import { reviewOrderExceptions } from "../src/core/ops-intel/order-exceptions.js";

const base = {
  order_id: "ORD-1001",
  status: "paid",
  fulfillment_status: "unfulfilled",
  created_at: "2026-12-20T10:00:00.000Z",
  promised_ship_at: "2026-12-22T10:00:00.000Z",
  source_reference: "export-row-1"
};

test("detects overdue fulfillment with field-level source evidence", () => {
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", orders: [base] });
  assert.equal(result.summary.exceptions_found, 1);
  assert.equal(result.exceptions[0].type, "overdue_fulfillment");
  assert.deepEqual(result.exceptions[0].evidence.map((item) => item.field), ["fulfillment_status", "promised_ship_at", "created_at"]);
  assert.equal(result.verification.external_source_verified, false);
});

test("does not flag fulfillment before its promised ship date", () => {
  const result = reviewOrderExceptions({ asOf: "2026-12-21T10:00:00.000Z", orders: [base] });
  assert.equal(result.summary.exceptions_found, 0);
});

test("flags missing ship commitments without inventing a deadline", () => {
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", orders: [{ ...base, promised_ship_at: undefined }] });
  assert.equal(result.exceptions[0].type, "missing_ship_promise");
  assert.match(result.exceptions[0].explanation, /cannot be assessed/);
});

test("detects stale tracking only after the configured threshold", () => {
  const order = { ...base, fulfillment_status: "shipped", shipped_at: "2026-12-23T10:00:00.000Z", last_tracking_event_at: "2026-12-24T10:00:00.000Z" };
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", staleTrackingHours: 48, orders: [order] });
  assert.equal(result.exceptions[0].type, "stalled_tracking");
  const fresh = reviewOrderExceptions({ asOf: "2026-12-25T10:00:00.000Z", staleTrackingHours: 48, orders: [order] });
  assert.equal(fresh.summary.exceptions_found, 0);
});

test("detects delivery estimates that passed while order remains shipped", () => {
  const order = { ...base, fulfillment_status: "shipped", expected_delivery_at: "2026-12-25T10:00:00.000Z" };
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", orders: [order] });
  assert.ok(result.exceptions.some((item) => item.type === "delivery_past_estimate"));
});

test("excludes cancelled and refunded orders", () => {
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", orders: [
    { ...base, status: "cancelled" }, { ...base, order_id: "ORD-2", status: "refunded" }
  ] });
  assert.equal(result.summary.exceptions_found, 0);
});

test("surfaces duplicate order IDs without merging or discarding rows", () => {
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", orders: [base, { ...base, promised_ship_at: "2026-12-24T10:00:00.000Z" }] });
  assert.ok(result.exceptions.some((item) => item.type === "duplicate_order_record"));
  assert.equal(result.source.records_received, 2);
});

test("rejects malformed dates, missing IDs and unbounded input", () => {
  assert.throws(() => reviewOrderExceptions({ orders: [{ ...base, promised_ship_at: "tomorrow" }] }), /valid ISO date/);
  assert.throws(() => reviewOrderExceptions({ orders: [{ ...base, order_id: "" }] }), /order_id is required/);
  assert.throws(() => reviewOrderExceptions({ orders: Array(5001).fill(base) }), /At most 5000/);
});

test("never reports an external action or source verification", () => {
  const result = reviewOrderExceptions({ asOf: "2026-12-26T10:00:00.000Z", orders: [base] });
  assert.equal(result.execution.external_side_effects, 0);
  assert.equal(result.execution.actions_available, false);
  assert.equal(result.verification.status, "input_consistency_checked");
});
