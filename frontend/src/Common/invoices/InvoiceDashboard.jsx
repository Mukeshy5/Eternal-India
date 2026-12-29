import { useCallback, useEffect, useRef, useState } from "react";
import { api, deleteBusinessRecord } from "../api";
import { voucherFile, downloadVoucherFile } from "../voucherClient";
import VoucherPdfPreview from "../VoucherPdfPreview";
import { invoiceMoney, invoiceDateLabel, invoicePdfFilename, invoiceWordFilename, invoiceBrandName, invoiceBankForBrand, invoiceBankLabelsForBrand, invoiceNotesForBrand, invoiceWebsite } from "../../../../shared/invoices.js";
import InvoiceForm from "./InvoiceForm";
import InvoiceTemplate from "./InvoiceTemplate";
import "../JourneyBilling.css";
import "./Invoices.css";
import { wordDocumentBlob, whatsappShareUrl } from "../billingDocumentExport";

const defaults = {
  search: "",
  date: "",
  from: "",
  to: "",
  month: "",
  year: "",
  sort: "latest",
  page: 1,
  pageSize: 20,
};
export default function InvoiceDashboard({
  apiBase = "/admin",
  onUnauthorized,
}) {
  const [filters, setFilters] = useState(defaults),
    [search, setSearch] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [data, setData] = useState(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [deletingId, setDeletingId] = useState(null),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [errors, setErrors] = useState({}),
    [editor, setEditor] = useState(null),
    [selected, setSelected] = useState(null),
    [preview, setPreview] = useState(null);
  const printRequested = useRef(false);
  const active = useRef(true),
    lock = useRef(false),
    controller = useRef(null),
    listRequest = useRef(null),
    onAuth = useRef(onUnauthorized);
  useEffect(() => {
    onAuth.current = onUnauthorized;
  }, [onUnauthorized]);
  const query = new URLSearchParams(
      Object.entries({ ...filters, view: "register" }).filter(([, value]) => value !== ""),
    ).toString(),
    path = `${apiBase}/invoices`;
  const fail = useCallback((failure) => {
    setError(failure.message);
    setErrors(failure.errors || {});
    if (failure.status === 401) onAuth.current?.(failure.message);
  }, []);
  function printDocument() {
    if (typeof window.print !== "function") {
      setError("Printing is not supported in this browser.");
      return;
    }
    window.print();
  }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(
      () =>
        setFilters((old) =>
          old.search === search.trim()
            ? old
            : { ...old, search: search.trim(), page: 1 },
        ),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const abort = new AbortController();
    listRequest.current = abort;
    setLoading(true);
    api(`${path}?${query}`, { signal: abort.signal })
      .then((result) => {
        if (!abort.signal.aborted) {
          setData({ ...result, key: query });
          setError("");
        }
      })
      .catch((failure) => {
        if (!abort.signal.aborted) fail(failure);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [path, query, refresh, fail]);
  useEffect(() => {
    let pending;
    const update = () => {
      if (pending !== undefined) return;
      pending = window.setTimeout(() => {
        pending = undefined;
        setRefresh((value) => value + 1);
      }, 150);
    };
    const visible = () => {
      if (!document.hidden) update();
    };
    window.addEventListener("invoices-changed", update);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(visible, 30000);
    return () => {
      window.removeEventListener("invoices-changed", update);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
      window.clearTimeout(pending);
    };
  }, []);
  const selectedId = selected?._id;
  useEffect(() => {
    if (!selectedId || editor) return;
    const abort = new AbortController();
    api(`${path}/${selectedId}`, { signal: abort.signal })
      .then(({ invoice }) => {
        if (!abort.signal.aborted) setSelected(invoice);
      })
      .catch((failure) => {
        if (!abort.signal.aborted) {
          if (failure.status === 404) setSelected(null);
          fail(failure);
        }
      });
    return () => abort.abort();
  }, [path, selectedId, editor, refresh, fail]);
  useEffect(() => {
      if (printRequested.current && selected) {
        printRequested.current = false;
        printDocument();
      }
  }, [selected]);
  async function perform(work, deleting = null) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setDeletingId(deleting);
    setError("");
    setErrors({});
    setSuccess("");
    const abort = new AbortController();
    controller.current = abort;
    try {
      await work(abort.signal);
    } catch (failure) {
      if (active.current && !abort.signal.aborted) fail(failure);
    } finally {
      lock.current = false;
      if (active.current) {
        setBusy(false);
        setDeletingId(null);
      }
    }
  }
  const changed = () =>
    window.dispatchEvent(new window.Event("invoices-changed"));
  function save(body) {
    void perform(async (signal) => {
      const result = await api(editor?._id ? `${path}/${editor._id}` : path, {
        method: editor?._id ? "PUT" : "POST",
        body: JSON.stringify(body),
        signal,
      });
      if (!active.current) return;
      setSelected(result.invoice);
      setEditor(null);
      setSuccess(
        editor?._id
          ? "Invoice updated successfully."
          : "Invoice saved successfully.",
      );
      changed();
    });
  }
  function open(invoice, edit = false) {
    void perform(async (signal) => {
      const result = await api(`${path}/${invoice._id}`, { signal });
      if (active.current) {
        setSelected(result.invoice);
        setEditor(edit ? result.invoice : null);
      }
    });
  }
  function remove(invoice) {
    if (lock.current) return;
    if (
      !window.confirm(
        `Permanently delete invoice ${invoice.invoiceNumber} for ${invoice.clientName}? This cannot be undone.`,
      )
    )
      return;
    void perform(async (signal) => {
      await deleteBusinessRecord(`${path}/${invoice._id}?version=${invoice.version}`, signal);
      if (active.current) {
        listRequest.current?.abort();
        setData((current) => current && {
          ...current,
          invoices: current.invoices.filter((item) => item._id !== invoice._id),
        });
        setSelected(null);
        setSuccess("Invoice deleted successfully.");
        changed();
      }
    }, invoice._id);
  }
  function pdf(invoice, action) {
    void perform(async (signal) => {
      const blob = await voucherFile(`${path}/${invoice._id}/pdf`, signal);
      if (!active.current) return;
      if (action === "download")
        downloadVoucherFile(blob, invoicePdfFilename(invoice.invoiceNumber));
      else setPreview({ key: crypto.randomUUID(), blob, invoiceNumber: invoice.invoiceNumber });
    });
  }
  function word(invoice) {
    const bank = invoice.logoKey === "joy_vacation"
      ? { ...invoiceBankForBrand(invoice.logoKey), ...(invoice.companyBankDetails?.branch ? { branch: invoice.companyBankDetails.branch } : {}), ...(invoice.companyBankDetails?.gstin ? { gstin: invoice.companyBankDetails.gstin } : {}) }
      : invoice.companyBankDetails || invoiceBankForBrand(invoice.logoKey);
    const notes = invoiceNotesForBrand(invoice.notes, invoice.logoKey).split("\n").filter(Boolean);
    const rows = [
      ["Invoice number", invoice.invoiceNumber], ["Invoice date", invoiceDateLabel(invoice.invoiceDate)], ["Invoice type", invoice.invoiceType === "tax_invoice" ? "Tax invoice" : "Invoice"],
      ["Client", invoice.clientName], ["Agent", invoice.agentName || "—"], ["Recipient details", invoice.recipientDetails || "—"], ["Persons", invoice.totalPerson],
      ["Description", invoice.description], ["Base amount", invoiceMoney(invoice.baseAmount ?? invoice.totalAmount)],
      ...(invoice.gstPercent !== undefined && invoice.gstPercent !== null ? [[`GST @ ${invoice.gstPercent}%`, invoiceMoney((invoice.gstPaise ?? 0) / 100)]] : []),
      ["Total amount", invoiceMoney(invoice.totalAmount)],
    ];
    const companyRows = [["Company", invoiceBrandName(invoice.logoKey)], ["Address", invoice.companyAddress || "—"], ["Phone", invoice.companyPhones?.filter(Boolean).join(" / ") || invoice.companyPhone || ""], ["Website", invoiceWebsite(invoice.logoKey)]];
    const bankRows = Object.entries(invoiceBankLabelsForBrand(invoice.logoKey, bank)).map(([key, label]) => [label, bank[key] || "—"]);
    const blob = wordDocumentBlob(`${invoice.invoiceType === "tax_invoice" ? "Tax Invoice" : "Invoice"} ${invoice.invoiceNumber}`, [
      { heading: "Invoice details", rows },
      { heading: "Company details", rows: companyRows },
      { heading: "Payment / bank details", rows: bankRows },
      ...(notes.length ? [{ heading: "Notes", items: notes }] : []),
    ]);
    downloadVoucherFile(blob, invoiceWordFilename(invoice.invoiceNumber));
  }
  function invoiceWhatsAppMessage(invoice) {
    return `Hello ${invoice.clientName}, here are your ${invoice.invoiceType === "tax_invoice" ? "tax invoice" : "invoice"} details:\nInvoice: ${invoice.invoiceNumber}\nDate: ${invoiceDateLabel(invoice.invoiceDate)}\nAmount: ${invoiceMoney(invoice.totalAmount)}\n\nPlease attach the downloaded invoice document in WhatsApp if you would like to send the full document.`;
  }
  function printInvoice(invoice) {
    void perform(async (signal) => {
      const result = await api(`${path}/${invoice._id}`, { signal });
      if (!active.current || signal.aborted) return;
      printRequested.current = true;
      setSelected(result.invoice);
    });
  }
  const closePreview = useCallback(() => setPreview(null), []);
  const changeFilter = (event) =>
    setFilters((old) => ({
      ...old,
      [event.target.name]: event.target.value,
      page: 1,
    }));
  const currentData = data?.key === query ? data : null;
  const rows = currentData?.invoices ?? [],
    stats = data?.stats;
  function actions(invoice) {
    return (
      <div className="invoice-row-actions">
        <button type="button" disabled={busy} onClick={() => open(invoice)}>
          View
        </button>
        {invoice.canEdit !== false && (
          <button
            type="button"
            disabled={busy}
            onClick={() => open(invoice, true)}
          >
            Edit
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => pdf(invoice, "download")}
        >
          Download PDF
        </button>
        <button type="button" disabled={busy} onClick={() => word(invoice)}>
          Download Word
        </button>
        <a href={whatsappShareUrl(invoiceWhatsAppMessage(invoice))} target="_blank" rel="noopener noreferrer" aria-label={`Share invoice ${invoice.invoiceNumber} on WhatsApp`} aria-disabled={busy} tabIndex={busy ? -1 : undefined} onClick={(event) => { if (busy) event.preventDefault(); }}>
          WhatsApp
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={() => printInvoice(invoice)}
        >
          Print
        </button>
        {invoice.canEdit !== false && (
          <button
            type="button"
            className="invoice-danger"
            disabled={busy}
            onClick={() => remove(invoice)}
          >
            {deletingId === invoice._id ? "Deleting…" : "Delete"}
          </button>
        )}
      </div>
    );
  }
  return (
    <section className="invoice-workspace">
      <header className="invoice-heading">
        <div>
          <span className="invoice-eyebrow">ETERNAL INDIA · BILLING</span>
          <h1>Billing / Invoice</h1>
          <p>Create, manage and share professional invoices.</p>
        </div>
        {!editor && (
          <div className="invoice-actions">
            <button
              type="button"
              disabled={busy || loading}
              onClick={() => setRefresh((value) => value + 1)}
            >
              Refresh
            </button>
            <button
              type="button"
              className="invoice-primary"
              disabled={busy}
              onClick={() => {
                setEditor({});
                setSelected(null);
                setErrors({});
                setError("");
                setSuccess("");
              }}
            >
              + Create invoice
            </button>
          </div>
        )}
      </header>
      {error && (
        <p className="invoice-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="invoice-success" role="status">
          {success}
        </p>
      )}
      {editor ? (
        <InvoiceForm
          key={editor._id || "new"}
          invoice={editor._id ? editor : null}
          busy={busy}
          errors={errors}
          onSave={save}
          onCancel={() => {
            setEditor(null);
            setErrors({});
            setError("");
          }}
          apiBase={apiBase}
          onUnauthorized={onUnauthorized}
        />
      ) : selected ? (
        <section className="invoice-card invoice-detail">
          <header>
            <div>
              <h2>{selected.invoiceNumber}</h2>
              <p>
                Created by {selected.createdBy.name} · Updated by{" "}
                {selected.updatedBy.name} · Version {selected.version}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              Back to invoices
            </button>
          </header>
          {actions(selected)}
          <div className="invoice-actions invoice-detail-preview">
            <button
              type="button"
              disabled={busy}
              onClick={() => pdf(selected, "preview")}
            >
              PDF preview
            </button>
            {busy && <span role="status">{deletingId ? "Deleting invoice…" : "Preparing invoice…"}</span>}
          </div>
          <InvoiceTemplate invoice={selected} />
        </section>
      ) : (
        <>
          <div className="invoice-stats">
            {[
              ["Total invoices", stats?.total],
              [
                "Total invoice amount",
                stats ? invoiceMoney(stats.totalAmount) : undefined,
              ],
              ["Today's invoices", stats?.today],
              ["This month's invoices", stats?.month],
            ].map(([label, value]) => (
              <div className="invoice-card" key={label}>
                <span>{label}</span>
                <strong>{value ?? "—"}</strong>
                <small>All saved invoices · India time</small>
              </div>
            ))}
          </div>
          <section className="invoice-card invoice-history" aria-busy={loading}>
            <header>
              <div>
                <h2>Invoice register</h2>
                <p>
                  {currentData && `${currentData.total} matching invoice(s) · ${invoiceMoney(currentData.filteredAmount)}`}
                </p>
              </div>
              {busy && <span role="status">{deletingId ? "Deleting invoice…" : "Working…"}</span>}
            </header>
            <div className="invoice-filters">
              <label className="invoice-field invoice-search">
                <span>Search invoice number or client</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  maxLength={160}
                  placeholder="Search invoices…"
                />
              </label>
              <details>
                <summary>Date filters &amp; sorting</summary>
                <div className="invoice-filter-grid">
                  {[
                    ["date", "Invoice date", "date"],
                    ["from", "From", "date"],
                    ["to", "To", "date"],
                    ["month", "Month", "month"],
                    ["year", "Year", "number"],
                  ].map(([name, label, type]) => (
                    <label className="invoice-field" key={name}>
                      <span>{label}</span>
                      <input
                        name={name}
                        type={type}
                        value={filters[name]}
                        onChange={changeFilter}
                        {...(name === "year"
                          ? { min: 1900, max: 2199, step: 1 }
                          : {})}
                      />
                    </label>
                  ))}
                  <label className="invoice-field">
                    <span>Sort by invoice date</span>
                    <select
                      name="sort"
                      value={filters.sort}
                      onChange={changeFilter}
                    >
                      <option value="latest">Latest first</option>
                      <option value="oldest">Oldest first</option>
                    </select>
                  </label>
                </div>
              </details>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilters(defaults);
                }}
              >
                Clear filters
              </button>
            </div>
            {loading && !currentData && (
              <p className="invoice-loading" role="status">
                Loading invoices…
              </p>
            )}
            <div className="invoice-table-wrap">
              <table className="invoice-table">
                <thead>
                  <tr>
                    {[
                      "Invoice number",
                      "Invoice date",
                      "Client name",
                      "Total person",
                      "Total amount",
                      "Created by",
                      "Actions",
                    ].map((label) => (
                      <th key={label} scope="col">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((invoice) => (
                    <tr key={invoice._id}>
                      <th scope="row" data-label="Invoice number">
                        {invoice.invoiceNumber}
                      </th>
                      <td data-label="Invoice date">
                        {invoiceDateLabel(invoice.invoiceDate)}
                      </td>
                      <td data-label="Client name">{invoice.clientName}</td>
                      <td data-label="Total person">{invoice.totalPerson}</td>
                      <td data-label="Total amount" className="invoice-money">
                        {invoiceMoney(invoice.totalAmount)}
                      </td>
                      <td data-label="Created by">{invoice.createdBy.name}</td>
                      <td data-label="Actions">{actions(invoice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!loading && !rows.length && (
              <div className="invoice-empty">
                <h3>
                  {error ? "Invoices could not be loaded" : "No invoices found"}
                </h3>
                <p>
                  {error
                    ? "Refresh to try again."
                    : "Create an invoice or adjust your filters."}
                </p>
              </div>
            )}
            <footer className="invoice-pagination">
              <label>
                Rows per page{" "}
                <select
                  name="pageSize"
                  value={filters.pageSize}
                  onChange={changeFilter}
                >
                  {[10, 20, 50, 100].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
              <div className="invoice-actions">
                <button
                  type="button"
                  disabled={loading || (data?.page || 1) <= 1}
                  onClick={() =>
                    setFilters((old) => ({ ...old, page: data.page - 1 }))
                  }
                >
                  Previous
                </button>
                <span>
                  Page {data?.page || 1} of {data?.pages || 1}
                </span>
                <button
                  type="button"
                  disabled={loading || (data?.page || 1) >= (data?.pages || 1)}
                  onClick={() =>
                    setFilters((old) => ({ ...old, page: data.page + 1 }))
                  }
                >
                  Next
                </button>
              </div>
            </footer>
          </section>
        </>
      )}
      {preview && (
        <VoucherPdfPreview
          key={preview.key}
          blob={preview.blob}
          invoiceNumber={preview.invoiceNumber}
          onClose={closePreview}
          printLabel="Print invoice"
          filename={invoicePdfFilename(preview.invoiceNumber)}
        />
      )}
    </section>
  );
}
