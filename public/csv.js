const REQUIRED_INVOICE = ["id", "customerId", "amountMinor", "currency", "dueDate"];
const REQUIRED_PAYMENT = ["id", "customerId", "amountMinor", "currency", "paidAt"];
const OPTIONAL_PAYMENT = ["invoiceId"];

function recordsFromCsv(source) {
  if (typeof source !== "string" || !source.trim()) throw new Error("CSV file is empty.");
  const input = source.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false, closedQuote = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') { field += '"'; i += 1; }
        else { quoted = false; closedQuote = true; }
      } else field += char;
      continue;
    }
    if (closedQuote && char !== "," && char !== "\r" && char !== "\n") {
      throw new Error("Unexpected character after a closing CSV quote.");
    }
    if (char === '"' && field.length === 0 && !closedQuote) quoted = true;
    else if (char === ",") { row.push(field); field = ""; closedQuote = false; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = []; field = ""; closedQuote = false;
    } else field += char;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  if (row.length || field.length || closedQuote) {
    row.push(field);
    if (row.some(value => value.trim() !== "")) rows.push(row);
  }
  if (rows.length < 2) throw new Error("CSV must contain a header and at least one data row.");
  return rows;
}

function parseTable(source, required, optional = []) {
  const rows = recordsFromCsv(source);
  const headers = rows[0].map(value => value.trim());
  const normalised = headers.map(value => value.toLowerCase());
  if (normalised.some(value => !value)) throw new Error("CSV headers cannot be empty.");
  if (new Set(normalised).size !== normalised.length) throw new Error("CSV contains duplicate column names.");
  const missing = required.filter(name => !normalised.includes(name.toLowerCase()));
  if (missing.length) throw new Error("CSV is missing required columns: " + missing.join(", ") + ".");
  return rows.slice(1).map((values, index) => {
    if (values.length !== headers.length) throw new Error("CSV row " + (index + 2) + " has " + values.length + " fields; expected " + headers.length + ".");
    const result = {};
    for (let i = 0; i < headers.length; i += 1) {
      const key = headers[i].trim();
      if ([...required, ...optional].some(name => name.toLowerCase() === key.toLowerCase())) result[key.toLowerCase()] = values[i].trim();
    }
    for (const name of required) if (!result[name.toLowerCase()]) throw new Error("CSV row " + (index + 2) + " is missing " + name + ".");
    const amount = result.amountminor;
    if (!/^\d+$/.test(amount) || !Number.isSafeInteger(Number(amount))) throw new Error("CSV row " + (index + 2) + " has an invalid amountMinor; use a non-negative integer.");
    result.amountMinor = Number(amount);
    return result;
  });
}

export function parseInvoiceCsv(source) {
  return parseTable(source, REQUIRED_INVOICE).map(row => ({
    id: row.id, customerId: row.customerid, amountMinor: row.amountMinor,
    currency: row.currency.toUpperCase(), dueDate: row.duedate
  }));
}

export function parsePaymentCsv(source) {
  return parseTable(source, REQUIRED_PAYMENT, OPTIONAL_PAYMENT).map(row => ({
    id: row.id, invoiceId: row.invoiceid || null, customerId: row.customerid,
    amountMinor: row.amountMinor, currency: row.currency.toUpperCase(), paidAt: row.paidat
  }));
}
