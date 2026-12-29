function escapeHtml(value) {
  return String(value ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function embedDocumentImages(markup, baseUrl) {
  const imageSources = [...new Set([...markup.matchAll(/\bsrc="([^"]+)"/g)].map(([, source]) => source))];
  const replacements = await Promise.all(imageSources.map(async (source) => {
    const url = new URL(source, baseUrl).href;
    const response = await fetch(url);
    if (!response.ok) throw new Error("A document image could not be loaded. Please retry the Word download.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    const mimeType = response.headers.get("content-type") || "application/octet-stream";
    return [source, `data:${mimeType};base64,${btoa(binary)}`];
  }));
  return replacements.reduce((result, [source, dataUrl]) => result.replaceAll(`src="${source}"`, `src="${dataUrl}"`), markup);
}

export async function wordDocumentBlob(title, markup, stylesheet, wrapperClass) {
  const baseUrl = globalThis.window?.location?.href || "http://localhost/";
  const documentMarkup = await embedDocumentImages(markup, baseUrl);
  const html = `<!doctype html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>@page{size:A4 portrait;margin:12mm}${stylesheet}</style></head><body><main class="${escapeHtml(wrapperClass)}">${documentMarkup}</main></body></html>`;
  return new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
}

export function whatsappShareUrl(message) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
