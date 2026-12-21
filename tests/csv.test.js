import test from "node:test";
import assert from "node:assert/strict";
import { parseInvoiceCsv, parsePaymentCsv } from "../public/csv.js";

test("parses invoice CSV with BOM, CRLF, whitespace and quoted commas", () => {
  const csv = '\uFEFFid,customerId,amountMinor,currency,dueDate\r\nINV-1,"Acme, Inc",12500,usd,2026-12-01\r\n';
  assert.deepEqual(parseInvoiceCsv(csv), [{
    id: "INV-1", customerId: "Acme, Inc", amountMinor: 12500,
    currency: "USD", dueDate: "2026-12-01"
  }]);
});

test("parses payment CSV and preserves missing invoice references as null", () => {
  const csv = 'id,invoiceId,customerId,amountMinor,currency,paidAt\nPAY-1,,CUS-1,9000,eur,2026-12-12';
  assert.deepEqual(parsePaymentCsv(csv), [{
    id: "PAY-1", invoiceId: null, customerId: "CUS-1", amountMinor: 9000,
    currency: "EUR", paidAt: "2026-12-12"
  }]);
});

test("supports escaped quotes and embedded line breaks in quoted fields", () => {
  const csv = 'id,customerId,amountMinor,currency,dueDate\nINV-1,"Acme ""North""\nGroup",100,USD,2026-12-01';
  assert.equal(parseInvoiceCsv(csv)[0].customerId, 'Acme "North"\nGroup');
});

test("rejects missing headers, duplicate headers, malformed rows and unsafe amounts", () => {
  assert.throws(() => parseInvoiceCsv("id,amountMinor\nINV-1,100"), /missing required columns/);
  assert.throws(() => parseInvoiceCsv("id,id,customerId,amountMinor,currency,dueDate\n1,2,C,100,USD,2026-12-01"), /duplicate column/);
  assert.throws(() => parseInvoiceCsv("id,customerId,amountMinor,currency,dueDate\n1,C,100,USD"), /fields; expected/);
  assert.throws(() => parseInvoiceCsv("id,customerId,amountMinor,currency,dueDate\n1,C,1.5,USD,2026-12-01"), /invalid amountMinor/);
  assert.throws(() => parsePaymentCsv('id,customerId,amountMinor,currency,paidAt\n1,C,9007199254740992,USD,2026-12-01'), /invalid amountMinor/);
});

test("rejects unclosed quotes and unexpected characters after quoted fields", () => {
  assert.throws(() => parseInvoiceCsv('id,customerId,amountMinor,currency,dueDate\n1,"Acme,100,USD,2026-12-01'), /unclosed quoted field/);
  assert.throws(() => parseInvoiceCsv('id,customerId,amountMinor,currency,dueDate\n1,"Acme"x,100,USD,2026-12-01'), /Unexpected character/);
});
