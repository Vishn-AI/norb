# Sesha Stage 1–2: production and commercial readiness

## Current repository baseline

The current application is a Node.js HTTP service with a browser workbench, JSON-file persistence, a deterministic receivables assessment endpoint, proposal workflows, dependency-aware planning, and a specialist worker runtime. The existing receivables assessment is conservative: payment allocation requires explicit invoice, customer, and currency agreement; unmatched records remain exceptions.

This repository is not yet a secure multi-tenant production service. A successful local demo is not evidence of production readiness or a verified customer outcome.

## Work added in this branch

- `src/core/receivables-optimiser.js`: deterministic 0/1 knapsack optimisation for selecting a set of eligible receivables work items within an effort budget. The objective is confidence- and urgency-adjusted expected recovery. This is a planning heuristic, not a collection forecast.
- `tests/receivables-optimiser.test.js`: tests optimal selection, risk and permission exclusions, and input validation.
- `docs/exp-001.md`: reproducible experiment protocol and evaluation metrics.

## Stage 1: demonstrable product

The minimum honest demonstration is:

1. Import a clearly labelled synthetic or customer-authorised invoice/payment dataset.
2. Validate schema, duplicate identifiers, dates, currencies and source completeness.
3. Assess receivables without guessing payment allocations.
4. Display invoice-level balances, overdue balances, unmatched payments and exceptions.
5. Generate a constrained prioritisation plan from explicitly supplied assumptions.
6. Show the evidence behind each finding and the reason for each prioritisation.
7. Export the assessment and action register.
8. Demonstrate that the same input produces the same deterministic assessment, excluding generated identifiers/timestamps.

Stage 1 must not claim bank settlement, successful collections, autonomous follow-up or customer savings unless those facts are independently observed.

## Stage 2: paid pilot prerequisites

The following are hard gates before confidential production customer data is accepted:

### Identity and tenant isolation
- Integrate a production identity provider.
- Require authentication for all non-public APIs.
- Derive tenant identity from the authenticated session, never from a caller-supplied tenant ID alone.
- Enforce tenant isolation in database policies and application queries.
- Test cross-tenant read and write denial.
- Define organisation membership, roles and revocation.

### Durable state
- Replace local JSON persistence for hosted multi-user operation with PostgreSQL.
- Use transactions, unique constraints, migrations, backups and restore drills.
- Store immutable source snapshots or stable source references and content hashes.
- Make ingestion and external operations idempotent.
- Record schema and assessment versions.

### Data security
- TLS in transit and encryption at rest through the hosting/database providers.
- Secret management outside source control.
- Data minimisation, retention and deletion policies.
- Audit logging for access, approvals, data imports and external actions.
- No production secrets or customer records in GitHub issues, test fixtures or public demo datasets.

### Integrations and execution
- Start with CSV import/export and one customer-selected accounting connector.
- Use read-only access first.
- Validate connector scopes and source completeness.
- Add external write actions only behind explicit per-action approval and idempotency.
- Verify results from a subsequent authoritative read, not from a successful API response alone.
- Provide retries, dead-letter handling, timeout handling and restart recovery.

### Monitoring and operations
- Durable scheduled jobs with leases/locking and missed-run recovery.
- Health, readiness and dependency checks.
- Structured logs, metrics and alerts.
- Backup/restore tests and incident runbooks.
- Rate limits, request size limits and abuse protection.
- Security review before production use.

### Commercial evidence
- Agree a baseline with the customer before the pilot.
- Define a narrow scope and success criteria.
- Measure time to investigate, exception accuracy, human intervention, verified resolution, and cost per completed responsibility.
- Separate actions taken from outcomes actually verified.
- Obtain customer permission for any case study or use of their name.
- Do not promise recovery rates or savings before measurement.

## Global product requirements

The product can be globally marketed, but each deployment must explicitly configure supported currencies, date conventions, accounting integrations, data residency, privacy and retention requirements. Global positioning is not a substitute for jurisdiction-specific compliance review.

## What cannot be completed by repository code alone

A live production database, identity provider, accounting connection, email domain, deployment secrets, data-processing terms, security review, customer authorisation and verified customer outcomes require external account setup and real-world participation. This repository cannot honestly mark those items complete without those dependencies and evidence.

## Safe pilot boundary

For the first pilot, use read-only financial data access and produce investigation and prioritisation outputs. Keep customer-facing collection communications and ledger changes behind named human approval until the integration, authority model and outcome verification have passed acceptance tests.
