import logo from "../../assets/logo.webp";
import joyVacationLogo from "../../assets/bill logo/Joy Vacation logo.png";
import paymentQr from "../../assets/paymentpng/payment-QR.png";
import joyVacationQr from "../../assets/QR/Joyvacation QR.jpeg";
import eternalIndiaStamp from "../../assets/Stamp and Signature/Eternal India Stamp .png";
import joyVacationStamp from "../../assets/Stamp and Signature/Joy Vacation Stamp.png";
import { invoiceBank, joyVacationBank, invoiceBankLabelsForBrand, invoiceBrandName, invoiceMoney, invoiceDateLabel, invoiceNotesForBrand, invoiceWebsite } from "../../../../shared/invoices.js";
import { permanentCompanyPhone } from "../../../../shared/companyContacts.js";

export default function InvoiceTemplate({ invoice, draft = false }) {
  const isJoyVacation = invoice.logoKey === "joy_vacation";
  const bank = isJoyVacation
    ? {
      ...joyVacationBank,
      ...(invoice.companyBankDetails?.branch ? { branch: invoice.companyBankDetails.branch } : {}),
      ...(invoice.companyBankDetails?.gstin ? { gstin: invoice.companyBankDetails.gstin } : {}),
    }
    : invoice.companyBankDetails || invoiceBank;
  const paymentQrAsset = isJoyVacation ? joyVacationQr : paymentQr;
  const logoAsset = invoice.logoKey === "joy_vacation" ? joyVacationLogo : logo;
  const logoLabel = invoiceBrandName(invoice.logoKey), stamp = invoice.logoKey === "joy_vacation" ? joyVacationStamp : eternalIndiaStamp;
  const website = invoiceWebsite(invoice.logoKey);
  const headerAddress = invoice.companyAddress || (draft ? "Printout top address *" : "");
  const companyPhone = invoice.companyPhones?.filter(Boolean).join(" / ") || invoice.companyPhone || permanentCompanyPhone;
  const hasGst = invoice.gstPercent !== undefined && invoice.gstPercent !== null && invoice.gstPercent !== "";
  return <article className="invoice-document" aria-label="Invoice document">
    <img className="invoice-document-watermark" src={logoAsset} alt="" aria-hidden="true" />
    <header className="invoice-letterhead">
      <img src={logoAsset} alt={`${logoLabel} logo`} />
      <div>
        {invoice.invoiceType === "tax_invoice" && <h2>TAX INVOICE</h2>}
        {headerAddress && <span className="invoice-company-address">{headerAddress}</span>}
        <span className="invoice-company-address">Contact: {companyPhone}</span>
        {invoice.invoiceNumber && <strong>{invoice.invoiceNumber}</strong>}
        <span>{invoiceDateLabel(invoice.invoiceDate)}</span>
      </div>
    </header>
    <p className="invoice-company"><span className="invoice-company-website">{website}</span></p>
    <section className="invoice-recipient"><h3>To:</h3><strong>{invoice.clientName || "Client name"}</strong>{invoice.agentName && <p className="invoice-agent-name"><b>Agent Name:</b> {invoice.agentName}</p>}{invoice.recipientDetails && <p>{invoice.recipientDetails}</p>}</section>
    <div className="invoice-document-table"><table><thead><tr><th>Description</th><th>Persons</th><th>Amount</th></tr></thead><tbody>
      <tr><td>{invoice.description || "Travel / Tour Services"}</td><td>{invoice.totalPerson || "—"}</td><td>{invoiceMoney(invoice.baseAmount ?? invoice.totalAmount)}</td></tr>
      {hasGst && <tr className="invoice-gst-row"><td>GST @ {invoice.gstPercent}%</td><td>—</td><td>{invoiceMoney((invoice.gstPaise ?? 0) / 100)}</td></tr>}
    </tbody></table></div>
    <div className="invoice-total"><span>Total amount</span><strong>{invoiceMoney(invoice.totalAmount)}</strong></div>
    <section className="invoice-payment"><div className="invoice-qr"><img src={paymentQrAsset} alt={`${logoLabel} payment QR code`} /><strong>SCAN &amp; PAY</strong></div><div className="invoice-bank"><h3>BANK ACCOUNT DETAILS</h3><dl>{Object.entries(invoiceBankLabelsForBrand(invoice.logoKey, bank)).map(([key, label]) => <div key={key}><dt>{label}:</dt><dd>{bank[key]}</dd></div>)}</dl></div></section>
    {invoice.notes && <section className="invoice-notes"><h3>Notes</h3><ol>{invoiceNotesForBrand(invoice.notes, invoice.logoKey).split("\n").filter(Boolean).map((note, index) => <li key={index}>{note}</li>)}</ol></section>}
    <div className="invoice-signature"><div><img src={stamp} alt={`${logoLabel} stamp and signature`} /></div><small>Authorized Signature / Company Stamp</small></div>
    <footer><strong>{invoiceBrandName(invoice.logoKey).toUpperCase()}</strong><span>Contact: {companyPhone}</span><span>{website}</span><span>Thank you for choosing {invoiceBrandName(invoice.logoKey)}!</span></footer>
  </article>;
}
