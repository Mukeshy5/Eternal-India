import logo from "../../assets/logo.webp";
import joyVacationLogo from "../../assets/bill logo/Joy Vacation logo.png";
import paymentQr from "../../assets/paymentpng/payment-QR.png";
import eternalIndiaStamp from "../../assets/Stamp and Signature/Eternal India Stamp .png";
import joyVacationStamp from "../../assets/Stamp and Signature/Joy Vacation Stamp.png";
import { bankLabels, invoiceBank, invoiceBrandName, invoiceMoney, invoiceDateLabel, invoiceNotesForBrand, invoiceWebsite } from "../../../../shared/invoices.js";

export default function InvoiceTemplate({ invoice }) {
  const bank = invoice.companyBankDetails || invoiceBank;
  const logoAsset = invoice.logoKey === "joy_vacation" ? joyVacationLogo : logo;
  const logoLabel = invoiceBrandName(invoice.logoKey), stamp = invoice.logoKey === "joy_vacation" ? joyVacationStamp : eternalIndiaStamp;
  const website = invoiceWebsite(invoice.logoKey);
  return <article className="invoice-document" aria-label="Invoice document">
    <img className="invoice-document-watermark" src={logoAsset} alt="" aria-hidden="true" />
    <header className="invoice-letterhead"><img src={logoAsset} alt={`${logoLabel} logo`} /><div><h2>{invoice.invoiceType === "tax_invoice" ? "TAX INVOICE" : "INVOICE"}</h2><strong>{invoice.invoiceNumber || "Assigned on save"}</strong><span>{invoiceDateLabel(invoice.invoiceDate)}</span></div></header>
    <p className="invoice-company">{invoice.companyAddress && <span className="invoice-company-address">{invoice.companyAddress}</span>}<span className="invoice-company-website">{website}</span></p>
    <section className="invoice-recipient"><h3>To:</h3><strong>{invoice.clientName || "Client name"}</strong>{invoice.recipientDetails && <p>{invoice.recipientDetails}</p>}</section>
    <div className="invoice-document-table"><table><thead><tr><th>Description</th><th>Persons</th><th>Amount</th></tr></thead><tbody><tr><td>{invoice.description || "Travel / Tour Services"}</td><td>{invoice.totalPerson || "—"}</td><td>{invoiceMoney(invoice.totalAmount)}</td></tr></tbody></table></div>
    <div className="invoice-total"><span>Total amount</span><strong>{invoiceMoney(invoice.totalAmount)}</strong></div>
    <section className="invoice-payment"><div className="invoice-qr"><img src={paymentQr} alt="Original Eternal India payment QR code" /><strong>SCAN &amp; PAY</strong></div><div className="invoice-bank"><h3>BANK ACCOUNT DETAILS</h3><dl>{Object.entries(bankLabels).map(([key, label]) => <div key={key}><dt>{label}:</dt><dd>{bank[key]}</dd></div>)}</dl></div></section>
    {invoice.notes && <section className="invoice-notes"><h3>Notes</h3><ol>{invoiceNotesForBrand(invoice.notes, invoice.logoKey).split("\n").filter(Boolean).map((note, index) => <li key={index}>{note}</li>)}</ol></section>}
    <div className="invoice-signature"><div><img src={stamp} alt={`${logoLabel} stamp and signature`} /></div><small>Authorized Signature / Company Stamp</small></div>
    <footer><strong>{invoiceBrandName(invoice.logoKey).toUpperCase()}</strong><span>Thank you for choosing {invoiceBrandName(invoice.logoKey)}!</span><span>{website}</span></footer>
  </article>;
}
