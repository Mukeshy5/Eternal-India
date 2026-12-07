import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

export default function ContactManager({ apiBase, onUnauthorized, onBack }) {
  const [contacts, setContacts] = useState([]);
  const [form, setForm] = useState({ label: "", phones: [""] });
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const sortContacts = (items) => [...items].sort((a, b) => a.permanent ? -1 : b.permanent ? 1 : a.label.localeCompare(b.label) || a.phone.localeCompare(b.phone));
  const load = useCallback(async (signal) => {
    try {
      const result = await api(`${apiBase}/contacts`, { signal });
      if (!signal?.aborted) setContacts(result.contacts);
    } catch (failure) {
      if (!signal?.aborted) {
        setError(failure.message);
        if (failure.status === 401) onUnauthorized?.(failure.message);
      }
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [apiBase, onUnauthorized]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  async function save(event) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    const added = [];
    try {
      for (let index = 0; index < form.phones.length; index++) {
        const result = await api(`${apiBase}/contacts`, { method: "POST", body: JSON.stringify({ label: form.label, phone: form.phones[index] }) });
        added.push(result.contact);
      }
      setContacts((previous) => sortContacts([...previous, ...added]));
      setForm({ label: "", phones: [""] }); setNotice(`${added.length} contact number${added.length === 1 ? "" : "s"} added.`);
      window.dispatchEvent(new Event("journey-voucher-options-changed"));
    } catch (failure) {
      if (added.length) {
        setContacts((previous) => sortContacts([...previous, ...added]));
        setForm((current) => ({ ...current, phones: current.phones.slice(added.length) }));
        setNotice(`${added.length} number${added.length === 1 ? "" : "s"} saved. Review the remaining number${form.phones.length - added.length === 1 ? "" : "s"} and try again.`);
        window.dispatchEvent(new Event("journey-voucher-options-changed"));
      }
      setError(Object.values(failure.errors || {}).join(" ") || failure.message);
      if (failure.status === 401) onUnauthorized?.(failure.message);
    } finally { setBusy(false); }
  }
  async function remove(contact) {
    if (busy || contact.permanent || !window.confirm(`Remove ${contact.label} (${contact.phone})? Existing invoices and vouchers keep their saved number.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`${apiBase}/contacts/${contact._id}`, { method: "DELETE" });
      setContacts((previous) => previous.filter((entry) => entry._id !== contact._id));
      setNotice("Contact number removed.");
      window.dispatchEvent(new Event("journey-voucher-options-changed"));
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 401) onUnauthorized?.(failure.message);
    } finally { setBusy(false); }
  }
  return <div className="admin-tools">
    <header className="admin-tools-heading"><div><span className="dashboard-section-label">ADMIN / OPERATIONS</span><h1>Company contact numbers</h1><p>Saved numbers are available to select on invoices and vouchers. Existing documents keep their selected number.</p></div><button className="dashboard-button" disabled={busy} onClick={onBack}>← Back to enquiries</button></header>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <form className="admin-tool-card admin-tool-form" onSubmit={save}>
      <h2>Add contact numbers</h2>{notice && <p className="admin-success" role="status">{notice}</p>}
      <fieldset disabled={busy}><div className="admin-tool-grid">
        <label className="admin-tool-field"><span>Contact label</span><input required maxLength={80} value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))} placeholder="For example, Delhi office" /></label>
      </div>{form.phones.map((phone, index) => <div className="admin-tool-grid" key={index}>
        <label className="admin-tool-field"><span>Company contact no. {index + 1}</span><input required type="tel" maxLength={30} value={phone} onChange={(event) => setForm((current) => ({ ...current, phones: current.phones.map((value, phoneIndex) => phoneIndex === index ? event.target.value : value) }))} placeholder="+91 98XXXXXXXX" /></label>
        {form.phones.length > 1 && <div className="admin-tool-field"><span>&nbsp;</span><button type="button" className="dashboard-button" onClick={() => setForm((current) => ({ ...current, phones: current.phones.filter((_, phoneIndex) => phoneIndex !== index) }))}>Remove number</button></div>}
      </div>)}<div className="admin-tool-actions"><button type="button" className="dashboard-button" onClick={() => setForm((current) => ({ ...current, phones: [...current.phones, ""] }))}>Add another number</button><button className="dashboard-button dashboard-button-primary">{busy ? "Saving…" : "Save contact numbers"}</button></div></fieldset>
    </form>
    <section className="admin-tool-card"><h2>Available numbers <span>{contacts.length}</span></h2>
      {loading ? <p role="status">Loading contact numbers…</p> : <div className="admin-tool-table-wrap"><table className="admin-tool-table"><thead><tr><th>Label</th><th>Contact no.</th><th>Actions</th></tr></thead><tbody>{contacts.map((contact) => <tr key={contact._id}><th scope="row">{contact.label}{contact.permanent && <small> · Permanent</small>}</th><td data-label="Contact no.">{contact.phone}</td><td data-label="Actions">{contact.permanent ? <span>Cannot be removed</span> : <button disabled={busy} onClick={() => remove(contact)}>Remove</button>}</td></tr>)}</tbody></table>{!contacts.length && <p className="admin-tool-empty">No saved contact numbers.</p>}</div>}
    </section>
  </div>;
}
