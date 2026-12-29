function escapeHtml(value) {
  return String(value ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("\n", "<br>");
}

export function wordDocumentBlob(title, sections) {
  const content = sections.map(({ heading, rows = [], items = [] }) => `
    <h2>${escapeHtml(heading)}</h2>
    ${rows.length ? `<table><tbody>${rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("")}</tbody></table>` : ""}
    ${items.length ? `<ol>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ol>` : ""}
  `).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:Arial,sans-serif;color:#23364f;font-size:11pt}h1{color:#71314f;text-align:center;border-bottom:2px solid #b89358;padding-bottom:10px}h2{color:#71314f;font-size:13pt;margin:22px 0 8px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d5dbe5;padding:7px;text-align:left;vertical-align:top}th{width:28%;background:#f3f5f9}li{margin:5px 0;white-space:pre-wrap}</style></head><body><h1>${escapeHtml(title)}</h1>${content}</body></html>`;
  return new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
}

export function whatsappShareUrl(message) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
