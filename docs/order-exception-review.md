# Merchant order exception review

**Status:** Implemented, read-only review of merchant-supplied order exports.  
**Not yet implemented:** Live Shopify or other commerce-system integration, persistent case management, external remediation, or independent source verification.

## Purpose

The first merchant-oriented workflow identifies a small set of recurring fulfilment exceptions from an authorised order export. The review is deterministic and source-linked. It does not infer a resolution from missing data.

## Input contract

```json
{
  "asOf": "2026-12-26T10:00:00.000Z",
  "staleTrackingHours": 48,
  "orders": [
    {
      "order_id": "ORD-1001",
      "status": "paid",
      "fulfillment_status": "unfulfilled",
      "created_at": "2026-12-20T10:00:00.000Z",
      "promised_ship_at": "2026-12-22T10:00:00.000Z",
      "shipped_at": null,
      "last_tracking_event_at": null,
      "expected_delivery_at": null,
      "delivered_at": null,
      "source_reference": "merchant-export-row-1"
    }
  ]
}
```

At most 5,000 orders are accepted per review. `asOf` is required by the UI and defaults to the current timestamp at the API boundary. The tracking threshold defaults to 48 hours and is bounded between 1 and 720 hours.

## Exception rules

| Exception | Rule |
|---|---|
| `overdue_fulfillment` | Order is unfulfilled/partial and its promised ship date is at or before the review time. |
| `missing_ship_promise` | Order is unfulfilled/partial but has no promised ship date. Lateness is unknown. |
| `stalled_tracking` | Order is shipped, not delivered, and its last tracking event is at least the configured number of hours old. |
| `delivery_past_estimate` | Order is shipped, not delivered, and its expected delivery date has passed. |
| `duplicate_order_record` | More than one supplied row has the same order ID. Rows are not merged or discarded. |

Cancelled and refunded orders are excluded from fulfilment checks. Findings are ordered by priority and then order ID.

## Evidence and authority

Each exception retains the order ID, relevant field/value pairs, source type and observation timestamp. The review is a consistency check against the supplied snapshot. It is not independent verification of the merchant's system, the carrier's tracking network or source completeness.

No external action is available. The workflow does not send messages, issue refunds, cancel orders, alter fulfilment, or write to a commerce platform. Every finding's next step instructs an operator to confirm the case in the authoritative system.

## API

- `GET /api/order-exceptions/capabilities`
- `POST /api/order-exceptions/review`

The browser workbench is `/order-exceptions.html`. The endpoint is currently stateless: it returns a review but does not create a durable responsibility record. Durable cases, authenticated tenant isolation, a trusted commerce connector, scoped authorisation, approval records and independent post-action verification are separate release gates.

## Verification

The unit tests cover each exception rule, date and input validation, duplicate handling, cancelled/refunded exclusions, evidence fields and the zero-side-effect boundary. Route tests cover the public capability contract, evidence-linked response and invalid-input handling. A passing test suite establishes only the specified behaviour on tested inputs; it does not establish a working live integration or customer outcome.

## Persistence boundary

Each anonymous browser session receives its own Durable Object-backed workspace. The review record and generated exception cases are retained in that session, with a bounded history (200 reviews and 1,000 cases). This is persistence, not authenticated multi-tenant isolation: the current public evaluation does not establish user identity, organisation membership, role-based access, or production confidentiality. Use synthetic or appropriately anonymised data only.

A saved case means that a finding was recorded for follow-up. It does not mean the merchant's authoritative order system was checked, the exception was resolved, or any external action occurred. No Shopify or other live commerce connector is configured.
