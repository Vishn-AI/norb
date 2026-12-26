# First-customer offer: freight invoice exception review

## Offer

A bounded, evidence-led review of freight invoice short-pay cases. The first engagement is a workflow diagnostic, not an automated collections product.

**Buyer:** finance, accounts-receivable or dispute operations lead at a freight carrier, broker or 3PL.

**Problem:** a short-paid invoice can require a person to compare the invoice, remittance, posted payment entries, deduction codes, credit notes and supporting evidence. The records may disagree or be incomplete.

**Promise:** produce a reproducible case assessment that makes the arithmetic, evidence references, contradictions and unresolved decisions visible. Do not promise recovered cash, a valid claim, or a reduction in handling time before those outcomes are measured.

## What the current software does

The public evaluation workbench can:

- reconcile invoice and remittance amounts using integer minor units;
- account for posted payments, reversals and credit notes represented in the case;
- organise deductions and their supplied evidence references;
- identify missing, contradictory and unverified evidence;
- calculate the remaining balance and short-paid amount;
- export a machine-readable evaluation.

The public deployment is read-only. It does not contact a payer, submit a claim, change an accounting ledger, verify an external source, or close a case. Its current trusted source verifier is not configured, so user-supplied evidence remains unverified and closure is blocked.

## First engagement: one workflow, one question

Start with one deduction category (for example, rate variance or detention) and a small set of synthetic cases. If the customer wants a real-data evaluation, do not upload customer, employee, driver, shipment, bank or other confidential/personal information to the public deployment. A private, authenticated customer-data environment has not been established.

Before any paid engagement involving customer records, a responsible adult and qualified professional must review the agreement, data-handling method, permissions and payment arrangements. Until a secure data path is approved, keep the evaluation synthetic or use only information the customer has explicitly approved for public disclosure.

## Deliverables

1. A workflow map showing the records and decisions used in the current manual process.
2. A case-by-case reconciliation of the supplied synthetic or approved non-confidential examples.
3. An exception register: missing evidence, conflicting amounts, unsupported deductions and unresolved decisions.
4. A reproducible export with source references and explicit verification status.
5. A comparison against a human-prepared reference answer, if the customer supplies one.
6. A findings session and a written recommendation on whether a larger pilot is justified.

## Acceptance measures

Agree these before the work begins:

- arithmetic agreement with the customer's reference answer;
- precision of flagged exceptions against reviewer labels;
- number of unsupported or ambiguous cases correctly left unresolved;
- time required for a reviewer to reproduce a finding;
- human review time per case;
- number of findings that remain unverified because authoritative source evidence is unavailable.

Do not report a cash-recovery figure unless the customer independently confirms receipt and allocation in its authoritative records.

## Commercial structure

Use a fixed-scope, fixed-fee diagnostic only after the scope, deliverables, data boundary, schedule and acceptance measures are agreed in writing. No percentage-of-recovery fee is proposed. No price is published until a buyer interview establishes the scope and a responsible adult/professional has reviewed the arrangement.

Do not imply that the product is production-ready for confidential records. The current public deployment lacks production authentication, tenant isolation, a private customer-data intake, a trusted source verifier and a completed security review.

## Qualification questions

Ask the prospect:

1. Which freight invoice short-pay category consumes the most review time?
2. Which records does a reviewer compare to resolve it?
3. What is the current manual handling time per case?
4. How does the team decide that a deduction is valid?
5. Which result would make a small evaluation useful enough to continue?

Do not ask the prospect to send source files, credentials or personal information through public channels.

## Prospect message

> We are evaluating a narrow workflow for freight invoice short-pay review. The workbench reconciles invoice, remittance and posted-ledger amounts, organises deductions, and surfaces missing or conflicting evidence. It is read-only and does not submit claims or change accounting records.
>
> We are looking for a finance or AR team willing to discuss one recurring deduction category and compare a small synthetic case set against its current review process. The aim is to measure arithmetic agreement, exception accuracy and reviewer effort before proposing any broader pilot.
>
> Would a short discussion about your current process be useful?

## Current blockers to a production pilot

- Production identity and tenant isolation.
- Private, access-controlled customer-data intake and deletion controls.
- Trusted read-only source verification.
- Customer-specific source integration and completeness checks.
- Security review, written data terms and operational support.
- Independently measured pilot results.

These are real blockers, not tasks that a successful unit-test run can waive.
