# Sesha Uno

Sesha is Vishn's operational responsibility system. Its unit of work is a persistent responsibility, not a chat turn. The current product includes a client-proposal workflow, a receivables review workbench, and a bounded native dialogue endpoint backed by Vishn. The Cloudflare Worker exposes `/api/intelligence/respond` for workspace and receivables questions.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm test
npm run check
npm start
```

Open `http://127.0.0.1:4177`. Local state is stored in `.sesha-data/state.json` unless `SESHA_DATA_DIR` is set.

## Current product workflow

1. Create a responsibility from a supplied client request.
2. Extract requirements and retain source quotations.
3. Identify missing business, commercial and schedule information.
4. Prepare a proposal using supplied business capabilities and approved pricing.
5. Verify the proposal against explicit checks.
6. Revise missing information and version the asset.
7. Export the proposal and requirements register.
8. Approve a specific proposal version and recipient before sending.
9. Record email-provider acceptance without claiming inbox delivery.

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

## User dialogue

`POST /api/intelligence/respond` accepts `{ "message": "..." }` and returns a response from Vishn's native dialogue kernel. The assistant identity shown in the Sesha interface is Vishn AI. Supported questions are answered from persisted responsibility records and the latest receivables assessment, including blocked work, recent activity, invoice details, overdue balances and unmatched payments. Replies include evidence references, suggested next steps and explicit limitations. Unsupported general-knowledge questions receive an honest capability-boundary response; no external model is silently substituted.

## Independent intelligence

Sesha does not call chatbots, hosted language models or external inference APIs at runtime. Requirement extraction uses deterministic, source-grounded rules owned by Vishn. It preserves exact source quotations, labels the limits of rule-based extraction and exposes missing information rather than inventing it.

`src/core/intelligence.js` delegates workspace review to the shared model-free Vishn intelligence core. It converts persisted responsibilities and their latest events into evidence-backed signals. The intelligence review can prioritise work; it cannot grant permissions or execute external actions.

## Email delivery

Configure `SESHA_EMAIL_API_KEY` and `SESHA_EMAIL_FROM` to enable Resend. A user must approve the exact proposal version and recipient. The content hash is checked before sending and an idempotency key is used. Provider acceptance is not proof of inbox delivery.

## Current limits — not production-ready

- Local JSON persistence is not a distributed transactional database.
- No production identity, tenant isolation, role-based access control or security review.
- No general-purpose workflow discovery or execution beyond the registered client-proposal and receivables review workflows.
- Native dialogue is bounded to supported operational intents; it is not yet general-purpose language understanding or a trained general intelligence.
- No external event ingestion, accounting/CRM/ERP connectors or autonomous follow-up.
- The scheduler runs only while the Node process is alive; no always-on production backend deployment or process supervisor is configured.
- No live CRM, accounting, ERP, project-management or communication integrations.
- Live email delivery is not configured or verified in this environment.
- No independently validated commercial performance benchmark.
- No claim of general intelligence or superiority over existing systems is established.

Do not use confidential production client data until access controls, tenant isolation, encryption, backups and security review are complete. Production customer pilots and external communications require appropriate adult oversight.

## Engineering standard

Sesha distinguishes proposed, prepared, approved, executed, provider-accepted and independently verified states. It preserves evidence and uncertainty. It must never convert a generated claim into a verified business outcome.


## First customer pilot

The prospect-facing scope, evaluation sequence, deliverables, success measures and data boundaries are documented in [docs/first-pilot-offer.md](docs/first-pilot-offer.md). The first engagement should evaluate one read-only workflow on synthetic or appropriately anonymised records. Do not accept confidential production data until the identity, tenant-isolation, security and data-handling gates in [docs/production-readiness.md](docs/production-readiness.md) are met.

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
