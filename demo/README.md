# Sesha public demonstration

Public workspace: https://sesha.pages.dev

This directory is a static, browser-only demonstration of Sesha's receivables operations workflow.

## Run

Open `demo/index.html` from a static web server, or deploy this directory as the output directory of a static hosting project. No build command or server runtime is required.

## Demonstration workflow

1. Run the included synthetic company dataset.
2. Inspect invoice-level paid and outstanding balances.
3. Review unmatched payments and identity/currency mismatches.
4. Inspect the evidence-linked work queue.
5. Mark an item as reviewed or prepare a customer follow-up draft.
6. Export the assessment as CSV.

## Use company records

The invoice CSV requires:

`id, customerId, amountMinor, currency, dueDate`

Optional: `customerName` (or `customer`).

The payment CSV requires:

`id, customerId, amountMinor, currency, paidAt`

Optional: `invoiceId`.

Amounts are integer minor units (for INR, paise; for USD, cents). Dates use YYYY-MM-DD. Currency must be a three-letter ISO currency code. Use one consistent currency per invoice/payment match. CSV files are parsed in the browser and are not uploaded to Sesha.

## What this version does

- Validates identifiers, dates, currencies and amounts.
- Matches payments only when an explicit invoice reference, customer ID and currency agree.
- Calculates invoice balances and overdue positions.
- Isolates unmatched payments and inconsistent records.
- Orders operational review work using transparent rules.
- Prepares a follow-up draft from verified invoice fields.
- Exports the assessment as CSV.

## What this version does not do

- It does not connect to a bank, ERP or accounting platform.
- It does not prove settlement or predict collections.
- It does not send customer messages or modify a ledger.
- "Mark reviewed" is a session-only review marker, not resolution.
- It does not store uploaded company data on a Sesha server.

This is a bounded public demonstration of receivables assessment and work preparation, not a production multi-tenant deployment. Use synthetic or authorised records only.
