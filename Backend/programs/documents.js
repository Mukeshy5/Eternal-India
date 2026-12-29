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
  doc.moveDown(0.6).font("Program-Bold").fontSize(14).fillColor(green).text(title, left, doc.y, { width: contentWidth });
  if (note) doc.moveDown(0.2).font("Program").fontSize(10).fillColor(muted).text(note, { width: contentWidth });
  doc.moveDown(0.55);
}

function addDayHeading(doc, day) {
  const title = day.title && day.title !== `Day ${day.dayNo}` ? day.title : "";
  const destination = String(day.destination || "").trim();
  const dayDate = day.date && /^\d{4}-\d{2}-\d{2}$/.test(day.date)
    ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(`${day.date}T12:00:00+05:30`))
    : "";
  const heading = [`Day ${day.dayNo}${dayDate ? ` – ${dayDate}` : ""}`, title].filter(Boolean).join(" · ");
  const fullHeading = [heading, destination].filter(Boolean).join(" · ");
  const height = doc.heightOfString(fullHeading, { width: contentWidth, font: "Program-Bold", fontSize: 14 });
  if (doc.y + height + 20 > pageHeight - bottom) doc.addPage();
  doc.moveDown(0.6).font("Program-Bold").fontSize(14).fillColor(green)
    .text(heading, left, doc.y, { width: contentWidth, continued: Boolean(destination) });
  if (destination) {
    doc.font("Program-Bold").fontSize(14).fillColor(day.destinationColor || ink)
      .text(` · ${destination}`, { width: contentWidth });
  }
  doc.moveDown(0.55);
}

function addFacts(doc, facts) {
  for (const [label, value] of facts) {
    const labelWidth = 132, valueWidth = contentWidth - labelWidth - 14;
    const height = Math.max(doc.heightOfString(text(label), { width: labelWidth, font: "Program-Bold", fontSize: 10.5 }), doc.heightOfString(text(value), { width: valueWidth, font: "Program", fontSize: 11 }));
    if (doc.y + height + 12 > pageHeight - bottom) doc.addPage();
    const y = doc.y;
    doc.font("Program-Bold").fontSize(10.5).fillColor(muted).text(label, left, y, { width: labelWidth });
    doc.font("Program").fontSize(11).fillColor(ink).text(text(value), left + labelWidth + 14, y, { width: valueWidth });
    doc.moveTo(left, y + height + 6).lineTo(pageWidth - right, y + height + 6).strokeColor(line).lineWidth(0.45).stroke();
    doc.y = y + height + 12;
  }
}

function addRequirementParagraph(doc, value, color = ink) {
  const lines = String(value || "").split(/\r?\n/);
  for (const line of lines) {
    const paragraph = line.trim();
    if (!paragraph) { doc.moveDown(0.3); continue; }
    doc.font("Program").fontSize(11.5).fillColor(color)
      .text(paragraph, left, doc.y, { width: contentWidth, align: "left", lineGap: 3 });
    doc.moveDown(0.3);
  }
}

function addNotes(doc, value) {
  const lines = String(value || "").split(/\r?\n/);
  for (const line of lines) {
    const note = line.trim();
    if (!note) { doc.moveDown(0.45); continue; }
    doc.font("Program").fontSize(11).fillColor(ink)
      .text(note, left, doc.y, { width: contentWidth, align: "left", lineGap: 2 });
    doc.moveDown(0.3);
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
  const runs = [], active = [], colors = [];
  const tokens = String(html || "").match(/<[^>]*>|[^<]+/g) || [];
  const append = (value) => {
    if (!value) return;
    const style = { bold: active.includes("b") || active.includes("strong"), italic: active.includes("i") || active.includes("em"), underline: active.includes("u"), color: colors.at(-1) || "" };
    const previous = runs.at(-1);
    if (previous && previous.bold === style.bold && previous.italic === style.italic && previous.underline === style.underline && previous.color === style.color) previous.text += value;
    else runs.push({ text: value, ...style });
  };
  for (const token of tokens) {
    if (/^<br\s*\/?\s*>$/i.test(token)) { append("\n"); continue; }
    const tag = token.match(/^<(\/?)\s*(b|strong|i|em|u|span)\b([^>]*)>$/i);
    if (tag) {
      const name = tag[2].toLowerCase();
      if (name === "span") {
        if (tag[1]) colors.pop();
        else colors.push(tag[3].match(/\bdata-color=["'](#[\da-f]{6})["']/i)?.[1] || "");
      } else if (tag[1]) { const index = active.lastIndexOf(name); if (index >= 0) active.splice(index, 1); }
      else active.push(name);
      continue;
    }
    if (!token.startsWith("<")) append(decodeHtml(token));
  }
  return runs;
}

function addPackageTerms(doc, packageTerms) {
  if (!Array.isArray(packageTerms?.sections) || !packageTerms.sections.length) return;
  addHeading(doc, "Package terms and conditions", "The terms below were saved with this package.");
  for (const section of packageTerms.sections) {
    addHeading(doc, section.title || "Package terms");
    if (!section.items?.length) {
      doc.font("Program").fontSize(10.5).fillColor(muted).text("No terms listed.", left + 9, doc.y, { width: contentWidth - 9 });
      doc.moveDown(0.45);
      continue;
    }
    for (const [itemIndex, item] of section.items.entries()) {
      const runs = richTextRuns(item.html);
      if (!runs.length) continue;
      const parts = [{ text: `${itemIndex + 1}.  `, bold: true, italic: false, underline: false, color: green }, ...runs];
      parts.forEach((run, index) => {
        doc.font(run.bold ? "Program-Bold" : "Program").fontSize(10.5).fillColor(run.color || ink)
          .strokeColor(run.color || ink).lineWidth(0.18)
          .text(run.text, { continued: index < parts.length - 1, underline: run.underline, oblique: run.italic ? 12 : false, fill: true, stroke: run.bold, lineGap: 1.7 });
      });
      doc.moveDown(0.32);
    }
    doc.moveDown(0.2);
  }
}

function drawTable(doc, headers, rows, widths, alignRight = new Set(), emptyMessage = "No details recorded.") {
  const headerHeight = 28, padding = 8, fontSize = 10;
  const drawHeader = () => {
    if (doc.y + headerHeight > pageHeight - bottom) doc.addPage();
    const y = doc.y;
    doc.rect(left, y, contentWidth, headerHeight).fill(ink);
    let x = left;
    headers.forEach((heading, index) => {
      doc.font("Program-Bold").fontSize(9.5).fillColor("#ffffff").text(heading, x + padding, y + 8, { width: widths[index] - padding * 2, align: alignRight.has(index) ? "right" : "left", lineBreak: false, ellipsis: true });
      if (index) doc.moveTo(x, y).lineTo(x, y + headerHeight).strokeColor("#ffffff").lineWidth(0.35).stroke();
      x += widths[index];
    });
    doc.y = y + headerHeight;
  };
  drawHeader();
  if (!rows.length) {
    const rowHeight = Math.max(32, doc.heightOfString(emptyMessage, { width: contentWidth - padding * 2, font: "Program", fontSize }) + padding * 2);
    if (doc.y + rowHeight > pageHeight - bottom) drawHeaderAfterPage();
    const y = doc.y;
    doc.rect(left, y, contentWidth, rowHeight).fillAndStroke(pale, line);
    doc.font("Program").fontSize(fontSize).fillColor(muted).text(emptyMessage, left + padding, y + (rowHeight - doc.heightOfString(emptyMessage, { width: contentWidth - padding * 2, font: "Program", fontSize })) / 2, { width: contentWidth - padding * 2 });
    doc.y = y + rowHeight;
  } else {
    for (const [rowIndex, row] of rows.entries()) {
      const values = headers.map((_, index) => text(row[index]));
      const heights = values.map((value, index) => doc.heightOfString(value, { width: widths[index] - padding * 2, font: "Program", fontSize }));
      const rowHeight = Math.max(32, Math.max(...heights) + padding * 2);
      if (doc.y + rowHeight > pageHeight - bottom) drawHeaderAfterPage();
      const y = doc.y;
      doc.rect(left, y, contentWidth, rowHeight).fillAndStroke(rowIndex % 2 ? pale : "#ffffff", line);
      let x = left;
      headers.forEach((_, index) => {
        const cellHeight = heights[index];
        const textY = y + Math.max(padding, (rowHeight - cellHeight) / 2);
        doc.font("Program").fontSize(fontSize).fillColor(ink).text(values[index], x + padding, textY, { width: widths[index] - padding * 2, align: alignRight.has(index) ? "right" : "left" });
        if (index) doc.moveTo(x, y).lineTo(x, y + rowHeight).strokeColor(line).lineWidth(0.45).stroke();
        x += widths[index];
      });
      doc.y = y + rowHeight;
    }
  }
  doc.moveDown(0.6);
  function drawHeaderAfterPage() { doc.addPage(); drawHeader(); }
}

function imageBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value?.buffer) return Buffer.from(value.buffer).subarray(0, value.position || value.buffer.length);
  return null;
}

function addWatermark(doc, image, opacity) {
  const x = doc.x, y = doc.y, pageWidth = doc.page.width, pageHeight = doc.page.height;
  const source = doc.openImage(image);
  const scale = Math.max(pageWidth / source.width, pageHeight / source.height);
  const width = source.width * scale, height = source.height * scale;
  doc.save().rect(0, 0, pageWidth, pageHeight).clip().opacity(opacity)
    .image(image, (pageWidth - width) / 2, (pageHeight - height) / 2, { width, height }).restore();
  doc.x = x;
  doc.y = y;
}

function addHeaderImage(doc, image, heightMm, top) {
  if (!image) return top;
  const source = doc.openImage(image);
  const height = Math.min(120, Math.max(10, Number(heightMm) || 35)) * 72 / 25.4;
  const scale = Math.max(pageWidth / source.width, height / source.height);
  const width = source.width * scale, imageHeight = source.height * scale;
  doc.save().rect(0, top, pageWidth, height).clip()
    .image(image, (pageWidth - width) / 2, top + (height - imageHeight) / 2, { width, height: imageHeight }).restore();
  return top + height + 12;
}

function applyPageBranding(doc, company, logo, includeCompanyHeader, watermark, watermarkOpacity) {
  const range = doc.bufferedPageRange();
  for (let page = range.start; page < range.start + range.count; page++) {
    doc.switchToPage(page);
    if (watermark) addWatermark(doc, watermark, watermarkOpacity);
    if (includeCompanyHeader) {
      const y = 22;
      if (logo) doc.image(logo, left, y, { fit: [75, 34] });
      const offset = logo ? 88 : 0;
      doc.font("Program-Bold").fontSize(10).fillColor(ink).text(text(company.name), left + offset, y + 1, { width: contentWidth - offset, align: "right" });
      const contact = [company.phone, company.email, company.website].filter(Boolean).join("  •  ");
      if (contact) doc.font("Program").fontSize(8).fillColor(muted).text(contact, left + offset, y + 14, { width: contentWidth - offset, align: "right" });
      if (company.address) doc.font("Program").fontSize(8).fillColor(muted).text(company.address, left + offset, y + 25, { width: contentWidth - offset, align: "right", height: 20, ellipsis: true });
      doc.moveTo(left, 64).lineTo(pageWidth - right, 64).strokeColor(gold).lineWidth(1.1).stroke();
    }
    doc.moveTo(left, pageHeight - 39).lineTo(pageWidth - right, pageHeight - 39).strokeColor(line).lineWidth(0.6).stroke();
    if (includeCompanyHeader) doc.font("Program").fontSize(8).fillColor(muted).text(`${company.name || "ETERNAL INDIA"}  ·  TOUR PROGRAM`, left, pageHeight - 30, { width: contentWidth / 2 });
    doc.text(`Page ${page + 1} of ${range.count}`, pageWidth - right - contentWidth / 2, pageHeight - 30, { width: contentWidth / 2, align: "right" });
  }
  doc.switchToPage(range.start + range.count - 1);
}

export function tourProgramPdf(program) {
  return new Promise((resolve, reject) => {
    const company = program.company || {}, includeCompanyHeader = program.showCompanyHeader ?? true;
    const doc = new PDFDocument({ size: "A4", margins: { top: 80, bottom, left, right }, bufferPages: true, info: { Title: `${program.programName} - Tour Itinerary`, Author: includeCompanyHeader ? company.name || "Eternal India" : "Tour Program", Subject: program.programId || "Tour Program" } });
    const font = fileURLToPath(new URL("../staff/fonts/NotoSansDevanagari.ttf", import.meta.url));
    doc.registerFont("Program", font).registerFont("Program-Bold", font);
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    try {
      const logo = imageBuffer(company.logoBytes), watermark = imageBuffer(program.watermarkImage), headerImage = imageBuffer(program.pdfHeaderImage);
      const watermarkOpacity = Math.max(5, Math.min(45, Number(program.watermarkOpacity) || 20)) / 100;
      const titleY = addHeaderImage(doc, headerImage, program.pdfHeaderImageHeightMm, includeCompanyHeader ? 82 : 0);
      doc.font("Program-Bold").fontSize(25).fillColor(ink).text(program.programName, left, titleY, { width: contentWidth, align: "center" });
      doc.moveDown(0.2).font("Program").fontSize(12).fillColor(muted).text(program.tourName, { width: contentWidth, align: "center" });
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
        addDayHeading(doc, day);
        const requirements = typeof day.requirements === "string" ? day.requirements.trim() : "";
        const itineraryMessage = typeof day.itinerary?.message === "string" ? day.itinerary.message.trim() : "";
        const additionalDetails = typeof day.itinerary?.additionalDetails === "string" ? day.itinerary.additionalDetails.trim() : "";
        const dayText = [requirements, ...(itineraryMessage && !requirements.includes(itineraryMessage) ? [itineraryMessage] : []), ...(additionalDetails && !requirements.includes(additionalDetails) ? [additionalDetails] : [])].filter(Boolean).join("\n\n");
        if (dayText) {
          addRequirementParagraph(doc, dayText, day.requirementsColor || ink);
        }
      }
      if (program.showQuotationTable !== false) {
        addHeading(doc, "Total package cost");
        drawTable(doc, ["Persons", "Cost per person", "Transportation"], (program.quotations || []).map((row) => [row.persons, money(row.costPerPersonPaise), row.transportation || "—"]), [90, 175, contentWidth - 265], new Set([0, 1]), "No package cost details recorded.");
      }
      if (program.showHotelDetails !== false) {
        addHeading(doc, "Hotel To Be Used");
        drawTable(doc, ["Hotel name", "Category", "Stay", "Destination"], (program.hotels || []).map((row) => [row.name, row.category, row.duration, row.destination]), [170, 100, 85, contentWidth - 355]);
      }
      if (program.additionalNotes) {
        addHeading(doc, "Additional notes and requirements");
        addNotes(doc, program.additionalNotes);
      }
      if (program.showPackageTerms !== false) addPackageTerms(doc, program.packageTerms);
      applyPageBranding(doc, company, logo, includeCompanyHeader, watermark, watermarkOpacity);
      doc.end();
    } catch (error) { reject(error); }
  });
}
