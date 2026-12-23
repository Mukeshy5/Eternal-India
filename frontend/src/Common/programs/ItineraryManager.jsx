import { useMemo, useState } from "react";
import { api } from "../api";

const blankItinerary = () => ({ from: "", to: "", message: "" });
const locationKey = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

export default function ItineraryManager({ apiBase, permissions, itineraries, loading, loadError, onBack, onChanged, onUnauthorized, onDirtyChange, onBusyChange }) {
  const [draft, setDraft] = useState(blankItinerary);
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  function markDirty(value) { setDirty(value); onDirtyChange?.(value); }
  function markBusy(value) { setBusy(value); onBusyChange?.(value); }

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("en");
    return query ? itineraries.filter((entry) => `${entry.from} ${entry.to} ${entry.message}`.toLocaleLowerCase("en").includes(query)) : itineraries;
  }, [itineraries, search]);
  const canCreate = permissions.has("create"), canEdit = permissions.has("edit"), canDelete = permissions.has("delete");

  function startNew() {
    setEditing(null); setDraft(blankItinerary()); markDirty(true); setError(""); setNotice("");
  }
  function edit(entry) {
    if (!canEdit || busy) return;
    if (dirty && !window.confirm("Discard the unsaved itinerary changes and edit this saved itinerary?")) return;
    setEditing(entry); setDraft({ from: entry.from, to: entry.to, message: entry.message }); markDirty(false); setError(""); setNotice("");
  }
  function cancelEdit() {
    if (dirty && !window.confirm("Discard the unsaved itinerary changes?")) return;
    setEditing(null); setDraft(blankItinerary()); markDirty(false); setError("");
  }
  function back() {
    if (dirty && !window.confirm("Discard the unsaved itinerary changes?")) return;
    markDirty(false);
    onBack();
  }
  function change(field, value) {
    setDraft((current) => ({ ...current, [field]: value })); markDirty(true); setError(""); setNotice("");
  }
  async function save(event) {
    event.preventDefault();
    if (busy || !draft.from.trim() || !draft.to.trim() || !draft.message.trim()) return;
    const routeChanged = !editing || locationKey(editing.from) !== locationKey(draft.from) || locationKey(editing.to) !== locationKey(draft.to);
    const duplicateRoute = routeChanged && itineraries.find((entry) => entry._id !== editing?._id && locationKey(entry.from) === locationKey(draft.from) && locationKey(entry.to) === locationKey(draft.to));
    if (duplicateRoute) {
      const message = "Data is already saved for this From and To route. Edit the saved itinerary instead.";
      setError(message); setNotice(""); window.alert(message); return;
    }
    markBusy(true); setError(""); setNotice("");
    try {
      await api(`${apiBase}/itineraries${editing ? `/${editing._id}` : ""}`, {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify({ ...draft, ...(editing ? { version: editing.version } : {}) }),
      });
      setEditing(null); setDraft(blankItinerary()); markDirty(false);
      setNotice(editing ? "Saved itinerary updated." : "Itinerary saved and ready to use in a tour program.");
      onChanged();
    } catch (failure) {
      setError(failure.message || "The itinerary could not be saved.");
      if (failure.status === 409 && failure.message?.includes("Data is already saved")) window.alert(failure.message);
      if (failure.status === 401) onUnauthorized?.(failure.message);
    } finally { markBusy(false); }
  }
  async function remove(entry) {
    if (!canDelete || busy || !window.confirm(`Delete the saved itinerary from ${entry.from} to ${entry.to}? This will not change existing tour programs.`)) return;
    markBusy(true); setError(""); setNotice("");
    try {
      await api(`${apiBase}/itineraries/${entry._id}`, { method: "DELETE", body: JSON.stringify({ version: entry.version }) });
      if (editing?._id === entry._id) { setEditing(null); setDraft(blankItinerary()); markDirty(false); }
      setNotice("Saved itinerary deleted."); onChanged();
    } catch (failure) {
      setError(failure.message || "The itinerary could not be deleted.");
      if (failure.status === 401) onUnauthorized?.(failure.message);
    } finally { markBusy(false); }
  }

  return <section className="programs-workspace program-itinerary-manager">
    <header className="programs-heading"><div><span className="programs-eyebrow">TOUR PROGRAM / REUSABLE CONTENT</span><h1>Add Itinerary</h1><p>Save route messages for staff to reuse in day-wise tour programs.</p></div><button type="button" disabled={busy} onClick={back}>Back to programs</button></header>
    {error && <p className="program-alert program-alert-error" role="alert">{error}</p>}{notice && <p className="program-alert program-alert-success" role="status">{notice}</p>}
    <section className="program-form-card">
      <div className="program-card-heading"><div><span>{editing ? "EDIT SAVED ITINERARY" : "NEW REUSABLE ITINERARY"}</span><h2>{editing ? "Update route message" : "Enter route message"}</h2><p>Messages saved here remain unchanged when a program day is customized.</p></div>{editing && <button type="button" disabled={busy} onClick={cancelEdit}>Cancel edit</button>}</div>
      {canCreate && !editing && <button type="button" className="program-primary program-itinerary-new" disabled={busy} onClick={startNew}>+ New itinerary</button>}
      {(editing || dirty) && <form className="program-itinerary-form" onSubmit={save}>
        <label>From<input required maxLength={120} list="saved-itinerary-from" value={draft.from} onChange={(event) => change("from", event.target.value)} placeholder="Starting location, e.g. Delhi" disabled={busy} /><datalist id="saved-itinerary-from">{[...new Set(itineraries.map((entry) => entry.from))].map((value) => <option key={value} value={value} />)}</datalist></label>
        <label>To<input required maxLength={120} list="saved-itinerary-to" value={draft.to} onChange={(event) => change("to", event.target.value)} placeholder="Destination, e.g. Agra" disabled={busy} /><datalist id="saved-itinerary-to">{[...new Set(itineraries.map((entry) => entry.to))].map((value) => <option key={value} value={value} />)}</datalist></label>
        <label className="program-itinerary-message">Message<textarea required rows="5" maxLength={5000} value={draft.message} onChange={(event) => change("message", event.target.value)} placeholder="Describe the route, activities and travel details." disabled={busy} /></label>
        <div className="program-itinerary-form-actions"><span>{dirty ? "Unsaved changes" : ""}</span><button type="submit" className="program-primary" disabled={busy || !dirty}>{busy ? "Saving…" : editing ? "Update itinerary" : "Save itinerary"}</button></div>
      </form>}
      {!canCreate && !editing && <p className="program-empty">Your access allows you to manage saved itineraries, but not create new ones.</p>}
    </section>
    <section className="program-list-card">
      <div className="program-list-heading"><div><h2>Saved itineraries</h2><span>{itineraries.length} {itineraries.length === 1 ? "itinerary" : "itineraries"}</span></div><button type="button" disabled={busy || loading} onClick={onChanged}>Refresh</button></div>
      <label className="program-itinerary-search">Search saved itineraries<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Location or message text" /></label>
      {loadError && <p className="program-alert program-alert-error" role="alert">{loadError}</p>}
      {loading && <p className="program-loading" role="status">Loading saved itineraries…</p>}
      {!loading && !loadError && !filtered.length && <p className="program-empty">{itineraries.length ? "No saved itineraries match this search." : "No reusable itineraries have been saved yet."}</p>}
      {!!filtered.length && <div className="program-itinerary-list">{filtered.map((entry) => <article className="program-itinerary-row" key={entry._id}>
        <div className="program-itinerary-route"><strong>{entry.from} <span aria-hidden="true">→</span> {entry.to}</strong><p>{entry.message}</p></div>
        <div className="program-row-actions">{canEdit && <button type="button" disabled={busy} onClick={() => edit(entry)}>Edit</button>}{canDelete && <button type="button" className="program-danger" disabled={busy} onClick={() => void remove(entry)}>Delete</button>}</div>
      </article>)}</div>}
    </section>
  </section>;
}
