import test from "node:test";
import assert from "node:assert/strict";
import { handleOpsIntelRequest } from "../src/core/ops-intel/routes.js";

const post = (path, body) => new Request("https://sesha.pages.dev" + path, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
});

test("order exception capabilities disclose the read-only boundary", async () => {
  const response = await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/order-exceptions/capabilities"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.workflow, "merchant_order_exception_review");
  assert.equal(data.external_actions, false);
  assert.equal(data.source_verification, "not_configured");
});

test("order exception review endpoint returns evidence-linked findings", async () => {
  const response = await handleOpsIntelRequest(post("/api/order-exceptions/review", {
    asOf: "2026-12-26T10:00:00.000Z",
    orders: [{ order_id: "ORD-1", status: "paid", fulfillment_status: "unfulfilled", promised_ship_at: "2026-12-20T10:00:00.000Z" }]
  }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.result.exceptions[0].type, "overdue_fulfillment");
  assert.equal(data.result.exceptions[0].evidence[0].source_type, "merchant_supplied_order_export");
  assert.equal(data.result.execution.external_side_effects, 0);
});

test("order exception endpoint rejects malformed records with a typed error", async () => {
  const response = await handleOpsIntelRequest(post("/api/order-exceptions/review", { orders: [{ order_id: "x", promised_ship_at: "not-a-date" }] }));
  assert.equal(response.status, 400);
  const data = await response.json();
  assert.equal(data.error.code, "INVALID_INPUT");
});


test("order exception review persists cases through the supplied store adapter", async () => {
  const saved = { reviews: [], cases: [] };
  const store = {
    async createOrderExceptionReview(review, cases) {
      saved.reviews.unshift(review);
      saved.cases.unshift(...cases);
      return { review, savedCases: cases.length };
    },
    async listOrderExceptionCases() { return saved.cases; },
    async listOrderExceptionReviews() { return saved.reviews; }
  };
  const response = await handleOpsIntelRequest(post("/api/order-exceptions/review", {
    asOf: "2026-12-26T10:00:00.000Z",
    orders: [{ order_id: "ORD-PERSIST", status: "paid", fulfillment_status: "unfulfilled", promised_ship_at: "2026-12-20T10:00:00.000Z" }]
  }), { store });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.saved_cases, 1);
  assert.equal(saved.cases[0].status, "open");
  assert.equal(saved.cases[0].review_id, data.result.review_id);
});

test("saved case routes require a persistence adapter", async () => {
  const response = await handleOpsIntelRequest(new Request("https://sesha.pages.dev/api/order-exceptions/cases"));
  assert.equal(response.status, 503);
});
