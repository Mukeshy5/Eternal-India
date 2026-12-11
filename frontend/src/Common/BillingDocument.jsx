import { voucherCompany as company, voucherOffice, mealPlanLabel, voucherNotePoints, voucherWebsite } from "../../../shared/voucherBilling.js";
import { date } from "./voucherClient";
import eternalIndiaStamp from "../assets/Stamp and Signature/Eternal India Stamp .png";
import joyVacationStamp from "../assets/Stamp and Signature/Joy Vacation Stamp.png";
import eternalIndiaLogo from "../assets/logo.webp";
import joyVacationLogo from "../assets/bill logo/Joy Vacation logo.png";
import "./BillingDocument.css";
export default function BillingDocument({ voucher: v }) {
  const office = voucherOffice(v), phone = v.companyPhones?.filter(Boolean).join(" / ") || v.companyPhone || company.phone;
  const logo = v.logoKey === "joy_vacation" ? joyVacationLogo : eternalIndiaLogo;
  const logoLabel = v.logoKey === "joy_vacation" ? "Joy Vacation" : "Eternal India";
  const stamp = v.logoKey === "joy_vacation" ? joyVacationStamp : eternalIndiaStamp, website = voucherWebsite(v.logoKey);
  const notes = voucherNotePoints(v.notes);
  return <article className="billing-document" aria-label={`Voucher ${v.invoiceNumber}`}>
    <img className="billing-document-watermark" src={logo} alt="" aria-hidden="true" />
    <header className="billing-document-brand">
      <img src={logo} alt={`${logoLabel} logo`} />
      <p className="billing-document-subtitle">{company.subtitle}</p>{office.name !== company.name && <p className="billing-document-office">{office.name}</p>}<p>{office.address}</p><p>{phone} <span> | </span> {website}</p>
      <p className="billing-document-gst"><b>GST No.</b> {v.gst.gstNumber}</p>
    </header>
    <dl className="billing-document-meta">
      <div><dt>Invoice number</dt><dd>#{v.invoiceNumber}</dd></div>
      <div><dt>Voucher date</dt><dd>{date(v.voucherDate)}</dd></div>
      <div><dt>Booking status</dt><dd><span className={`billing-status billing-status-${v.status}`}>{v.status}</span></dd></div>
    </dl>
    <section className="billing-document-hotel" aria-label="Hotel details"><p>HOTEL / ACCOMMODATION</p><h2>{v.hotel.name}</h2><p>{v.hotel.address}</p></section>
    <dl className="billing-document-facts">{[
      ["Guest name", v.guestName],
      ["Check-in date", date(v.checkInDate)], ["Check-out date", date(v.checkOutDate)],
      ["Meal plan", mealPlanLabel(v.mealPlan)],
      ["Arrival", `${date(v.arrivalDate)} · ${v.arrivalPlace}`], ["Departure", `${date(v.departureDate)} · ${v.departurePlace}`],
    ].map(([label, value]) => <div key={label} className={label === "Guest name" ? "billing-document-guest" : label === "Meal plan" ? "billing-document-meal" : undefined}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <section className="billing-requirement"><h4>Your requirement</h4><p>{v.requirement}</p></section>
    {notes.length > 0 && <section className="billing-requirement"><h4>Notes</h4><ol className="billing-note-points">{notes.map((note, index) => <li key={index}>{note}</li>)}</ol></section>}
    <div className="billing-signature"><img src={stamp} alt={`${logoLabel} stamp and signature`} /><span>Authorized Signatory</span></div><p className="billing-document-note">{company.note}</p>
    <footer><p><b>Address:</b> {office.address}</p><p><b>Phone:</b> {phone} <span> | </span> <b>Website:</b> {website}</p></footer>
  </article>;
}
