import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { calculateInvoice, invoiceBank, joyVacationBank, invoiceLogoOptions, invoiceNotes, invoiceNumberMaxLength, invoiceToday, invoiceMoney } from "../../../../shared/invoices.js";
import { usePanelNavigationGuard } from "../panel/PanelNavigationContext";
import InvoiceTemplate from "./InvoiceTemplate";
import { companyContactSlots, permanentCompanyPhone } from "../../../../shared/companyContacts.js";
import CompanyContactFields from "../CompanyContactFields";

export default function InvoiceForm({ invoice, busy, errors, onSave, onCancel, apiBase = "/admin", onUnauthorized }) {
  const [initial] = useState(() => ({
    invoiceNumber: invoice?.invoiceNumber || "",
    invoiceType: invoice?.invoiceType || "invoice",
    invoiceDate: invoice?.invoiceDate || invoiceToday(),
    clientName: invoice?.clientName || "",
    agentName: invoice?.agentName || "",
    totalPerson: String(invoice?.totalPerson || ""),
    baseAmount: String(invoice?.baseAmount ?? invoice?.totalAmount ?? ""),
    addGst: invoice?.gstPercent !== undefined && invoice?.gstPercent !== null,
    gstPercent: invoice?.gstPercent == null ? "" : String(invoice.gstPercent),
    headerAddressId: invoice?.headerAddressId || "",
    branchAddressId: invoice?.branchAddressId || "",
    gstId: invoice?.gstId || "",
    companyContactIds: invoice ? companyContactSlots(invoice.companyContactIds, invoice.companyContactId) : null,
    recipientDetails: invoice?.recipientDetails || "",
    description: invoice?.description || "Travel / Tour Services",
    notes: invoice?.notes ?? invoiceNotes,
    logoKey: invoice?.logoKey || "eternal_india",
  }));
  const [form, setForm] = useState(initial), [attempted, setAttempted] = useState(false);
  const [options, setOptions] = useState(null), [optionsError, setOptionsError] = useState(""), [loadingOptions, setLoadingOptions] = useState(true);
  const [requestId] = useState(() => crypto.randomUUID()), heading = useRef(null);
  const companyContactIds = form.companyContactIds ?? companyContactSlots(options?.defaultCompanyContactIds);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  usePanelNavigationGuard(dirty, busy);
  const basePrice = calculateInvoice(form.totalPerson, form.baseAmount);
  const price = form.addGst ? calculateInvoice(form.totalPerson, form.baseAmount, form.gstPercent) : basePrice;
  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  function updateCompanyContact(index, value) {
    setForm((current) => {
      const selected = [...(current.companyContactIds ?? companyContactIds)];
      selected[index] = value;
      return { ...current, companyContactIds: selected };
    });
  }
  useEffect(() => {
    const controller = new AbortController();
    const loadState = { loading: false, reload: false };
    async function loadOptions() {
      if (loadState.loading) { loadState.reload = true; return; }
      loadState.loading = true;
      setLoadingOptions(true);
      try {
        do {
          loadState.reload = false;
          const [result, contactOptions] = await Promise.all([
            api(`${apiBase}/vouchers/options`, { signal: controller.signal }),
            api(`${apiBase}/invoices/options`, { signal: controller.signal }),
          ]);
          if (!controller.signal.aborted) {
            setOptions({ officeAddresses: result.officeAddresses, gstRates: result.gstRates, ...contactOptions });
            setOptionsError("");
          }
        } while (loadState.reload && !controller.signal.aborted);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setOptionsError(failure.message);
          if (failure.status === 401) onUnauthorized?.(failure.message);
        }
      } finally {
        loadState.loading = false;
        if (!controller.signal.aborted) setLoadingOptions(false);
      }
    }
    const onRefresh = () => { if (!document.hidden) void loadOptions(); };
    void loadOptions();
    const timer = window.setInterval(onRefresh, 30000);
    window.addEventListener("focus", onRefresh);
    window.addEventListener("online", onRefresh);
    window.addEventListener("journey-voucher-options-changed", onRefresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("online", onRefresh);
      window.removeEventListener("journey-voucher-options-changed", onRefresh);
    };
  }, [apiBase, onUnauthorized]);
  function cancel() { if (!busy && (!dirty || window.confirm("Discard unsaved invoice changes?"))) onCancel(); }
  function submit(event) {
    event.preventDefault();
    setAttempted(true);
    const legacyBankSnapshot = invoice && invoice.logoKey === "eternal_india" && form.logoKey === "eternal_india" && !invoice.branchAddressId && !invoice.gstId;
    const bankSelectionValid = form.logoKey === "joy_vacation" ? !!form.branchAddressId : legacyBankSnapshot && !form.branchAddressId && !form.gstId || form.branchAddressId && form.gstId;
    const legacyHeaderAddress = invoice && !invoice.headerAddressId;
    const headerSelectionValid = legacyHeaderAddress && !form.headerAddressId || form.headerAddressId;
    const { addGst, ...invoiceFields } = form;
    if (price && bankSelectionValid && headerSelectionValid) {
      if (!form.companyContactIds) setForm((current) => ({ ...current, companyContactIds }));
      onSave({ ...invoiceFields, companyContactIds, companyContactId: companyContactIds[0], gstPercent: addGst ? form.gstPercent : null, ...price, ...(invoice ? { version: invoice.version } : { requestId }) });
    } else heading.current?.focus();
  }
  const field = (name, label, props = {}, multiline = false) => <label className={`invoice-field ${multiline ? "invoice-field-wide" : ""}`} key={name}><span>{label}</span>{multiline ? <textarea name={name} value={form[name]} onChange={change} rows={name === "notes" ? 7 : 3} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `invoice-error-${name}` : undefined} {...props} /> : <input name={name} value={form[name]} onChange={change} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `invoice-error-${name}` : undefined} {...props} />}{errors[name] && <small id={`invoice-error-${name}`} role="alert">{errors[name]}</small>}</label>;
  const officeAddresses = options?.officeAddresses || [], gstRates = options?.gstRates || [];
  const selectedHeaderAddress = officeAddresses.find((item) => item._id === form.headerAddressId);
  const previewHeaderAddress = selectedHeaderAddress?.address || (form.headerAddressId === initial.headerAddressId ? invoice?.companyAddress : "");
  const selectedAddress = officeAddresses.find((item) => item._id === form.branchAddressId);
  const selectedGst = gstRates.find((item) => item._id === form.gstId);
  const previewCompanyPhones = companyContactIds.map((contactId, index) => {
    if (!contactId) return "";
    const selected = options?.contacts.find((item) => item._id === contactId);
    if (selected) return selected.phone;
    if (invoice?.companyContactIds?.[index] === contactId && invoice.companyPhones?.[index]) return invoice.companyPhones[index];
    if (invoice?.companyContactId === contactId && invoice.companyPhone) return invoice.companyPhone;
    return contactId === "permanent" ? permanentCompanyPhone : "";
  }).filter(Boolean);
  const previewCompanyPhone = previewCompanyPhones.join(" / ") || permanentCompanyPhone;
  const isJoyVacation = form.logoKey === "joy_vacation";
  const previewBank = isJoyVacation ? {
    ...joyVacationBank,
    ...(selectedAddress ? { branch: selectedAddress.address } : {}),
    gstin: selectedGst?.gstNumber || (form.gstId && form.gstId === invoice?.gstId ? invoice?.companyBankDetails?.gstin : "") || "",
  } : {
    ...(invoice?.logoKey !== "joy_vacation" ? invoice?.companyBankDetails || invoiceBank : invoiceBank),
    ...(selectedAddress ? { branch: selectedAddress.address } : {}),
    ...(selectedGst?.gstNumber ? { gstin: selectedGst.gstNumber } : {}),
  };
  const legacyBankSnapshot = invoice && invoice.logoKey === "eternal_india" && form.logoKey === "eternal_india" && !invoice.branchAddressId && !invoice.gstId;
  return <div className="invoice-edit-layout"><form className="invoice-form invoice-card" onSubmit={submit}>
    <header><div><span className="invoice-eyebrow">{invoice ? invoice.invoiceNumber : "NEW INVOICE"}</span><h2 ref={heading} tabIndex={-1}>{invoice ? "Edit invoice" : "Invoice details"}</h2></div></header>
    <fieldset disabled={busy}><div className="invoice-form-grid">
      {field("invoiceNumber", invoice ? "Invoice number" : "Invoice number *", { required: !invoice, readOnly: !!invoice, maxLength: invoiceNumberMaxLength })}
      {field("invoiceDate", "Invoice date *", { type: "date", required: true, min: "1900-01-01", max: "2199-12-31" })}
      <label className="invoice-field"><span>Document logo *</span><select name="logoKey" value={form.logoKey} onChange={change} aria-invalid={!!errors.logoKey}>{invoiceLogoOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>{errors.logoKey && <small role="alert">{errors.logoKey}</small>}</label>
      {field("clientName", "Client name *", { required: true, maxLength: 160, autoComplete: "name", placeholder: "Full client name" })}
      {field("agentName", "Agent name", { maxLength: 160, placeholder: "Travel agent name" })}
      {field("totalPerson", "Total person *", { type: "number", required: true, min: 1, max: 999999, step: 1, inputMode: "numeric", placeholder: "4" })}
      {field("baseAmount", "Base amount (INR) *", { type: "number", required: true, min: .01, max: 9999999999.99, step: .01, inputMode: "decimal", placeholder: "60000.00" })}
      <label className="invoice-gst-toggle invoice-field-wide"><input type="checkbox" checked={form.addGst} onChange={(event) => setForm((current) => ({ ...current, addGst: event.target.checked, gstPercent: event.target.checked ? current.gstPercent : "" }))} /><span>Add GST percentage</span></label>
      {form.addGst && field("gstPercent", "GST percentage (%) *", { type: "number", required: true, min: 0, max: 100, step: .01, inputMode: "decimal", placeholder: "18.00" })}
      <label className="invoice-field invoice-field-wide"><span>Printout top address *</span><select name="headerAddressId" required={!(invoice && !invoice.headerAddressId)} value={form.headerAddressId} onChange={change} aria-invalid={!!errors.headerAddressId}><option value="">Select address for the top of printout</option>{officeAddresses.map((item) => <option key={item._id} value={item._id}>{item.address}</option>)}{invoice?.headerAddressId && !officeAddresses.some((item) => item._id === invoice.headerAddressId) && <option value={invoice.headerAddressId}>{invoice.companyAddress} (saved snapshot)</option>}</select>{errors.headerAddressId && <small role="alert">{errors.headerAddressId}</small>}{selectedHeaderAddress && <p className="invoice-info"><b>Top address live preview:</b> {selectedHeaderAddress.address}</p>}</label>
      <label className="invoice-field"><span>Branch address *</span><select name="branchAddressId" required={isJoyVacation || !legacyBankSnapshot} value={form.branchAddressId} onChange={change} aria-invalid={!!errors.branchAddressId}><option value="">Select saved office address</option>{officeAddresses.map((item) => <option key={item._id} value={item._id}>{item.address}</option>)}{invoice?.branchAddressId && !officeAddresses.some((item) => item._id === invoice.branchAddressId) && <option value={invoice.branchAddressId}>{invoice.companyBankDetails.branch} (saved snapshot)</option>}</select>{errors.branchAddressId && <small role="alert">{errors.branchAddressId}</small>}</label>
      <label className="invoice-field"><span>GST number {isJoyVacation ? "(optional)" : "*"}</span><select name="gstId" required={!isJoyVacation && !legacyBankSnapshot} value={form.gstId} onChange={change} aria-invalid={!!errors.gstId}><option value="">Select company GST number</option>{gstRates.map((item) => <option key={item._id} value={item._id} disabled={!item.gstNumber}>{item.gstNumber || "GST number not configured"}</option>)}{invoice?.gstId && !gstRates.some((item) => item._id === invoice.gstId) && <option value={invoice.gstId}>{invoice.companyBankDetails.gstin} (saved snapshot)</option>}</select>{errors.gstId && <small role="alert">{errors.gstId}</small>}</label>
      <CompanyContactFields
        className="invoice-field"
        companyContactIds={companyContactIds}
        contacts={options?.contacts || []}
        savedPhones={invoice?.companyPhones || [invoice?.companyPhone]}
        error={errors.companyContactIds || errors.companyContactId}
        onChange={updateCompanyContact}
      />
      {field("recipientDetails", "To: billing address / recipient details", { maxLength: 4000, placeholder: "Address, contact details or billing instructions" }, true)}
      {field("description", "Description / particulars *", { required: true, maxLength: 300 }, true)}
    </div>
    {loadingOptions && <p className="invoice-info" role="status">Loading office addresses, GST numbers and contact numbers…</p>}
    {optionsError && <p className="invoice-error" role="alert">{optionsError} <button type="button" onClick={() => window.dispatchEvent(new window.Event("journey-voucher-options-changed"))}>Retry loading selections</button></p>}
    {options && (!officeAddresses.length || !isJoyVacation && !gstRates.some((item) => item.gstNumber)) && <p className="invoice-info">{!officeAddresses.length ? "Add an office address in Address Add. " : ""}{!isJoyVacation && !gstRates.some((item) => item.gstNumber) ? "Add a valid GST number in Add GST." : ""}</p>}
    <div className="invoice-calculation">
      <div className="invoice-calculation-row"><span>Base amount</span><strong>{invoiceMoney(price?.baseAmount ?? price?.totalAmount ?? form.baseAmount)}</strong></div>
      {form.addGst && <div className="invoice-calculation-row"><span>GST {form.gstPercent ? `@ ${form.gstPercent}%` : ""}</span><strong>{price ? invoiceMoney(price.gstPaise / 100) : "—"}</strong></div>}
      <div className="invoice-calculation-total"><span>Final invoice amount</span><output aria-live="polite" aria-label="Final invoice amount">{invoiceMoney(price?.totalAmount)}</output></div>
    </div>
    {attempted && !basePrice && <p className="invoice-error" role="alert">Enter a positive whole number of persons and a base amount from INR 0.01 to INR 9,999,999,999.99 with up to two decimal places.</p>}
    {attempted && form.addGst && basePrice && !price && <p className="invoice-error" role="alert">Enter a GST percentage from 0 to 100 with up to two decimal places.</p>}
    {attempted && !form.headerAddressId && !(invoice && !invoice.headerAddressId) && <p className="invoice-error" role="alert">Select an invoice address to show at the top of the printout.</p>}
    {attempted && !form.branchAddressId && (isJoyVacation || !legacyBankSnapshot) && <p className="invoice-error" role="alert">Select a saved office address for the Branch details.</p>}
    {attempted && !isJoyVacation && !form.gstId && !legacyBankSnapshot && <p className="invoice-error" role="alert">Select a saved GST number.</p>}
    {field("notes", "Invoice notes (one per line)", { maxLength: 6000 }, true)}
    <div className="invoice-actions"><button className="invoice-primary" type="submit" disabled={loadingOptions || !!optionsError}>{busy ? "Saving…" : invoice ? "Save invoice changes" : "Save invoice"}</button><button type="button" onClick={cancel}>Cancel</button></div></fieldset>
  </form><aside className="invoice-draft"><div className="invoice-preview-caption"><strong>Live preview</strong><span>PDF and print use the saved invoice</span></div><InvoiceTemplate draft invoice={{ ...form, ...price, companyAddress: previewHeaderAddress, companyPhones: previewCompanyPhones, companyPhone: previewCompanyPhone, companyBankDetails: previewBank, invoiceNumber: form.invoiceNumber.trim(), totalAmount: price?.totalAmount || 0 }} /></aside></div>;
}
