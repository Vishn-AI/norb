const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const csvCell = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';

export function requirementsCsv(responsibility) {
  const requirements = responsibility.extraction?.requirements || [];
  const rows = [["ID", "Requirement", "Category", "Source quote", "Source"]];
  for (const item of requirements) rows.push([item.id, item.text, item.category || item.categories?.join(", "), item.sourceQuote || item.text, item.source || "client_request"]);
  return rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function proposalHtml(asset) {
  const body = escapeHtml(asset.content);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(asset.title)}</title><style>body{max-width:850px;margin:48px auto;padding:0 28px;color:#24221f;font:16px/1.65 Georgia,serif}pre{white-space:pre-wrap;font:14px/1.65 Georgia,serif}header{border-bottom:1px solid #ddd;padding-bottom:16px;margin-bottom:28px;color:#777;font:11px system-ui;letter-spacing:.12em}@media print{body{margin:0 auto}button{display:none}}</style></head><body><header>NORBERT UNO · PROPOSAL WORKING DOCUMENT</header><pre>${body}</pre><button onclick="window.print()">Print / Save as PDF</button></body></html>`;
}
