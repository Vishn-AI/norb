# Norbert Uno

Norbert is Vishn's operational responsibility system. Its unit of work is a persistent responsibility, not a chat turn. This repository currently contains a working local workflow for preparing and approving a client proposal, plus the first dependency-aware planning primitives.

## Run locally

Requires Node.js 20 or newer.

```bash
npm test
npm run check
npm start
```

Open `http://127.0.0.1:4177`. Local state is stored in `.norbert-data/state.json` unless `NORBERT_DATA_DIR` is set.

## Current operational workflow

1. Create a client proposal responsibility from a real supplied request.
2. Extract requirements and preserve source quotations.
3. Identify missing business, commercial and schedule information.
4. Construct a proposal draft from supplied business capabilities and approved pricing.
5. Verify the draft against explicit checks.
6. Revise missing business information and create a new asset version.
7. Export the proposal as HTML and the requirements register as CSV.
8. Inspect persistent responsibility state, evidence and event history.
9. Approve a specific proposal version and recipient before sending.
10. Record the email provider's acceptance without misrepresenting it as inbox delivery.

## Intelligence foundations

`src/core/planner.js` adds a deterministic planning layer:

- Validates task identity, dependencies, risk and cost fields.
- Topologically orders dependency graphs and rejects cycles.
- Selects work only when dependencies, permissions, risk limits and budget permit it.
- Produces an inspectable plan assessment with explicit blockers.

The planner is intentionally separate from execution. A plan is not permission to act. A worker must still enforce the responsibility's authorization boundary at the point of execution.

## Model inference

Norbert supports an OpenAI-compatible chat-completions endpoint. Configure all three environment variables to enable model-assisted extraction:

- `NORBERT_MODEL_BASE_URL`
- `NORBERT_MODEL_API_KEY`
- `NORBERT_MODEL_NAME`

Without all three, Norbert uses a clearly labelled deterministic fallback. Model-produced requirements are rejected unless each requirement includes an exact quotation from the supplied request. Human review remains required.

## Email delivery

Configure `NORBERT_EMAIL_API_KEY` and `NORBERT_EMAIL_FROM` to enable Resend. The user must approve the exact proposal version and recipient. The content hash is checked again before sending, and a deterministic idempotency key is used. Provider acceptance is not proof of inbox delivery or recipient receipt.

## Current limits — do not overstate capability

This remains an early local product, not a production-ready autonomous operations platform:

- Local JSON persistence is not a distributed transactional database.
- No production identity, tenant isolation, role-based access control or security review.
- No scheduled execution, event-driven continuation or autonomous follow-up.
- No real CRM, accounting, project-management or communication integrations.
- Live email delivery is not configured or verified in this environment.
- No validated commercial performance benchmark.
- The dependency planner is a tested planning primitive; it is not yet wired into a general-purpose multi-worker runtime.

Do not use confidential production client data until access controls, tenant isolation, encryption, backups and security review are complete. External business communications and customer pilots require appropriate adult oversight.

## Engineering standard

Norbert must distinguish proposed, prepared, approved, executed, provider-accepted and independently verified states. It must preserve evidence and uncertainty. It must never convert a generated claim into a verified business outcome.
