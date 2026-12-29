import { apiUrl, ApiError } from "../api";

const documentFormats = {
  pdf: { mime: "application/pdf", label: "PDF" },
  word: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "Word document" },
};

export async function programFile(path, signal, format = "pdf") {
  const document = documentFormats[format];
  if (!document) throw new Error("The requested itinerary document format is not supported.");
  let response;
  try {
    response = await fetch(apiUrl(path), { credentials: "include", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) });
  } catch (error) { if (signal?.aborted) throw error; throw new ApiError(`The itinerary ${document.label} could not be loaded. Check your connection and try again.`, 0); }
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new ApiError(data.message || `The itinerary ${document.label} could not be prepared.`, response.status); }
  if (!response.headers.get("Content-Type")?.includes(document.mime)) throw new ApiError(`The server did not return a ${document.label}. Please try again.`, 500);
  return response.blob();
}

export function downloadProgram(blob, filename, extension = "pdf") {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = `${filename.replace(/[^a-z0-9-]/gi, "-")}.${extension}`; document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
