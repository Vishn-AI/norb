# Norbert Uno

Norbert is Vishn's operational responsibility product. This repository currently implements an early local workflow for one operation: preparing a client proposal from a supplied request.

## Run locally

Requires Node.js 20 or newer.

```bash
npm test
npm start
```

Open `http://127.0.0.1:4177`. Data is stored in `.norbert-data/state.json` unless `NORBERT_DATA_DIR` is set.

## Current workflow

1. Create a client proposal responsibility from an actual client request.
2. Extract requirements and retain source quotations.
3. Flag missing business, commercial and schedule information.
4. Generate a proposal draft using only supplied business capability and approved pricing.
5. Revise missing business information and generate a new asset version.
6. Export the proposal as Markdown or printable HTML (the browser can save it as PDF).
7. Export the requirements register as CSV.
8. Inspect the persisted responsibility, event history and operational summary.
9. Approve a specific proposal version and recipient, then send through Resend when configured.
10. Record the provider message identifier and acceptance result without claiming inbox delivery.

## Model inference

Norbert supports an OpenAI-compatible chat-completions endpoint. Configure all three environment variables to enable model-assisted extraction:

- `NORBERT_MODEL_BASE_URL` — provider API base URL, for example a compatible endpoint ending in `/v1`.
- `NORBERT_MODEL_API_KEY` — API key.
- `NORBERT_MODEL_NAME` — model identifier.

Without all three, Norbert uses a clearly labelled deterministic fallback. It must not be represented as model inference. Model-produced requirements are rejected unless each requirement includes an exact quotation from the supplied request. Human review remains required.

## Email delivery configuration

Norbert can send an explicitly approved proposal through Resend when both environment variables are configured:

- `NORBERT_EMAIL_API_KEY` — Resend API key.
- `NORBERT_EMAIL_FROM` — verified sender identity.

The user must approve the exact proposal version and recipient before the send endpoint can run. The content hash is checked again before sending. The request uses a deterministic idempotency key. Norbert records the provider message ID and provider acceptance only; this is not proof of recipient inbox delivery. No email credentials are committed to the repository.

## Important limits

This is not production-ready and does not yet complete the full Client Proposal Delivery responsibility.

- Live email delivery has not been configured or tested in this environment; no recipient inbox-delivery confirmation is implemented.
- The provider adapter records acceptance and message ID only; that is not proof of recipient receipt.
- No production identity, tenant isolation, role-based permissions or security review.
- Local JSON persistence is not a multi-process or distributed durable database.
- No scheduled execution, event-driven continuation or autonomous follow-up.
- No real CRM, accounting, project-management or communication integrations.
- No validated commercial performance benchmark.

Do not enter confidential production client data. Use synthetic or anonymised requests until access controls, tenant isolation, encryption, backups and security review are implemented. Real customer pilots, contracts and external business communications require appropriate adult oversight.

## Engineering principle

Norbert must distinguish generated work from verified outcomes. A proposal draft is not a delivered proposal. An internal approval is not an external send. A provider acceptance is not proof that a recipient received or read a message.
