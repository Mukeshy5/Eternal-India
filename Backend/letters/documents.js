import PDFDocument from "pdfkit";
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { letterDate, letterFacts, letterTypes } from "../../shared/employmentLetters.js";
import { certificationImage } from "./certifications.js";

let logoPromise;
export async function employmentLetterPdf(letter, { preview = false, certification, signature, stamp } = {}) {
  logoPromise ??= sharp(fileURLToPath(new URL("../../frontend/public/logo.webp", import.meta.url))).png().toBuffer().catch((error) => { logoPromise = undefined; throw error; });
  const logo = await logoPromise;
  // Resolve bytes before creating pages. A failed image must never issue a PDF
  // with a silently missing certification footer.
  certification ??= await certificationImage(null, letter.company.certificationImageId);
  const bottom = 152;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margins: { top: 150, bottom, left: 52, right: 52 }, bufferPages: true, info: { Title: `${letterTypes[letter.type]} - ${letter.letterNumber}`, Author: letter.company.name, Subject: letter.employee.employeeId } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    try {
      doc.registerFont("Letter", fileURLToPath(new URL("../staff/fonts/NotoSansDevanagari.ttf", import.meta.url)));
      const width = doc.page.width - 104, ink = "#243d4b", muted = "#627480";
      // Reuse image objects on every page to keep long PDFs compact.
      const logoImage = doc.openImage(logo), footerImage = doc.openImage(certification.bytes);
      const signatureImage = signature ? doc.openImage(signature.bytes) : null, stampImage = stamp ? doc.openImage(stamp.bytes) : null;
      doc.font("Letter").fontSize(13);
      const nameHeight = doc.heightOfString(letter.company.name, { width: width - 158 });
      doc.fontSize(8);
      const addressHeight = doc.heightOfString(letter.company.address, { width: width - 158 });
      const headerLine = Math.max(101, 29 + nameHeight + 3 + addressHeight + 18), bodyTop = headerLine + 27;
      const header = () => {
        doc.save();
        doc.rect(0, 0, doc.page.width, 7).fill("#526d68");
        doc.image(logoImage, 52, 27, { fit: [138, 45] });
        doc.font("Letter").fontSize(13).fillColor(ink).text(letter.company.name, 210, 29, { width: width - 158, align: "right" });
        doc.fontSize(8).fillColor(muted).text(letter.company.address, 210, doc.y + 3, { width: width - 158, align: "right" });
        doc.moveTo(52, headerLine).lineTo(doc.page.width - 52, headerLine).strokeColor("#d9e3e4").stroke();
        if (preview) doc.font("Helvetica-Bold").fontSize(8).fillColor("#9c5a29").text("DRAFT PREVIEW - NOT ISSUED", 52, headerLine + 11, { width, align: "right", lineBreak: false });
        doc.restore(); doc.page.margins.top = bodyTop; doc.x = 52; doc.y = bodyTop;
        doc.font("Letter").fontSize(10).fillColor(ink);
      };
      header(); doc.on("pageAdded", header);
      const paragraph = (value, size = 10) => { doc.font("Letter").fontSize(size).fillColor(ink).text(value, 52, doc.y, { width, lineGap: 1.6, paragraphGap: 4 }); doc.moveDown(0.25); };
      const keep = (height) => { if (doc.y + height > doc.page.height - bottom) doc.addPage(); };
      doc.font("Letter").fontSize(19).fillColor(ink).text(letterTypes[letter.type].toUpperCase(), 52, doc.y, { width, align: "center" });
      doc.moveDown(0.7);
      const referenceY = doc.y, halfWidth = width / 2;
      doc.font("Letter").fontSize(9).fillColor(muted)
        .text(`Reference: ${letter.letterNumber}`, 52, referenceY, { width: halfWidth - 8, lineBreak: false });
      if (letter.type === "experience") doc.text(`Issue date: ${letterDate(letter.issueDate)}`, 52 + halfWidth, referenceY, { width: halfWidth, align: "right", lineBreak: false });
      doc.x = 52; doc.y = referenceY + 19; doc.moveDown(0.25);
      const facts = letterFacts(letter).map(([label, value]) => `${label} — ${value || "—"}`).join("\n");
      doc.font("Letter").fontSize(9).fillColor(ink);
      const factsHeight = doc.heightOfString(facts, { width: width - 20, lineGap: 2 }) + 16;
      keep(factsHeight);
      const factsY = doc.y;
      doc.save().roundedRect(52, factsY - 4, width, factsHeight, 4).fill("#f7faf9").restore();
      doc.font("Letter").fontSize(9).fillColor(ink).text(facts, 62, factsY + 4, { width: width - 20, lineGap: 2 });
      doc.x = 52; doc.y = factsY + factsHeight + 3;
      doc.moveDown(0.6);
      paragraph(letter.content);
      if (letter.type === "joining") {
        keep(98); doc.moveDown(0.5);
        const acceptanceY = doc.y, gap = 24, columnWidth = (width - gap) / 2, companyX = 52 + columnWidth + gap;
        doc.font("Letter").fontSize(9).fillColor(ink).text("Employee acceptance", 52, acceptanceY, { width: columnWidth, lineBreak: false });
        doc.fontSize(8).fillColor(muted).text("Signature", 52, acceptanceY + 25, { lineBreak: false });
        doc.moveTo(52 + 48, acceptanceY + 40).lineTo(52 + columnWidth, acceptanceY + 40).strokeColor("#627480").stroke();
        doc.text("Date", 52, acceptanceY + 57, { lineBreak: false });
        doc.moveTo(52 + 27, acceptanceY + 72).lineTo(52 + columnWidth, acceptanceY + 72).strokeColor("#627480").stroke();
        doc.font("Letter").fontSize(9).fillColor(ink).text(`For ${letter.company.name}`, companyX, acceptanceY, { width: columnWidth, lineBreak: false });
        if (signatureImage) doc.image(signatureImage, companyX + 16, acceptanceY + 18, { fit: [columnWidth - 78, 28] });
        if (stampImage) doc.image(stampImage, companyX + columnWidth - 51, acceptanceY + 14, { fit: [46, 46] });
        doc.moveTo(companyX, acceptanceY + 53).lineTo(companyX + columnWidth, acceptanceY + 53).strokeColor("#627480").stroke();
        doc.fontSize(8).fillColor(muted).text(letter.company.signatory || "Authorised Signatory", companyX, acceptanceY + 58, { width: columnWidth, lineBreak: false });
        if (letter.company.signatoryTitle) doc.text(letter.company.signatoryTitle, companyX, acceptanceY + 71, { width: columnWidth, lineBreak: false });
        doc.x = 52; doc.y = acceptanceY + 93;
      }
      const pages = doc.bufferedPageRange();
      for (let page = 0; page < pages.count; page++) {
        doc.switchToPage(page);
        // Footer text is below the body margin. Temporarily release that margin
        // so PDFKit cannot create extra pages while drawing page numbers.
        const bottomMargin = doc.page.margins.bottom; doc.page.margins.bottom = 0;
        const footerTop = doc.page.height - 137;
        doc.moveTo(52, footerTop).lineTo(doc.page.width - 52, footerTop).strokeColor("#a4b7af").stroke();
        doc.font("Helvetica").fontSize(6.5).fillColor(muted).text("COMPANY CERTIFICATION", 52, footerTop + 9, { width, align: "center", lineBreak: false });
        doc.image(footerImage, 52, footerTop + 23, { fit: [width, 56], align: "center", valign: "center" });
        doc.moveTo(52, doc.page.height - 55).lineTo(doc.page.width - 52, doc.page.height - 55).strokeColor("#e4eae7").stroke();
        const contact = [letter.company.phone, letter.company.website].filter(Boolean).join("  |  ");
        doc.font("Letter");
        let contactSize = 7;
        while (doc.fontSize(contactSize).heightOfString(contact, { width: width - 75 }) > 20 && contactSize > 4) contactSize -= 0.5;
        doc.fontSize(contactSize).fillColor(muted).text(contact, 52, doc.page.height - 46, { width: width - 75, height: 20 });
        doc.font("Helvetica").fontSize(7).text(`${page + 1} / ${pages.count}`, doc.page.width - 110, doc.page.height - 44, { width: 58, align: "right", lineBreak: false });
        doc.page.margins.bottom = bottomMargin;
      }
      doc.end();
    } catch (error) { doc.destroy(); reject(error); }
  });
}
