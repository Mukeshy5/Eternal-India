import PDFDocument from "pdfkit";
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { invoiceBankForBrand, invoiceBrandName, invoiceBankLabelsForBrand, invoiceDateLabel, invoiceMoney, invoiceNotesForBrand, invoiceWebsite } from "../../shared/invoices.js";
import { permanentCompanyPhone } from "../../shared/companyContacts.js";

const font = fileURLToPath(new URL("../staff/fonts/NotoSansDevanagari.ttf", import.meta.url));
const eternalIndiaQr = fileURLToPath(new URL("../../frontend/src/assets/paymentpng/payment-QR.png", import.meta.url));
const joyVacationQr = fileURLToPath(new URL("../../frontend/src/assets/QR/Joyvacation QR.jpeg", import.meta.url));
const logoPath = fileURLToPath(new URL("../../frontend/src/assets/logo.webp", import.meta.url));
const joyVacationLogoPath = fileURLToPath(new URL("../../frontend/src/assets/bill logo/Joy Vacation logo.png", import.meta.url));
const eternalIndiaStampPath = fileURLToPath(new URL("../../frontend/src/assets/Stamp and Signature/Eternal India Stamp .png", import.meta.url));
const joyVacationStampPath = fileURLToPath(new URL("../../frontend/src/assets/Stamp and Signature/Joy Vacation Stamp.png", import.meta.url));
const assetCache = new Map();
const invoicePdfCache = new Map();
const maxCachedInvoicePdfs = 24, maxCachedInvoicePdfBytes = 16 * 1024 * 1024;
async function invoiceAssets(logoKey) {
  if (!assetCache.has(logoKey)) {
    const selectedLogoPath = logoKey === "joy_vacation" ? joyVacationLogoPath : logoPath;
    const selectedStampPath = logoKey === "joy_vacation" ? joyVacationStampPath : eternalIndiaStampPath;
    const selectedQrPath = logoKey === "joy_vacation" ? joyVacationQr : eternalIndiaQr;
    assetCache.set(logoKey, Promise.all([sharp(selectedLogoPath).png().toBuffer(), sharp(selectedQrPath).png().toBuffer(), sharp(selectedStampPath).png().toBuffer()]).catch((error) => { assetCache.delete(logoKey); throw error; }));
  }
  return assetCache.get(logoKey);
}

// All layout dimensions are in points. PDFKit flows long client details and notes
// between the reserved, repeated letterhead and footer on subsequent A4 pages.
async function renderInvoicePdf(invoice) {
  const [logo, paymentQr, stamp] = await invoiceAssets(invoice.logoKey), website = invoiceWebsite(invoice.logoKey), brandName = invoiceBrandName(invoice.logoKey);
  const companyPhone = invoice.companyPhones?.filter(Boolean).join(" / ") || invoice.companyPhone || permanentCompanyPhone;
  const bank = invoice.logoKey === "joy_vacation"
    ? { ...invoiceBankForBrand(invoice.logoKey), branch: invoice.companyBankDetails?.branch || invoiceBankForBrand(invoice.logoKey).branch, gstin: invoice.companyBankDetails?.gstin || "" }
    : invoice.companyBankDetails;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margins: { top: 125, left: 38, right: 38, bottom: 70 }, bufferPages: true, info: { Title: `Invoice ${invoice.invoiceNumber}`, Author: brandName } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    const left = 38, width = doc.page.width - 76, right = left + width, ink = "#23334a", muted = "#68758a", plum = "#71314f", gold = "#b89358", lineColor = "#e0e5ec";
    let flowStyle = { size: 9, color: ink };
    const text = (value, x, y, size = 9, color = ink, options = {}) => {
      flowStyle = { size, color };
      return doc.font("Invoice").fontSize(size).fillColor(color).text(String(value), x, y, options);
    };
    const rule = (y, x1 = left, x2 = right, color = lineColor) => doc.moveTo(x1, y).lineTo(x2, y).lineWidth(.6).strokeColor(color).stroke();
    const page = () => {
      const previousStyle = flowStyle;
      doc.page.margins.bottom = 0;
      doc.save().opacity(.055).rotate(-18, { origin: [doc.page.width / 2, 425] });
      doc.image(logo, (doc.page.width - 390) / 2, 355, { fit: [390, 140], align: "center", valign: "center" });
      doc.restore();
      doc.rect(left, 26, width, 3).fill(plum);
      doc.image(logo, left, 40, { fit: [145, 43] });
      text(invoice.invoiceType === "tax_invoice" ? "TAX INVOICE" : "INVOICE", right - 210, 40, 20, plum, { width: 210, align: "right" });
      const detailsWidth = width - 170, detailsX = right - detailsWidth;
      const details = { width: detailsWidth, align: "right" };
      if (invoice.companyAddress) text(invoice.companyAddress, detailsX, 68, 7.5, muted, { ...details, lineGap: 1 });
      text(`Contact: ${companyPhone}`, detailsX, doc.y + 2, 7.5, muted, details);
      const date = invoiceDateLabel(invoice.invoiceDate);
      const identity = `${invoice.invoiceNumber}  |  ${date}`;
      const identityY = Math.max(89, doc.y + 4);
      doc.font("Invoice").fontSize(8.5);
      if (doc.widthOfString(identity) <= detailsWidth) {
        text(identity, detailsX, identityY, 8.5, muted, details);
      } else {
        text(invoice.invoiceNumber, detailsX, identityY, 8.5, muted, details);
        text(date, detailsX, doc.y, 8.5, muted, details);
      }
      text(website, detailsX, doc.y + 2, 7.5, muted, details);
      const headerRuleY = Math.max(119, doc.y + 6);
      rule(headerRuleY, left, right, gold);
      rule(787, left, right, gold);
      text(brandName.toUpperCase(), left, 796, 7.5, plum, { width: width - 60 });
      text(website, right - 180, 796, 7.5, muted, { width: 180, align: "right" });
      text(`Contact: ${companyPhone}`, left, 809, 7.5, muted, { width });
      text(`Thank you for choosing ${brandName}!`, left, doc.y + 2, 7.5, muted, { width: width - 60 });
      doc.page.margins.bottom = 70;
      flowStyle = previousStyle; doc.font("Invoice").fontSize(flowStyle.size).fillColor(flowStyle.color);
      doc.x = left; doc.y = headerRuleY + 14;
    };
    const ensure = (height) => { if (doc.y + height > doc.page.height - 70) doc.addPage(); };
    try {
      doc.registerFont("Invoice", font); doc.on("pageAdded", page); page();
      text("TO:", left, doc.y, 8, muted, { width });
      text(invoice.clientName, left, doc.y + 5, 13, ink, { width, lineGap: 2 });
      if (invoice.agentName) text(`Agent Name: ${invoice.agentName}`, left, doc.y + 2, 8, muted, { width, lineGap: 2 });
      if (invoice.recipientDetails) text(invoice.recipientDetails, left, doc.y + 3, 9, muted, { width, lineGap: 2 });
      doc.y += 18;
      doc.font("Invoice").fontSize(9);
      const descriptionHeight = doc.heightOfString(invoice.description, { width: 235, lineGap: 2 });
      const rowHeight = Math.max(38, descriptionHeight + 18);
      const hasGst = invoice.gstPercent !== undefined && invoice.gstPercent !== null;
      const gstRowHeight = hasGst ? 20 : 0, tableHeight = 25 + rowHeight + gstRowHeight + 43;
      ensure(tableHeight + 14);
      const tableY = doc.y, xs = [left + 12, left + 335, left + 415], ws = [305, 62, 92];
      doc.roundedRect(left, tableY, width, 25, 3).fill("#f2f4f8");
      ["Description", "Persons", "Amount"].forEach((label, i) => text(label, xs[i], tableY + 7, 8, muted, { width: ws[i], align: i ? "right" : "left" }));
      [invoice.description, invoice.totalPerson, invoiceMoney(invoice.baseAmount ?? invoice.totalAmount)].forEach((value, i) => text(value, xs[i], tableY + 35, 9, ink, { width: ws[i], align: i ? "right" : "left", lineGap: 2 }));
      if (hasGst) {
        const gstY = tableY + 25 + rowHeight + 4;
        text(`GST @ ${invoice.gstPercent}%`, xs[0], gstY, 8, muted, { width: ws[0] });
        text("—", xs[1], gstY, 8, muted, { width: ws[1], align: "right" });
        text(invoiceMoney((invoice.gstPaise || 0) / 100), xs[2], gstY, 8, muted, { width: ws[2], align: "right" });
      }
      const totalY = tableY + 25 + rowHeight + gstRowHeight;
      rule(totalY); text("TOTAL AMOUNT", left + 245, totalY + 11, 9, muted, { width: 120 });
      text(invoiceMoney(invoice.totalAmount), left + 365, totalY + 8, 15, plum, { width: width - 377, align: "right" });
      doc.y = totalY + 49;
      ensure(180);
      const payY = doc.y;
      doc.roundedRect(left, payY, width, 171, 6).lineWidth(.7).strokeColor(lineColor).stroke();
      doc.image(paymentQr, left + 17, payY + 12, { fit: [135, 125], align: "center", valign: "center" });
      text("SCAN & PAY", left + 12, payY + 145, 8.5, plum, { width: 145, align: "center" });
      doc.moveTo(left + 170, payY + 14).lineTo(left + 170, payY + 156).strokeColor(lineColor).stroke();
      const bankX = left + 187, bankWidth = width - 202;
      text("BANK ACCOUNT DETAILS", bankX, payY + 14, 9, plum, { width: bankWidth });
      let bankY = payY + 39;
      for (const [key, label] of Object.entries(invoiceBankLabelsForBrand(invoice.logoKey, bank))) {
        doc.font("Invoice").fontSize(8);
        const valueHeight = Math.max(14, doc.heightOfString(bank[key], { width: bankWidth - 77 }));
        text(`${label}:`, bankX, bankY, 8, muted, { width: 73 });
        text(bank[key], bankX + 77, bankY, 8, ink, { width: bankWidth - 77 });
        bankY += valueHeight + 3;
      }
      doc.y = payY + 187;
      if (invoice.notes) {
        ensure(38); text("NOTES", left, doc.y, 8, plum, { width }); doc.y += 4;
        for (const [index, note] of invoiceNotesForBrand(invoice.notes, invoice.logoKey).split("\n").filter(Boolean).entries()) {
          ensure(24); text(`${index + 1}. ${note}`, left, doc.y, 7.5, muted, { width, lineGap: 1.5 }); doc.y += 3;
        }
      }
      ensure(100);
      const signatureY = doc.y + 4;
      doc.image(stamp, right - 215, signatureY, { fit: [205, 72], align: "center", valign: "center" });
      rule(signatureY + 74, right - 215, right - 10, gold);
      text("Authorized Signature / Company Stamp", right - 225, signatureY + 80, 7.5, muted, { width: 225, align: "center" });
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(i); doc.page.margins.bottom = 0;
        text(`${i + 1} / ${range.count}`, right - 45, 824, 7.5, muted, { width: 45, align: "right", lineBreak: false });
      }
      doc.end();
    } catch (error) { reject(error); doc.end(); }
  });
}

function trimInvoicePdfCache() {
  let bytes = 0;
  for (const value of invoicePdfCache.values()) if (Buffer.isBuffer(value)) bytes += value.length;
  while (invoicePdfCache.size > maxCachedInvoicePdfs || bytes > maxCachedInvoicePdfBytes) {
    const [key, value] = invoicePdfCache.entries().next().value;
    invoicePdfCache.delete(key);
    if (Buffer.isBuffer(value)) bytes -= value.length;
  }
}

export async function invoicePdf(invoice) {
  if (!invoice?._id || !Number.isInteger(invoice.version)) return renderInvoicePdf(invoice);
  const key = `${invoice._id}:${invoice.version}:${invoice.updatedAt ?? ""}`;
  const cached = invoicePdfCache.get(key);
  if (cached) {
    invoicePdfCache.delete(key);
    invoicePdfCache.set(key, cached);
    return cached;
  }

  const pending = renderInvoicePdf(invoice);
  invoicePdfCache.set(key, pending);
  trimInvoicePdfCache();
  try {
    const bytes = await pending;
    if (invoicePdfCache.get(key) === pending) {
      if (bytes.length > maxCachedInvoicePdfBytes) invoicePdfCache.delete(key);
      else {
        invoicePdfCache.set(key, bytes);
        trimInvoicePdfCache();
      }
    }
    return bytes;
  } catch (error) {
    if (invoicePdfCache.get(key) === pending) invoicePdfCache.delete(key);
    throw error;
  }
}
