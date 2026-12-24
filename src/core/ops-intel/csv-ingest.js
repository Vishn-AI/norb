// Deterministic CSV and structured-record ingestion for financial operations.
// Worker-safe: no filesystem, no network, no Node-only modules.

export const MAX_ROWS = 5000;
export const MAX_CSV_BYTES = 512 * 1024;

export function parseCsv(text) {
  const raw = String(text || "").replace(/^﻿/, "");
  if (raw.length > MAX_CSV_BYTES) throw new Error(`CSV exceeds the ${MAX_CSV_BYTES} byte limit.`);
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell); cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && raw[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(v => v.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new Error("CSV contains an unterminated quoted field.");
  row.push(cell);
  if (row.some(v => v.trim() !== "")) rows.push(row);
  if (!rows.length) return { headers: [], rows: [] };
  const headers = rows[0].map((h, idx) => normalizeHeader(h) || `column_${idx + 1}`);
  const dataRows = rows.slice(1);
  if (dataRows.length > MAX_ROWS) throw new Error(`CSV exceeds the ${MAX_ROWS} row limit.`);
  return {
    headers,
    rows: dataRows.map((cols, rIdx) => {
      if (cols.length !== headers.length) throw new Error(`Row ${rIdx + 2} has ${cols.length} columns; expected ${headers.length}.`);
      const obj = {};
      headers.forEach((h, i) => { obj[h] = (cols[i] ?? "").trim(); });
      return obj;
    })
  };
}

export function normalizeHeader(h) {
  return String(h || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

const ALIASES = {
  id: ["id", "invoice_id", "invoice_number", "invoice_no", "number", "inv_no", "bill_id", "expense_id", "payment_id", "txn_id", "transaction_id", "reference"],
  customer_id: ["customer_id", "customer", "client_id", "client", "account", "account_name", "payer", "customer_name"],
  amount_minor: ["amount_minor", "total_minor", "invoice_minor", "balance_minor", "value_minor"],
  amount: ["amount", "total", "invoice_amount", "gross", "value", "net_amount", "total_amount", "billed", "balance", "balance_due", "open_balance"],
  currency: ["currency", "ccy"],
  due_date: ["due_date", "due", "due_on", "payment_due_date", "maturity_date"],
  issue_date: ["issue_date", "issued_date", "invoice_date", "date_issued", "bill_date"],
  date: ["date", "payment_date", "paid_date", "transaction_date", "expense_date", "posting_date"],
  invoice_id: ["invoice_id", "invoice_number", "invoice_no", "inv_no", "invoice", "ref_invoice"],
  payment_id: ["payment_id", "payment_ref", "transaction_id", "txn_id", "receipt_no", "reference"],
  reference: ["reference", "ref", "memo", "description", "note", "notes", "payment_reference", "payment_for"],
  status: ["status", "state", "payment_status"],
  category: ["category", "expense_category", "type", "expense_type", "gl_account"],
  vendor: ["vendor", "supplier", "merchant", "payee"],
  paid_amount: ["paid_amount", "amount_paid", "settled_amount"],
  contract_value_minor: ["contract_value_minor", "annual_value_minor", "mrr_minor", "monthly_revenue_minor"]
};

function pick(obj, key) {
  for (const alias of ALIASES[key] || [key]) {
    if (obj[alias] !== undefined && obj[alias] !== "") return obj[alias];
  }
  return undefined;
}

export function parseAmountToMinor(value, { fieldLabel = "amount" } = {}) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${fieldLabel} must be finite.`);
    return Math.round(value * 100);
  }
  const raw = String(value ?? "").trim();
  if (!raw) throw new Error(`${fieldLabel} is empty.`);
  const negativeParens = /^\(.*\)$/.test(raw);
  const cleaned = raw.replace(/[()]/g, "").replace(/[^0-9.\-]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) throw new Error(`${fieldLabel} is not a valid number: ${raw.slice(0, 40)}`);
  const num = Number(cleaned);
  if (!Number.isFinite(num) || Math.abs(num) > 1e13) throw new Error(`${fieldLabel} is outside supported range.`);
  const minor = Math.round(Math.abs(num) * 100) * (num < 0 || negativeParens ? -1 : 1);
  return minor;
}

export function parseMinorDirect(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error("amount_minor must be numeric.");
  return Math.round(n);
}

export function isDateOnly(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s + "T00:00:00Z"));
}

export function daysBetween(fromDate, toDate) {
  return Math.floor((Date.parse(toDate + "T00:00:00Z") - Date.parse(fromDate + "T00:00:00Z")) / 86400000);
}

export function detectCsvKind(headers, hint) {
  if (hint && ["invoice", "payment", "expense", "customer"].includes(hint)) return hint;
  const h = new Set(headers);
  const has = (...names) => names.some(n => h.has(n));
  if (has("due_date", "due_on", "payment_due_date") || (has("invoice_number", "invoice_id") && has("amount", "total", "amount_minor"))) return "invoice";
  if (has("payment_date", "payment_id", "transaction_date") || (has("payment_for") && has("amount"))) return "payment";
  if (has("category", "vendor", "expense_category", "expense_type")) return "expense";
  throw new Error("Could not detect CSV record type from headers. Specify csvType as invoice, payment or expense, or include due_date (invoices), payment_date (payments), or category/vendor (expenses).");
}

export function normalizeRecords(input = {}, { defaultCurrency = "USD" } = {}) {
  const errors = [];
  const sourceRecords = []; // provenance register: every accepted record id + source label
  const asOf = isDateOnly(input.asOf) ? input.asOf : new Date().toISOString().slice(0, 10);

  const groups = { invoice: [], payment: [], expense: [], customer: [] };

  const pushRow = (kind, raw, sourceLabel, rowIndex) => {
    const idRaw = pick(raw, "id") || pick(raw, kind === "payment" ? "payment_id" : "invoice_id") || `${kind}_${rowIndex + 1}`;
    const baseId = String(idRaw).trim().slice(0, 120) || `${kind}_${rowIndex + 1}`;
    const id = baseId;
    try {
      if (kind === "invoice") {
        const currency = String(pick(raw, "currency") || defaultCurrency).toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`invalid currency ${currency}`);
        const amountMinor = pick(raw, "amount_minor") !== undefined
          ? parseMinorDirect(pick(raw, "amount_minor"))
          : parseAmountToMinor(pick(raw, "amount"), { fieldLabel: "invoice amount" });
        const dueRaw = String(pick(raw, "due_date") || "").slice(0, 10);
        const dueDate = isDateOnly(dueRaw) ? dueRaw : null;
        if (dueRaw && !dueDate) throw new Error(`invalid due_date ${dueRaw}`);
        const issueRaw = pick(raw, "issue_date");
        const issueDate = isDateOnly(String(issueRaw || "").slice(0, 10)) ? String(issueRaw).slice(0, 10) : null;
        const status = String(pick(raw, "status") || "").toLowerCase();
        const custId = String(pick(raw, "customer_id") || "unspecified-customer").slice(0, 120);
        const isCreditNote = amountMinor < 0;
        const grossMinor = Math.abs(amountMinor);
        const paidRaw = pick(raw, "paid_amount");
        const paidMinor = paidRaw !== undefined ? Math.max(0, parseAmountToMinor(paidRaw, { fieldLabel: "paid_amount" })) : 0;
        const outstanding = isCreditNote || status === "paid" || status === "settled" || status === "closed"
          ? 0
          : paidMinor > 0 ? Math.max(0, grossMinor - paidMinor) : grossMinor;
        const item = {
          id, invoice_id: baseId, customer_id: custId, customer: custId,
          amount_minor: grossMinor, outstanding_minor: outstanding, paid_minor: paidMinor,
          is_credit_note: isCreditNote, currency, due_date: dueDate, issue_date: issueDate, issued_date: issueDate,
          status: status || null, source_ref: `${sourceLabel}#row:${rowIndex + 2}`, kind: "invoice"
        };
        groups.invoice.push(item);
        sourceRecords.push({ id: item.id, kind: "invoice", source_ref: item.source_ref });
      } else if (kind === "payment") {
        const currency = String(pick(raw, "currency") || defaultCurrency).toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`invalid currency ${currency}`);
        const amountMinor = pick(raw, "amount_minor") !== undefined
          ? parseMinorDirect(pick(raw, "amount_minor"))
          : parseAmountToMinor(pick(raw, "amount"), { fieldLabel: "payment amount" });
        const date = String(pick(raw, "date") || pick(raw, "issue_date") || asOf).slice(0, 10);
        if (!isDateOnly(date)) throw new Error(`invalid payment date ${date}`);
        const custRaw = pick(raw, "customer_id");
        const custStr = custRaw !== undefined ? String(custRaw).slice(0, 120) : null;
        const item = {
          id, payment_id: id, invoice_id: String(pick(raw, "invoice_id") || "").slice(0, 120) || null,
          customer_id: custStr, customer: custStr,
          amount_minor: Math.abs(amountMinor), currency, date, paid_date: date,
          reference: String(pick(raw, "reference") || pick(raw, "invoice_id") || "").slice(0, 240),
          source_ref: `${sourceLabel}#row:${rowIndex + 2}`, kind: "payment"
        };
        groups.payment.push(item);
        sourceRecords.push({ id: item.id, kind: "payment", source_ref: item.source_ref });
      } else if (kind === "expense") {
        const currency = String(pick(raw, "currency") || defaultCurrency).toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`invalid currency ${currency}`);
        const amountMinor = pick(raw, "amount_minor") !== undefined
          ? parseMinorDirect(pick(raw, "amount_minor"))
          : parseAmountToMinor(pick(raw, "amount"), { fieldLabel: "expense amount" });
        const date = String(pick(raw, "date") || asOf).slice(0, 10);
        if (!isDateOnly(date)) throw new Error(`invalid expense date ${date}`);
        const item = {
          id, category: String(pick(raw, "category") || "uncategorized").slice(0, 80).toLowerCase(),
          vendor: String(pick(raw, "vendor") || "unknown-vendor").slice(0, 120),
          amount_minor: Math.abs(amountMinor), currency, date, expense_date: date,
          status: String(pick(raw, "status") || "unreviewed").toLowerCase(),
          source_ref: `${sourceLabel}#row:${rowIndex + 2}`, kind: "expense"
        };
        groups.expense.push(item);
        sourceRecords.push({ id: item.id, kind: "expense", source_ref: item.source_ref });
      } else if (kind === "customer") {
        const item = {
          id, name: String(raw.name || raw.customer || raw.customer_name || id).slice(0, 160),
          contract_value_minor: pick(raw, "contract_value_minor") !== undefined ? parseMinorDirect(pick(raw, "contract_value_minor")) : 0,
          status: String(pick(raw, "status") || "active").toLowerCase(),
          source_ref: `${sourceLabel}#row:${rowIndex + 2}`, kind: "customer"
        };
        groups.customer.push(item);
        sourceRecords.push({ id: item.id, kind: "customer", source_ref: item.source_ref });
      }
    } catch (err) {
      errors.push({ source: `${sourceLabel}#row:${rowIndex + 2}`, kind, record_id: id, error: String(err.message || err) });
    }
  };

  const ingestArray = (arr, kind, label) => {
    if (!Array.isArray(arr)) return;
    if (arr.length > MAX_ROWS) { errors.push({ source: label, error: `Array exceeds ${MAX_ROWS} records; truncated to limit.` }); arr = arr.slice(0, MAX_ROWS); }
    arr.forEach((item, idx) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push({ source: `${label}#index:${idx}`, kind, error: "Record must be an object." });
        return;
      }
      const mapped = {};
      for (const [k, v] of Object.entries(item)) mapped[normalizeHeader(k)] = v;
      pushRow(kind, mapped, label, idx);
    });
  };

  ingestArray(input.invoices, "invoice", input.invoicesSourceLabel || "supplied_json_invoices");
  ingestArray(input.payments, "payment", input.paymentsSourceLabel || "supplied_json_payments");
  ingestArray(input.expenses, "expense", input.expensesSourceLabel || "supplied_json_expenses");
  ingestArray(input.customers, "customer", "supplied_json_customers");

  const csvInputs = Array.isArray(input.csvFiles) ? input.csvFiles : (input.csv ? [{ name: input.csvName || "pasted.csv", text: input.csv, csvType: input.csvType }] : []);
  for (const cf of csvInputs.slice(0, 6)) {
    const label = String(cf.name || "uploaded.csv").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    try {
      const parsed = parseCsv(String(cf.text || ""));
      const kind = detectCsvKind(parsed.headers, cf.csvType);
      parsed.rows.forEach((row, idx) => pushRow(kind, row, label, idx));
    } catch (err) {
      errors.push({ source: label, error: String(err.message || err) });
    }
  }

  if (input && input.strict === true && errors.length) {
    const err = new Error("Input validation failed: " + errors.map(e => `${e.source}: ${e.error}`).join("; ").slice(0, 1200));
    err.code = "STRICT_VALIDATION_FAILED";
    throw err;
  }

  const currencies = [...new Set([...groups.invoice, ...groups.payment, ...groups.expense].map(r => r.currency))];
  const currency = currencies[0] || defaultCurrency;

  return {
    as_of: asOf,
    currency,
    currencies,
    multi_currency: currencies.length > 1,
    invoices: groups.invoice,
    payments: groups.payment,
    expenses: groups.expense,
    customers: groups.customer,
    rejected_rows: errors.slice(0, 200),
    rejected_row_count: errors.length,
    source_records: sourceRecords,
    record_counts: {
      invoices: groups.invoice.length,
      payments: groups.payment.length,
      expenses: groups.expense.length,
      customers: groups.customer.length,
      rejected_rows: errors.length
    }
  };
}
