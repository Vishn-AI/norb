# Freight invoice short-pay pilot

**Product:** Unnamed business-operations product by Vishn  
**Initial vertical:** Freight carriers, freight brokers and 3PL finance operations  
**Workflow:** Disputed and short-paid freight invoices  
**Release state:** Evaluation workflow implemented; trusted source verification and production customer-data controls are not yet configured.

## Customer problem

A freight invoice may be paid short because a shipper or payer disputes a rate, detention, layover, lumper charge, fuel surcharge, shortage, damage, late delivery or another accessorial. The finance team must reconcile the invoice, remittance advice, rate confirmation, proof of delivery, accessorial approval, credit notes and accounting ledger. The work is fragmented and the evidence can conflict.

The initial buyer hypothesis is a freight carrier, broker or 3PL finance/AR team handling enough short-pay exceptions that manual case assembly is costly. Validate this with interviews before treating it as established demand.

## What the evaluation workflow does today

Open `/freight-dispute.html` in the deployed workbench or run the app locally.

The case evaluator:
- validates invoice identity, currency and integer-minor-unit amounts;
- reconciles remittance against posted payment ledger entries;
- accounts for payment and credit reversals;
- records deduction codes and reviewer decisions;
- checks accepted deductions against posted credit notes;
- preserves evidence references and timestamps;
- flags contradictory, missing and unverified evidence;
- calculates the remaining invoice balance;
- refuses closure unless the accounting invariants and a trusted source-verification attestation both pass.

The public API deliberately ignores user-supplied claims that evidence is verified. There is no trusted document or accounting source adapter configured, so public evaluations remain unverified and cannot close cases. This is intentional, not a cosmetic limitation.

## Evidence needed for a real case

A customer-side operator should be able to assemble:
1. Invoice and invoice line items.
2. Remittance advice or payment detail.
3. Rate confirmation or contract/rate schedule.
4. Proof of delivery.
5. Time records or accessorial approvals where relevant.
6. Credit notes and reversals.
7. Authoritative posted-ledger entries.

Start with synthetic examples. Do not upload confidential customer, bank, driver, employee or shipment data to the public evaluation deployment. Production data requires authentication, tenant isolation, secure storage, retention/deletion controls, access audit, written data terms and a security review.

## Deliverable

For each evaluated case:
- a stable case identifier;
- invoice/remittance/ledger arithmetic;
- a deduction register;
- a source-linked evidence register;
- missing and contradictory evidence;
- a list of unresolved decisions;
- a closure eligibility result;
- a machine-readable evaluation export.

The product does not submit claims, email shippers, contact customers, change ledgers or promise recovered money. A human operator remains responsible for decisions and external actions.

## Pilot design

Run a short, bounded evaluation with one finance team and one agreed dispute category first (for example, detention or rate variance).

Before testing, agree:
- the source records and permitted data fields;
- the current manual handling time per case;
- how the customer determines whether a dispute is valid;
- how a recovered amount is confirmed in the accounting ledger;
- the review sample and acceptance threshold.

Measure:
- cases triaged;
- percentage of evidence references that resolve;
- confirmed valid-dispute precision;
- missed valid disputes;
- false-positive rate;
- human minutes per case;
- time from case opening to human decision;
- cash actually received and posted against the original invoice.

A claim submitted, a credit note issued, a promise to pay or a model-generated answer is not a recovery. Count recovered money only after the authoritative ledger/bank record shows receipt and allocation.

## Commercial hypothesis

The first commercial model to test is a bounded paid diagnostic or pilot, followed by a fee tied to independently confirmed net cash recovery only if a qualified professional confirms that the arrangement is lawful and contractually appropriate in the relevant jurisdiction. An illustrative percentage is not a validated price, a forecast or a promise.

Do not charge a percentage of claimed amounts, accepted deductions or credit notes as if they were cash recovered. Define attribution, reversals, disputes, taxes, payment timing, exclusions and audit rights in writing before any success fee.

## Launch blockers

- No trusted read-only accounting or document-verification adapter.
- No production authentication or tenant isolation in the public workbench.
- No secure production customer-data intake, storage and deletion workflow.
- No freight customer has validated the taxonomy or pilot value yet.
- No independently measured recovery or time-saving result exists.
- No contract, payment collection or legal/compliance process is configured.

These are real dependencies. A green test suite cannot satisfy them.

## How to start a pilot conversation

Discuss the problem using synthetic examples only. Do not request or receive confidential source records through public GitHub issues. Any commercial agreement, customer-data handling and payment arrangements require appropriate adult and professional oversight.
