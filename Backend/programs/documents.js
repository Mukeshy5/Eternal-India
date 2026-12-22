import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";

const ink = "#173b35", green = "#28664f", gold = "#c79438", muted = "#60716a", line = "#dce5de", pale = "#eef4ef";
const pageWidth = 595.28, pageHeight = 841.89, left = 48, right = 48, bottom = 52, contentWidth = pageWidth - left - right;
const text = (value) => String(value ?? "").trim() || "—";
const money = (paise) => paise === null || paise === undefined ? "Pending" : `INR ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((Number(paise) || 0) / 100)}`;
const dateLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(`${value.slice(0, 10)}T12:00:00+05:30`)) : "Not scheduled";

function addHeading(doc, title, note = "") {
  const needed = note ? 37 : 25;
  if (doc.y + needed > pageHeight - bottom) doc.addPage();
  doc.moveDown(0.6).font("Program-Bold").fontSize(12).fillColor(green).text(title, left, doc.y, { width: contentWidth });
  if (note) doc.moveDown(0.2).font("Program").fontSize(8).fillColor(muted).text(note, { width: contentWidth });
  doc.moveDown(0.55);
}

function addFacts(doc, facts) {
  for (const [label, value] of facts) {
    const labelWidth = 132, valueWidth = contentWidth - labelWidth - 14;
    const height = Math.max(doc.heightOfString(text(label), { width: labelWidth, font: "Program-Bold", fontSize: 8.5 }), doc.heightOfString(text(value), { width: valueWidth, font: "Program", fontSize: 9 }));
    if (doc.y + height + 12 > pageHeight - bottom) doc.addPage();
    const y = doc.y;
    doc.font("Program-Bold").fontSize(8.5).fillColor(muted).text(label, left, y, { width: labelWidth });
    doc.font("Program").fontSize(9).fillColor(ink).text(text(value), left + labelWidth + 14, y, { width: valueWidth });
    doc.moveTo(left, y + height + 6).lineTo(pageWidth - right, y + height + 6).strokeColor(line).lineWidth(0.45).stroke();
    doc.y = y + height + 12;
  }
}

function addRequirementPoints(doc, value) {
  const points = String(value || "").split(/\r?\n/).map((point) => point.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, "")).filter(Boolean);
  for (const point of points) {
    const fontSize = 8.5, width = contentWidth - 31;
    const height = doc.heightOfString(point, { width, font: "Program", fontSize, lineGap: 1.5 });
    let y = doc.y, panelHeight = height + 12;
    if (y + panelHeight > pageHeight - bottom) {
      doc.addPage();
      y = doc.y;
    }
    if (panelHeight > pageHeight - bottom - y) {
      doc.font("Program").fontSize(fontSize).fillColor(ink).text(`•  ${point}`, left + 6, { width: contentWidth - 12, lineGap: 1.5 });
      doc.moveDown(0.3);
      continue;
    }
    doc.roundedRect(left, y, contentWidth, panelHeight, 5).fillAndStroke(pale, line);
    doc.circle(left + 12, y + 11, 2.2).fill(green);
    doc.font("Program").fontSize(fontSize).fillColor(ink).text(point, left + 23, y + 5, { width, lineGap: 1.5 });
    doc.y = y + panelHeight + 4;
  }
}

function decodeHtml(value) {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Math.min(0x10ffff, Number(code))))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(Math.min(0x10ffff, Number.parseInt(code, 16))));
}

function richTextRuns(html) {
  const runs = [], active = [];
  const tokens = String(html || "").match(/<[^>]*>|[^<]+/g) || [];
  const append = (value) => {
    if (!value) return;
    const style = { bold: active.includes("b") || active.includes("strong"), italic: active.includes("i") || active.includes("em"), underline: active.includes("u") };
    const previous = runs.at(-1);
    if (previous && previous.bold === style.bold && previous.italic === style.italic && previous.underline === style.underline) previous.text += value;
    else runs.push({ text: value, ...style });
  };
  for (const token of tokens) {
    if (/^<br\s*\/?\s*>$/i.test(token)) { append("\n"); continue; }
    const tag = token.match(/^<(\/?)\s*(b|strong|i|em|u)\b[^>]*>$/i);
    if (tag) {
      const name = tag[2].toLowerCase();
      if (tag[1]) { const index = active.lastIndexOf(name); if (index >= 0) active.splice(index, 1); }
      else active.push(name);
      continue;
    }
    if (!token.startsWith("<")) append(decodeHtml(token));
  }
  return runs;
}

function addPackageTerms(doc, packageTerms) {
  if (!Array.isArray(packageTerms?.sections) || !packageTerms.sections.length) return;
  doc.addPage();
  addHeading(doc, "Package terms and conditions", "The terms below were saved with this package.");
  for (const section of packageTerms.sections) {
    addHeading(doc, section.title || "Package terms");
    if (!section.items?.length) {
      doc.font("Program").fontSize(8.5).fillColor(muted).text("No terms listed.", left + 9, doc.y, { width: contentWidth - 9 });
      doc.moveDown(0.45);
      continue;
    }
    for (const item of section.items) {
      const runs = richTextRuns(item.html);
      if (!runs.length) continue;
      const parts = [{ text: "•  ", bold: false, italic: false, underline: false }, ...runs];
      parts.forEach((run, index) => {
        doc.font(run.bold ? "Program-Bold" : "Program").fontSize(8.5).fillColor(ink)
          .text(run.text, { continued: index < parts.length - 1, underline: run.underline, lineGap: 1.7 });
      });
      doc.moveDown(0.32);
    }
    doc.moveDown(0.2);
  }
}

function drawTable(doc, headers, rows, widths, alignRight = new Set()) {
  const headerHeight = 25, padding = 6;
  const drawHeader = () => {
    if (doc.y + headerHeight > pageHeight - bottom) doc.addPage();
    const y = doc.y;
    doc.rect(left, y, contentWidth, headerHeight).fill(ink);
    let x = left;
    headers.forEach((heading, index) => {
      doc.font("Program-Bold").fontSize(7.6).fillColor("#ffffff").text(heading, x + padding, y + 8, { width: widths[index] - padding * 2, align: alignRight.has(index) ? "right" : "left", lineBreak: false, ellipsis: true });
      x += widths[index];
    });
    doc.y = y + headerHeight;
  };
  drawHeader();
  if (!rows.length) rows = [["No details recorded."]];
  for (const row of rows) {
    const heights = headers.map((_, index) => doc.heightOfString(text(row[index]), { width: widths[index] - padding * 2, font: "Program", fontSize: 8 }));
    const rowHeight = Math.max(25, Math.max(...heights) + padding * 2);
    if (doc.y + rowHeight > pageHeight - bottom) drawHeaderAfterPage();
    const y = doc.y;
    doc.rect(left, y, contentWidth, rowHeight).fillColor("#ffffff").fillAndStroke("#ffffff", line);
    let x = left;
    headers.forEach((_, index) => {
      doc.font("Program").fontSize(8).fillColor(ink).text(text(row[index]), x + padding, y + padding, { width: widths[index] - padding * 2, align: alignRight.has(index) ? "right" : "left" });
      x += widths[index];
    });
    doc.y = y + rowHeight;
  }
  doc.moveDown(0.6);
  function drawHeaderAfterPage() { doc.addPage(); drawHeader(); }
}

function applyPageBranding(doc, company, logo) {
  const range = doc.bufferedPageRange();
  for (let page = range.start; page < range.start + range.count; page++) {
    doc.switchToPage(page);
    const y = 22;
    if (logo) doc.image(logo, left, y, { fit: [75, 34] });
    const offset = logo ? 88 : 0;
    doc.font("Program-Bold").fontSize(9).fillColor(ink).text(text(company.name), left + offset, y + 1, { width: contentWidth - offset, align: "right" });
    const contact = [company.phone, company.email, company.website].filter(Boolean).join("  •  ");
    if (contact) doc.font("Program").fontSize(7).fillColor(muted).text(contact, left + offset, y + 14, { width: contentWidth - offset, align: "right" });
    if (company.address) doc.font("Program").fontSize(7).fillColor(muted).text(company.address, left + offset, y + 25, { width: contentWidth - offset, align: "right", height: 20, ellipsis: true });
    doc.moveTo(left, 64).lineTo(pageWidth - right, 64).strokeColor(gold).lineWidth(1.1).stroke();
    doc.moveTo(left, pageHeight - 39).lineTo(pageWidth - right, pageHeight - 39).strokeColor(line).lineWidth(0.6).stroke();
    doc.font("Program").fontSize(7).fillColor(muted).text(`${company.name || "ETERNAL INDIA"}  ·  TOUR PROGRAM`, left, pageHeight - 30, { width: contentWidth / 2 });
    doc.text(`Page ${page + 1} of ${range.count}`, pageWidth - right - contentWidth / 2, pageHeight - 30, { width: contentWidth / 2, align: "right" });
  }
  doc.switchToPage(range.start + range.count - 1);
}

export function tourProgramPdf(program) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margins: { top: 80, bottom, left, right }, bufferPages: true, info: { Title: `${program.programName} - Tour Itinerary`, Author: program.company?.name || "Eternal India", Subject: program.programId } });
    const font = fileURLToPath(new URL("../staff/fonts/NotoSansDevanagari.ttf", import.meta.url));
    doc.registerFont("Program", font).registerFont("Program-Bold", font);
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    try {
      const company = program.company || {};
      const binary = company.logoBytes;
      const logo = binary ? Buffer.isBuffer(binary) ? binary : binary.buffer ? Buffer.from(binary.buffer).subarray(0, binary.position || binary.buffer.length) : Buffer.from(binary) : null;
      doc.font("Program-Bold").fontSize(23).fillColor(ink).text(program.programName, left, 82, { width: contentWidth });
      doc.moveDown(0.2).font("Program").fontSize(10).fillColor(muted).text(program.tourName, { width: contentWidth });
      doc.moveDown(0.9);
      addHeading(doc, "Tour overview");
      addFacts(doc, [
        ["Tour starting date", dateLabel(program.startDate)],
        ["Duration", `${program.duration.days} days / ${program.duration.nights} nights`],
        ["Destinations", (program.destinations || []).join(", ") || "To be confirmed"],
        ["Travellers", program.travellers],
        ["Program reference", program.programId],
        ["Status", program.status === "saved" ? "Saved" : "Draft"],
      ]);
      addHeading(doc, "Day-by-day itinerary");
      for (const day of program.days || []) {
        const title = day.title && day.title !== `Day ${day.dayNo}` ? ` · ${day.title}` : "";
        addHeading(doc, `Day ${day.dayNo}${title}`, day.destination ? `Destination: ${day.destination}` : "Destination to be confirmed");
        if (day.requirements) {
          addHeading(doc, "Day-wise requirements");
          addRequirementPoints(doc, day.requirements);
        }
      }
      addHeading(doc, "Quotation options");
      drawTable(doc, ["Persons", "Cost per person", "Transportation"], (program.quotations || []).map((row) => [row.persons, money(row.costPerPersonPaise), row.transportation || "—"]), [100, 150, contentWidth - 250], new Set([0, 1]));
      addHeading(doc, "Hotel arrangements");
      drawTable(doc, ["Hotel name", "Category", "Stay", "Destination"], (program.hotels || []).map((row) => [row.name, row.category, row.duration, row.destination]), [170, 100, 85, contentWidth - 355]);
      if (program.additionalNotes) {
        addHeading(doc, "Additional notes and requirements");
        doc.font("Program").fontSize(9).fillColor(ink).text(program.additionalNotes, { width: contentWidth, paragraphGap: 4 });
      }
      addPackageTerms(doc, program.packageTerms);
      applyPageBranding(doc, company, logo);
      doc.end();
    } catch (error) { reject(error); }
  });
}
