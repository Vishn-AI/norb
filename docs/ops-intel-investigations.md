# Sesha Operations Intelligence — Investigations & Financial Operations

## Scope

Implemented under the Vishn Master Specification (Sesha §12) and the Final Execution Directive (Priority 1: Sesha demonstrable and commercially credible).

- **Operational cycle:** `OBSERVE → UNDERSTAND → INVESTIGATE → REASON → PLAN → COORDINATE → EXECUTE → VERIFY → LEARN`.
- **10 functional workers** (`src/core/ops-intel/workers.js`): Organizational Context, Research, Finance, Revenue, Commitments, Risk, Planning, Execution, Verification, Reporting.
  - Each worker has an explicit input/output contract, permission list, forbidden permission list, error-handling policy and verification rule, exported in `WORKER_CONTRACTS` and at `GET /api/investigations/capabilities`.
  - Workers are deterministic computational responsibilities — not ten independent language models. External LLM calls for financial rule findings are **0**.
- **Financial operations coverage:** receivables aging, DSO proxy, overdue monitoring, two-pass deterministic invoice reconciliation (by `invoice_id`, then unique exact amount + customer), orphan/unapplied cash, overpayments, duplicate-invoice candidate pairs, revenue assurance, expense category mix, vendor spikes and same-amount clusters, scheduled 4-week due-date inflow visibility, and period-over-period comparison when a prior snapshot is supplied.

## Evidence contract

Every finding carries: `sources`, `evidence` (with row-level `source_ref` pointers such as `invoices.csv#row:4`), `reasoning` / `supported_conclusions`, `uncertainty` / `uncertainties`, `business_significance`, `recommended_actions`, `verification_status`, and `what_we_examined`.

The **Verification** worker independently re-sums open and overdue receivables from normalized rows, verifies that cited `#row:` evidence references exist in the ingested source register, asserts `external_side_effects === 0` and all drafts `awaiting_human_approval`, and checks finding schema completeness. Any failed check sets report `verification_status` to `failed`.

Briefings without a prior-period snapshot set `status: "insufficient_history"` for trend fields and never invent variance percentages.

## Web evidence and SSRF controls

`src/core/ops-intel/web-fetch.js` uses only Web Standard APIs (`fetch`, `Request`, `Response`, `URL`, `TextEncoder`):
- Only `http:`/`https:` on ports 80/443, no embedded credentials.
- Blocks localhost, `.local`, `.internal`, `.example` and other non-public suffixes, IPv4 private/loopback/link-local/CGNAT/reserved ranges, non-dotted/hex/octal IPv4 encodings, and IPv6 loopback/ULA/link-local/IPv4-mapped addresses.
- `redirect: "manual"` with up to 3 hops, re-validating each `Location` URL before fetching it.
- 8-second timeout, 1 MiB streaming byte cap, HTML/text/JSON content-type allowlist.
- On failure or block, returns structured `fetch_failed` / `blocked_by_ssrf_guard` with exact `error.code` and `error.message`. When a website fetch fails and no records are supplied, the API returns HTTP 422 `WEBSITE_UNREACHABLE` — never a simulated analysis.

## Permissions and approval boundary

- Default mode: read-only on supplied records and public pages; **draft-only** execution (`mode: "draft_only"`, `external_side_effects: 0`).
- External connectors (email, bank, accounting, task systems) are **not configured** in this deployment. `POST /api/investigations/approvals/decision` records a local decision receipt with `delivery_status: "not_sent_no_connector_configured"` and never claims transmission.

## Endpoints

Served statelessly by the Pages Function (`functions/api/[[path]].js`) before proxying non-owned routes to `env.SESHA_API` (the existing Durable Object Worker). Also mounted in `src/server.js` and `worker.js`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/investigations/capabilities` | Engine version, cycle, 10 worker contracts, limits, permission/connector status |
| POST | `/api/investigations/run` | Full 9-stage investigation from `{ website_url?, csv?, csvFiles?, invoices?, payments?, expenses?, question?, asOf?, currency?, prior_period?, demo? }` |
| POST | `/api/finance/analyze` | Finance metrics and findings only on normalized records |
| POST | `/api/investigations/export` | Download `json`, `markdown`, `findings_csv`, or `tasks_csv` for a returned report |
| POST | `/api/investigations/approvals/decision` | Records a review receipt (`approve_for_external_review`, `reject`, `request_changes`); nothing sent externally |

Setting `demo: true` runs a **clearly labelled synthetic test dataset** (`DEMO-*` IDs) and marks `data_provenance.classification` as `synthetic_demonstration_records`. It is never presented as real customer activity.

## Local verification

```bash
npm install
npm run check
npm test
node scripts/dev-pages-server.mjs 4178   # local Pages + Worker-binding emulator
```

Browser-verified at 1440×900, 390×844 and 375×812 (Chromium): 0 console errors, 0 failed local assets, no horizontal overflow at 375px, >=44px touch targets on investigation controls, severity filters, CSV upload/paste runs, JSON download, draft copy and decision receipts, and existing chat flow regression check.

## First-pilot offer

Sesha's public UI and website link to the pilot intake at `https://vishn.pages.dev/contact.html?intent=pilot` and `https://github.com/Vishn-AI/VishnAI/issues/new?...` (via the contact brief builder). The pilot offer: read-only investigation on a prospect's own non-confidential invoice, payment and expense CSV exports with a walkthrough of findings and human-approved follow-up drafts. No payment barrier before value is demonstrated.
