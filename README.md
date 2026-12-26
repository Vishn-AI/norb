# Sesha

Sesha is Vishn's business-operations intelligence system. The current public deployment focuses on read-only operational investigations: public website and financial-record analysis, freight invoice dispute review, and a new merchant order-exception review over user-supplied order exports. It coordinates ten registered specialist roles, persists investigation state in Durable Object SQLite, verifies source references and financial totals, and produces reports and human-review drafts. It is a functioning but bounded system; it is not yet a general-purpose assistant or an autonomous operator connected to live business systems.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm test
npm run check
npm start
```

Open `http://127.0.0.1:4177`. Local state is stored in `.sesha-data/state.json` unless `SESHA_DATA_DIR` is set.

## Current deployed investigation workflow

1. Accept public website URLs and user-supplied financial CSV/JSON records.
2. Fetch public pages through a read-only GET boundary; retain fetch failures and unexamined pages.
3. Normalize supplied records and preserve row-level source references.
4. Coordinate ten registered specialist roles for context, research, finance, revenue, commitments, risk, planning, draft preparation, verification and reporting.
5. Recompute reported totals against source rows, validate evidence references and check that no external side effects occurred.
6. Produce findings, financial summaries, executive briefings and editable draft actions.
7. Keep external actions disabled. Drafts remain subject to human review.

The current deployment is configured for read-only analysis and draft outputs. After a report is produced, the workbench provides deterministic report-grounded questions for the summary, overdue receivables, unmatched payments, expenses and finding IDs/titles. These queries read only the current report and do not call a hosted language model. The capabilities endpoint is the source of truth for its declared workers, limits and permissions: `/api/investigations/capabilities`.

## Intelligence foundations

- `src/core/planner.js`: validates dependency graphs, rejects cycles, orders tasks, and selects work only when dependencies, permissions, risk and budget permit.
- `src/core/worker-runtime.js`: executes one registered specialist under permission and risk gates, persists operation state, requires evidence-backed verification, and records failures.
- Worker handlers must provide both `run` and `verify`. A successful return value alone is not completion.
- Each worker receives a deterministic idempotency key. Integrations must honor it to deduplicate retries after a process interruption.
- External tasks require task-specific approval. Planning never grants authority to execute.

The process-level scheduler now invokes the shared Vishn intelligence cycle against persisted Sesha state. Vishn selects eligible internal proposal work, calls the registered specialist and verifies the resulting postcondition. The scheduler wakes on new responsibilities and periodically while the Node process is running. External actions remain outside this autonomous cycle and require explicit approval.

## Receivables operations API

Sesha now includes a deterministic receivables assessment endpoint:

- `POST /api/operations/receivables/assess` accepts `asOf`, `invoices` and `payments`.
- `GET /api/operations/receivables/latest` returns the latest persisted assessment.
- Amounts are integer minor units (for example, paise or cents), with an explicit three-letter currency.
- Payments are allocated only when an explicit invoice ID, customer ID and currency agree. Missing references and mismatches become exceptions, never guessed matches.
- Results include invoice-level outstanding balances, overdue totals, unmatched payments, exceptions and source-record evidence references.

This is a bounded reconciliation control, not a bank integration: it does not establish bank settlement or source completeness. Source data must be supplied by an authorised operator or future connector.


## Freight invoice dispute evaluation

The first narrow vertical slice is available at `/freight-dispute.html` in the workbench:

- `GET /api/freight-disputes/capabilities` reports the implemented workflow and its current limits.
- `POST /api/freight-disputes/evaluate` reconciles a freight invoice, remittance, posted payments/reversals, credit notes and deduction evidence.
- The evaluator uses integer minor units, preserves evidence references, flags contradictions and refuses closure unless the ledger reconciles and a trusted server-side verifier attests to the source evidence.
- The public deployment has no trusted source verifier, customer identity, tenant isolation or accounting connector configured. It therefore treats user-supplied evidence as unverified and never closes a case. This is a deliberate safety boundary.
- The page includes a synthetic case fixture at `/templates/freight-dispute-case.json`; use synthetic or appropriately authorised non-confidential records only.

This is an evaluation workflow, not a collections service. It does not submit claims, contact shippers, alter accounting records or guarantee recovered cash. See [the freight dispute pilot scope](docs/first-pilot-offer.md).

## Merchant order exceptions

The `/order-exceptions.html` workbench reviews merchant-supplied order JSON for overdue fulfilment, missing ship commitments, stalled tracking, delivery estimates that have passed and duplicate order records. Findings retain field-level evidence. This is a stateless, read-only review; it does not connect to a commerce platform, create durable cases, contact customers or carriers, or change orders. See [the order exception review contract](docs/order-exception-review.md).

## User dialogue

`POST /api/intelligence/respond` accepts `{ "message": "..." }` and returns a response from Vishn's native dialogue kernel. The assistant identity shown in the Sesha interface is Vishn AI. Supported questions are answered from persisted responsibility records and the latest receivables assessment, including blocked work, recent activity, invoice details, overdue balances and unmatched payments. Replies include evidence references, suggested next steps and explicit limitations. Unsupported general-knowledge questions receive an honest capability-boundary response; no external model is silently substituted.

## Independent intelligence

Sesha does not call chatbots, hosted language models or external inference APIs at runtime. Requirement extraction uses deterministic, source-grounded rules owned by Vishn. It preserves exact source quotations, labels the limits of rule-based extraction and exposes missing information rather than inventing it.

`src/core/intelligence.js` delegates workspace review to the shared model-free Vishn intelligence core. It converts persisted responsibilities and their latest events into evidence-backed signals. The intelligence review can prioritise work; it cannot grant permissions or execute external actions.

## Email delivery

Configure `SESHA_EMAIL_API_KEY` and `SESHA_EMAIL_FROM` to enable Resend. A user must approve the exact proposal version and recipient. The content hash is checked before sending and an idempotency key is used. Provider acceptance is not proof of inbox delivery.

## Current limits

- No production tenant isolation, role-based access control or independent security review is established.
- No live bank, accounting, CRM or ERP connector is configured.
- Investigations use public website GET requests and records explicitly supplied by the operator; they do not establish source-system completeness or bank settlement.
- External writes are disabled. Execution outputs are drafts only and require human review.
- Email delivery is not configured or verified.
- Financial computations are deterministic and model-free. The runtime does not provide unrestricted general-language reasoning or general-purpose workflow discovery.
- Registered specialist workflows do not establish general intelligence or self-directed capability growth.
- No independently validated commercial performance benchmark is published.

Use synthetic or appropriately anonymised records in the public evaluation deployment. Do not submit confidential production, bank or personal data until identity, access controls, tenant isolation, encryption, backups and security review are established.

## Engineering standard

Sesha distinguishes proposed, prepared, approved, executed, provider-accepted and independently verified states. It preserves evidence and uncertainty. It must never convert a generated claim into a verified business outcome.


## First customer pilot

The original freight short-pay pilot scope is documented in [docs/first-pilot-offer.md](docs/first-pilot-offer.md). The concise first-customer offer, qualification questions, deliverables, acceptance measures and prospect message are in [docs/first-customer-pilot.md](docs/first-customer-pilot.md). The first engagement should evaluate one read-only workflow on synthetic or appropriately anonymised records. Do not accept confidential production data until the identity, tenant-isolation, security and data-handling gates in [docs/production-readiness.md](docs/production-readiness.md) are met.

## Stage 1–2 receivables workbench

The receivables demonstration and constrained prioritisation workflow are documented in [EXP-001](docs/exp-001.md) and [production readiness](docs/production-readiness.md). The browser workbench supports synthetic or authorised invoice/payment records and an operator-supplied constrained work plan. It is not a production multi-tenant service. Review the production gates before using confidential data.

## Shared intelligence

Sesha delegates evidence-backed operational reviews to the shared, model-free [Vishn intelligence core](https://github.com/Vishn-AI/VishnAI). The operating cycle uses Bayesian reliability estimates from verified outcomes, expected-utility ranking, constrained portfolio optimisation, explicit hypothesis updates and information-theoretic uncertainty reporting. Sesha supplies the business records and remains responsible for domain workflows.

The mathematical methods are bounded decision procedures, not a trained general-purpose neural model. Sesha does not call chatbots or external language models at runtime. Its deterministic requirement extractor preserves source quotations and flags missing information; ambiguous intent remains subject to operator review.


## Cloudflare production runtime

The production Pages project serves `public/`. Requests under `/api/*` are routed through `functions/api/[[path]].js` to the `sesha-api` Worker using the `SESHA_API` service binding. The Worker uses a SQLite-backed Durable Object per anonymous browser session; a secure, HTTP-only session cookie separates workspaces. Its Durable Object alarm invokes the bundled Vishn model-free intelligence cycle every minute and advances only registered internal client-proposal work. The public API does not expose a shared global task store.

The Worker entrypoint is `worker.js`; its portable business logic and the exact Vishn decision-engine modules used by the Worker are kept under `core/` and `engine/`. The Worker is deployed as `sesha-api` with a `STATE` Durable Object binding. Email delivery is disabled until `SESHA_EMAIL_API_KEY` and `SESHA_EMAIL_FROM` are configured as Worker secrets. External communication remains approval-gated.

This is still bounded operational autonomy, not arbitrary business-workflow execution. The current registered specialist chain handles client-proposal intake, requirement extraction, proposal drafting and independent verification. Receivables reconciliation is deterministic and operator-initiated; it does not modify accounting ledgers or contact customers.

## Operations intelligence investigations (stateless)

Sesha also exposes a stateless evidence-backed investigation API and **Investigate** workbench in the sidebar (implemented in `src/core/ops-intel/`, served by `functions/api/[[path]].js` without requiring the Durable Object binding for those routes):

- `GET /api/investigations/capabilities` — cycle, 10 worker contracts and permission limits.
- `POST /api/investigations/run` — full investigation over a public website URL and/or CSV/JSON invoice, payment and expense records.
- `POST /api/finance/analyze`, `/api/investigations/export`, `/api/investigations/approvals/decision`.

All execution is draft-only (`external_side_effects: 0`); briefings report `insufficient_history` when no prior snapshot is supplied. Run `node scripts/dev-pages-server.mjs 4178` to exercise the exact Pages Function + service-binding proxy locally. Full details: `docs/ops-intel-investigations.md`.


Order exception reviews are retained in a session-scoped Durable Object case register. The public evaluation does not provide authenticated tenant isolation or a live commerce connector.
