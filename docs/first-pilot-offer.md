# Sesha — First Customer Pilot

**Offer:** A supervised, read-only financial-operations investigation  
**Product:** Sesha by Vishn AI  
**Status:** Available for a scoped evaluation; not a production financial service

## The problem

Finance teams often spend time reconciling invoice and payment exports, locating overdue balances, investigating unmatched cash, checking duplicate-billing candidates and assembling exception reports. The work is repetitive, but mistakes matter.

Sesha investigates supplied financial records and selected public business information. It returns structured findings with source references, reasoning, uncertainty, verification status and draft next steps.

## What the first pilot evaluates

Start with one workflow, preferably receivables and payment reconciliation.

Sesha can currently:
- ingest supplied invoice, payment and expense CSV/JSON records;
- calculate receivables ageing and outstanding balances;
- identify unmatched or unapplied payments and record mismatches;
- flag potential duplicate invoices and selected expense anomalies;
- inspect a public business website within defined fetch limits;
- produce source-linked findings, uncertainty and verification status;
- export a report and findings/task registers.

The system is deterministic in its current financial analysis path. Its registered workers are bounded computational roles, not separate general-purpose language models. External LLM calls for financial findings are zero.

## Pilot sequence

1. **Fit discussion:** choose one recurring workflow and define what a useful result would look like.
2. **Evidence agreement:** identify the required CSV fields, source limitations and a safe data-handling method.
3. **Baseline:** record the current manual process, elapsed time and how findings are checked.
4. **Evaluation:** run Sesha on synthetic or appropriately anonymised records.
5. **Review:** inspect every material finding against the original records; record false positives, missed cases and unresolved items.
6. **Decision:** compare the result with the baseline and decide whether a further, paid and properly secured engagement is justified.

## Deliverables

- A structured investigation report.
- Evidence-linked findings and exception register.
- Exportable task register for human follow-up.
- A short review of confirmed findings, false positives, missed cases and limitations.
- A measured comparison with the agreed manual baseline, where baseline data is available.

## Success measures

Agree these before the evaluation:
- time required to complete the investigation;
- proportion of findings confirmed by the operator;
- false-positive and missed-exception rates;
- completeness of source references;
- number of unresolved or ambiguous records;
- human review time;
- cost per verified finding or completed review.

Do not use a single average to conceal serious errors. Sesha does not promise collections, recovered revenue, savings or accounting correctness.

## Data and operational boundaries

The current public deployment is an evaluation workbench, not a production multi-tenant financial service. It does not have accepted production organisation identity, tenant isolation, security review or live accounting/bank connectors.

- Use synthetic, public or appropriately anonymised data only.
- Do not upload bank credentials, account numbers, personal data or confidential customer records to the public deployment.
- No bank, accounting-ledger or CRM changes are made.
- No customer communications are sent.
- All recommended actions remain drafts for human review.
- A tool response or generated finding is not proof of a business outcome.

A customer wishing to use confidential records needs a separately reviewed environment, written data-handling terms, access controls, retention and deletion arrangements, and an agreed security review before data is accepted.

## Commercial structure

The initial product demonstration and fit discussion are intended to let a prospect inspect value before making a commitment. A subsequent paid pilot should have a written scope, success measures, fee, timeline, data boundaries and acceptance criteria agreed in advance. No fee, delivery date or outcome is implied by this document.

Commercial agreements, payment handling and customer data commitments must be reviewed and handled with appropriate adult and professional oversight.

## How to begin

Use the Sesha workbench at https://sesha.pages.dev. For a first discussion, use the non-confidential enquiry route on the Vishn website. Do not post customer data or personal contact details in public GitHub issues.

## Honest status

Sesha is a bounded operational investigation product. It is not a frontier general-purpose AI model, autonomous accountant, bank reconciliation authority or production-ready multi-tenant SaaS. The purpose of the first pilot is to establish whether its current, inspectable capabilities solve one real problem well enough to justify the next investment.
