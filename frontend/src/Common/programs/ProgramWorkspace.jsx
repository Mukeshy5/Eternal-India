import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { usePanelNavigationGuard } from "../panel/PanelNavigationContext";
import { downloadProgram, programFile } from "./programClient";
import ItineraryManager from "./ItineraryManager";
import { programPdfDefaults } from "../../../../shared/programs.js";
import "./programs.css";

const newDay = (number, date = "") => ({ dayNo: number, date, title: `Day ${number}`, destination: "", destinationColor: "#173b35", requirements: "", requirementsColor: "#173b35", activities: "", travelDetails: "", additionalDetails: "", notes: "", itineraryFrom: "", itineraryTo: "", itineraryRouteSearch: "", itineraryPlaceSearch: "" });
const termColors = ["#173b35", "#28664f", "#9a552e", "#783d58", "#3e5f91", "#59636b"];
const normalizeTermColor = (value) => {
  const raw = String(value || "").trim().toLowerCase();
  if (termColors.includes(raw)) return raw;
  const rgb = raw.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/);
  if (!rgb) return "";
  const hex = `#${rgb.slice(1).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0")).join("")}`;
  return termColors.includes(hex) ? hex : "";
};
const blank = (company) => ({ programName: "", tourName: "", startDate: "", duration: { days: 1, nights: 0 }, destinations: [], travellers: 2, days: [newDay(1)], quotations: [], hotels: [], additionalNotes: "", showCompanyHeader: false, showQuotationTable: programPdfDefaults.showQuotationTable, showHotelDetails: programPdfDefaults.showHotelDetails, showPackageTerms: programPdfDefaults.showPackageTerms, watermarkImage: "", watermarkOpacity: 20, pdfHeaderImage: "", pdfHeaderImageHeightMm: programPdfDefaults.pdfHeaderImageHeightMm, status: "draft", company });
const dateTime = (value) => value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value)) : "—";
const addDays = (value, days) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const locationKey = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
const routeKey = (from, to) => JSON.stringify([locationKey(from), locationKey(to)]);
const routeLabel = (from, to) => `${from} → ${to}`;
const daysWithSuggestedDates = (days, startDate) => days.reduce((result, day, index) => {
  const previousDate = [...result].reverse().find((entry) => entry.date)?.date || startDate;
  const date = index === 0 ? startDate : day.date || addDays(previousDate, 1);
  return [...result, { ...day, date }];
}, []);
const rupees = (paise) => paise === null || paise === undefined ? "" : (Number(paise) / 100).toFixed(2);
const readWatermarkFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("The image could not be read."));
  reader.onerror = () => reject(reader.error || new Error("The image could not be read."));
  reader.readAsDataURL(file);
});

export default function ProgramWorkspace({ apiBase, onUnauthorized }) {
  const [data, setData] = useState(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [search, setSearch] = useState(""), [query, setQuery] = useState(""), [status, setStatus] = useState(""), [page, setPage] = useState(1), [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState(null), [form, setForm] = useState(null), [requestKey, setRequestKey] = useState(() => crypto.randomUUID()), [dirty, setDirty] = useState(false);
  const [termsEditing, setTermsEditing] = useState(false), [termsDraft, setTermsDraft] = useState([]), [termsDirty, setTermsDirty] = useState(false);
  const [itineraries, setItineraries] = useState([]), [itinerariesLoading, setItinerariesLoading] = useState(false), [itinerariesError, setItinerariesError] = useState(""), [itineraryRefresh, setItineraryRefresh] = useState(0), [itineraryManagerOpen, setItineraryManagerOpen] = useState(false), [itineraryManagerDirty, setItineraryManagerDirty] = useState(false), [itineraryManagerBusy, setItineraryManagerBusy] = useState(false);
  const lock = useRef(false), active = useRef(null);
  usePanelNavigationGuard(dirty || termsEditing && termsDirty || itineraryManagerDirty, busy || itineraryManagerBusy, "Your tour program, saved itinerary or package terms have unsaved changes. Leave this page?");
  const permissions = useMemo(() => new Set(data?.permissions || []), [data]);

  const load = useCallback(async (signal) => {
    setLoading(true); setError("");
    try {
      const result = await api(`${apiBase}/programs?${new URLSearchParams({ search: query, status, page: String(page) })}`, { signal });
      if (!signal.aborted) setData(result);
    } catch (failure) { if (!signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { if (!signal.aborted) setLoading(false); }
  }, [apiBase, query, status, page, onUnauthorized]);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load, refresh]);
  const canViewPrograms = data?.permissions?.includes("view") ?? false;
  const shouldLoadItineraries = Boolean(form || itineraryManagerOpen);
  useEffect(() => {
    if (!canViewPrograms || !shouldLoadItineraries) return undefined;
    const controller = new AbortController();
    setItinerariesLoading(true); setItinerariesError("");
    void api(`${apiBase}/itineraries`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setItineraries(result.itineraries || []); })
      .catch((failure) => { if (!controller.signal.aborted) { setItinerariesError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } })
      .finally(() => { if (!controller.signal.aborted) setItinerariesLoading(false); });
    return () => controller.abort();
  }, [apiBase, canViewPrograms, shouldLoadItineraries, itineraryRefresh, onUnauthorized]);

  function startNew() {
    setForm(blank(data?.company || {})); setEditing(null); setRequestKey(crypto.randomUUID()); setDirty(true); setError(""); setNotice("");
  }
  async function editProgram(program) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    const controller = new AbortController(); active.current = controller;
    try {
      const { program: record } = await api(`${apiBase}/programs/${program._id}`, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setForm({ ...record, duration: { ...record.duration }, days: (record.days || []).map((day) => {
          const itinerary = day.itinerary ? { ...day.itinerary } : null;
          const requirements = [day.requirements, itinerary?.message, itinerary?.additionalDetails].filter((message, index, values) => message?.trim() && !values.slice(0, index).some((prior) => prior?.includes(message))).join("\n\n");
          const itineraryFrom = day.itineraryFrom || itinerary?.from || "", itineraryTo = day.itineraryTo || itinerary?.to || "";
          return { ...day, requirements, itinerary: itinerary ? { ...itinerary, message: requirements, additionalDetails: "" } : null, itineraryFrom, itineraryTo, itineraryRouteSearch: itineraryFrom && itineraryTo ? routeKey(itineraryFrom, itineraryTo) : "", itineraryPlaceSearch: "" };
        }), quotations: (record.quotations || []).map((row) => ({ ...row, costPerPerson: rupees(row.costPerPersonPaise) })), hotels: (record.hotels || []).map((row) => ({ ...row })), showCompanyHeader: record.showCompanyHeader ?? true, showQuotationTable: record.showQuotationTable ?? programPdfDefaults.showQuotationTable, showHotelDetails: record.showHotelDetails ?? programPdfDefaults.showHotelDetails, showPackageTerms: record.showPackageTerms ?? programPdfDefaults.showPackageTerms, watermarkImage: record.watermarkImage || "", watermarkOpacity: record.watermarkOpacity ?? 20, pdfHeaderImage: record.pdfHeaderImage || "", pdfHeaderImageHeightMm: record.pdfHeaderImageHeightMm ?? programPdfDefaults.pdfHeaderImageHeightMm });
        setEditing(record); setDirty(false); setError(""); setNotice("");
      }
    } catch (failure) { if (!controller.signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function selectProgramImage(event, field, label) {
    const input = event.currentTarget, file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setError(`Choose a PNG, JPEG or WebP image for the ${label}.`); return; }
    if (file.size > 1_500_000) { setError(`The ${label} must be 1.5 MB or smaller.`); return; }
    setBusy(true); setError(""); setNotice("");
    try { change(field, await readWatermarkFile(file)); }
    catch (failure) { setError(failure.message || "The image could not be read."); }
    finally { setBusy(false); }
  }
  const selectWatermark = (event) => selectProgramImage(event, "watermarkImage", "watermark image");
  const selectHeaderImage = (event) => selectProgramImage(event, "pdfHeaderImage", "PDF header image");
  function cancelEdit() {
    if (dirty && !window.confirm("Discard the unsaved tour program changes?")) return;
    setForm(null); setEditing(null); setDirty(false); setError("");
  }
  function editTerms() {
    setTermsDraft(structuredClone(data?.packageTerms?.sections || [])); setTermsEditing(true); setTermsDirty(false); setError(""); setNotice("");
  }
  function cancelTermsEdit() {
    if (termsDirty && !window.confirm("Discard the unsaved package terms changes?")) return;
    setTermsEditing(false); setTermsDirty(false); setError("");
  }
  function changeTermSection(sectionIndex, patch) {
    setTermsDraft((current) => current.map((section, index) => index === sectionIndex ? { ...section, ...patch } : section)); setTermsDirty(true); setNotice("");
  }
  function changeTermItem(sectionIndex, itemIndex, html) {
    setTermsDraft((current) => current.map((section, index) => index === sectionIndex ? { ...section, items: section.items.map((item, i) => i === itemIndex ? { ...item, html } : item) } : section)); setTermsDirty(true); setNotice("");
  }
  function addTermItem(sectionIndex) {
    setTermsDraft((current) => current.map((section, index) => index === sectionIndex ? { ...section, items: [...section.items, { id: crypto.randomUUID(), html: "New package term" }] } : section)); setTermsDirty(true); setNotice("");
  }
  function removeTermItem(sectionIndex, itemIndex) {
    const section = termsDraft[sectionIndex];
    if (!window.confirm(`Delete this point from ${section.title}?`)) return;
    setTermsDraft((current) => current.map((entry, index) => index === sectionIndex ? { ...entry, items: entry.items.filter((_, i) => i !== itemIndex) } : entry)); setTermsDirty(true); setNotice("");
  }
  async function saveTerms(reset = false) {
    if (lock.current || !data?.packageTerms) return;
    if (reset && !window.confirm("Restore the default package inclusions, exclusions and cancellation policy?")) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    const controller = new AbortController(); active.current = controller;
    try {
      const result = await api(`${apiBase}/program-settings/package-terms`, { method: "PUT", body: JSON.stringify({ version: data.packageTerms.version, ...(reset ? { reset: true } : { sections: termsDraft }) }), signal: controller.signal });
      if (!controller.signal.aborted) {
        setData((current) => current ? { ...current, packageTerms: result.packageTerms } : current);
        setTermsDraft(result.packageTerms.sections); setTermsDirty(false); setTermsEditing(false);
        setNotice(reset ? "Default package terms restored." : "Package terms saved. New tour programs will use this version.");
      }
    } catch (failure) { if (!controller.signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { lock.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  function change(field, value) { setForm((current) => ({ ...current, [field]: value })); setDirty(true); setNotice(""); }
  function changeDay(index, field, value) { setForm((current) => ({ ...current, days: current.days.map((day, i) => i === index ? { ...day, [field]: value, ...(field === "requirements" && day.itinerary ? { itinerary: { ...day.itinerary, message: value, additionalDetails: "" } } : {}) } : day) })); setDirty(true); setNotice(""); }
  function changeDayPlaceSearch(index, value) {
    setForm((current) => ({ ...current, days: current.days.map((day, i) => i === index ? { ...day, itineraryPlaceSearch: value, itineraryRouteSearch: "", itineraryFrom: "", itineraryTo: "" } : day) }));
    setDirty(true); setNotice("");
  }
  function selectDayRoute(index, selectedRouteKey) {
    const selected = itineraries.find((entry) => routeKey(entry.from, entry.to) === selectedRouteKey);
    if (!selected) return;
    setForm((current) => ({ ...current, days: current.days.map((day, i) => i === index ? { ...day, itineraryRouteSearch: selectedRouteKey, itineraryFrom: selected.from, itineraryTo: selected.to } : day) }));
    setDirty(true); setNotice("");
  }
  function changeDayRouteFilter(index, field, value) {
    setForm((current) => ({ ...current, days: current.days.map((day, i) => {
      if (i !== index) return day;
      const next = { ...day, [field]: value };
      const match = itineraries.find((entry) => locationKey(entry.from) === locationKey(next.itineraryFrom) && locationKey(entry.to) === locationKey(next.itineraryTo));
      return { ...next, itineraryRouteSearch: match ? routeKey(match.from, match.to) : "" };
    }) }));
    setDirty(true); setNotice("");
  }
  function changeStartDate(value) {
    setForm((current) => ({ ...current, startDate: value, days: daysWithSuggestedDates(current.days, value) }));
    setDirty(true); setNotice("");
  }
  function chooseDayItinerary(index, itineraryId) {
    const selected = itineraries.find((entry) => entry._id === itineraryId);
    if (!selected) return;
    setForm((current) => ({ ...current, days: current.days.map((day, i) => i === index ? {
      ...day,
      itineraryFrom: selected.from,
      itineraryTo: selected.to,
      requirements: selected.message,
      itinerary: { itineraryId: selected._id, from: selected.from, to: selected.to, message: selected.message, additionalDetails: "" },
    } : day) }));
    setDirty(true); setNotice("");
  }
  function removeDayItinerary(index) {
    setForm((current) => ({ ...current, days: current.days.map((day, i) => i === index ? { ...day, requirements: "", itinerary: null } : day) }));
    setDirty(true); setNotice("");
  }
  function addDay() {
    setForm((current) => {
      const number = current.days.length + 1, lastDate = [...current.days].reverse().find((day) => day.date)?.date || current.startDate;
      return { ...current, duration: { ...current.duration, days: Math.max(current.duration.days, number) }, days: [...current.days, newDay(number, addDays(lastDate, 1))] };
    }); setDirty(true);
  }
  function changeDayCount(dayCount) {
    if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 180 || !form) return;
    if (dayCount < form.days.length && !window.confirm(`Changing the tour to ${dayCount} days will remove the last ${form.days.length - dayCount} day entries. Continue?`)) return;
    setForm((current) => {
      const days = current.days.slice(0, dayCount);
      let lastDate = [...days].reverse().find((day) => day.date)?.date || current.startDate;
      while (days.length < dayCount) {
        const date = addDays(lastDate, 1);
        days.push(newDay(days.length + 1, date));
        if (date) lastDate = date;
      }
      return { ...current, duration: { days: dayCount, nights: Math.min(current.duration.nights, dayCount) }, days };
    });
    setDirty(true); setNotice("");
  }
  function removeDay(index) {
    const day = form.days[index];
    if (!window.confirm(`Delete ${day.title || `Day ${day.dayNo}`} from this itinerary?`)) return;
    setForm((current) => {
      const days = current.days.filter((_, i) => i !== index).map((entry, i) => ({ ...entry, dayNo: i + 1 }));
      return { ...current, duration: { ...current.duration, days: days.length, nights: Math.min(current.duration.nights, days.length) }, days };
    }); setDirty(true);
  }
  function moveDay(index, direction) {
    const target = index + direction; if (target < 0 || target >= form.days.length) return;
    setForm((current) => { const days = [...current.days]; [days[index], days[target]] = [days[target], days[index]]; return { ...current, days: days.map((entry, i) => ({ ...entry, dayNo: i + 1 })) }; }); setDirty(true);
  }
  function addQuotation() { setForm((current) => ({ ...current, quotations: [...current.quotations, { persons: current.travellers, costPerPerson: "", transportation: "" }] })); setDirty(true); }
  function changeQuotation(index, field, value) { setForm((current) => ({ ...current, quotations: current.quotations.map((row, i) => i === index ? { ...row, [field]: value } : row) })); setDirty(true); }
  function addHotel() { setForm((current) => ({ ...current, hotels: [...current.hotels, { name: "", category: "", duration: "", destination: "" }] })); setDirty(true); }
  function changeHotel(index, field, value) { setForm((current) => ({ ...current, hotels: current.hotels.map((row, i) => i === index ? { ...row, [field]: value } : row) })); setDirty(true); }
  function removeQuotation(index) { if (window.confirm("Delete this quotation row?")) { setForm((current) => ({ ...current, quotations: current.quotations.filter((_, i) => i !== index) })); setDirty(true); } }
  function removeHotel(index) { if (window.confirm("Delete this hotel record?")) { setForm((current) => ({ ...current, hotels: current.hotels.filter((_, i) => i !== index) })); setDirty(true); } }

  async function save(nextStatus) {
    if (lock.current || !form) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    let previewWindow = null;
    if (permissions.has("export")) {
      try { previewWindow = window.open("about:blank", "_blank"); } catch { /* The program can still be saved if the browser blocks preview windows. */ }
    }
    if (previewWindow) previewWindow.opener = null;
    const controller = new AbortController(); active.current = controller;
    const payload = { ...form, status: nextStatus, requestKey, version: editing?.version };
    try {
      const result = await api(`${apiBase}/programs${editing ? `/${editing._id}` : ""}`, { method: editing ? "PATCH" : "POST", body: JSON.stringify(payload), signal: controller.signal });
      if (!controller.signal.aborted) {
        const record = result.program;
        setForm(blank(record.company || data?.company || {})); setEditing(null); setRequestKey(crypto.randomUUID()); setDirty(false); setNotice(nextStatus === "saved" ? "Tour program saved. A fresh form is ready for the next program." : "Draft saved. A fresh form is ready for the next program."); setRefresh((value) => value + 1);
        if (previewWindow) {
          void programFile(`${apiBase}/programs/${record._id}/pdf`, controller.signal).then((blob) => {
            if (controller.signal.aborted || previewWindow.closed) { previewWindow.close(); return; }
            const url = URL.createObjectURL(blob);
            previewWindow.location.replace(url);
            window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
          }).catch((failure) => {
            previewWindow.close();
            if (!controller.signal.aborted) setError(`The program was saved, but its preview could not be opened. ${failure.message}`);
          });
        } else if (permissions.has("export")) {
          setNotice((current) => `${current} Allow pop-ups to open the PDF preview automatically.`);
        }
      }
    } catch (failure) { previewWindow?.close(); if (!controller.signal.aborted) { setError(Object.values(failure.errors || {}).join(" ") || failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { lock.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  async function remove(program) {
    if (!window.confirm(`Delete tour program ${program.programId} (${program.programName})? This cannot be undone.`)) return;
    setBusy(true); setError(""); setNotice(""); const controller = new AbortController(); active.current = controller;
    try { await api(`${apiBase}/programs/${program._id}`, { method: "DELETE", body: JSON.stringify({ version: program.version }), signal: controller.signal }); if (!controller.signal.aborted) { setNotice("Tour program deleted."); setRefresh((value) => value + 1); } }
    catch (failure) { if (!controller.signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function download(program) {
    if (busy) return; setBusy(true); setError(""); setNotice(""); const controller = new AbortController(); active.current = controller;
    try { const blob = await programFile(`${apiBase}/programs/${program._id}/pdf?download=true`, controller.signal); if (!controller.signal.aborted) { downloadProgram(blob, program.programId); setNotice("Itinerary PDF downloaded."); } }
    catch (failure) { if (!controller.signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function downloadWord(program) {
    if (busy) return; setBusy(true); setError(""); setNotice(""); const controller = new AbortController(); active.current = controller;
    try { const blob = await programFile(`${apiBase}/programs/${program._id}/word`, controller.signal, "word"); if (!controller.signal.aborted) { downloadProgram(blob, program.programId, "docx"); setNotice("Word document downloaded. Pages preserve the PDF appearance; text is not editable."); } }
    catch (failure) { if (!controller.signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function preview(program) {
    if (busy) return;
    const previewWindow = window.open("about:blank", "_blank");
    if (!previewWindow) { setError("Allow pop-ups to preview the itinerary PDF."); return; }
    previewWindow.opener = null;
    setBusy(true); setError(""); setNotice(""); const controller = new AbortController(); active.current = controller;
    try {
      const blob = await programFile(`${apiBase}/programs/${program._id}/pdf`, controller.signal);
      if (!controller.signal.aborted) {
        const url = URL.createObjectURL(blob);
        previewWindow.location.replace(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
        setNotice("Itinerary PDF opened in a new tab.");
      } else previewWindow.close();
    } catch (failure) {
      previewWindow.close();
      if (!controller.signal.aborted) { setError(failure.message); if (failure.status === 401) onUnauthorized?.(failure.message); }
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function share(program) {
    if (busy) return; setBusy(true); setError(""); setNotice(""); const controller = new AbortController(); active.current = controller;
    try {
      const blob = await programFile(`${apiBase}/programs/${program._id}/pdf?download=true`, controller.signal);
      if (!controller.signal.aborted) {
        const file = typeof File === "function" ? new File([blob], `${program.programId}.pdf`, { type: "application/pdf" }) : null;
        if (!file || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || !navigator.canShare({ files: [file] })) {
          downloadProgram(blob, program.programId);
          setNotice("Direct PDF sharing is not available in this browser. The PDF was downloaded so you can share it from your device.");
        } else {
          await navigator.share({ title: program.programName, text: `${program.tourName} · ${program.programId}`, files: [file] });
          setNotice("Itinerary PDF shared.");
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure.name === "AbortError") setNotice("PDF sharing was cancelled.");
        else { setError(failure.message || "The itinerary PDF could not be shared."); if (failure.status === 401) onUnauthorized?.(failure.message); }
      }
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  useEffect(() => () => active.current?.abort(), []);
  const company = form?.company || data?.company || {};
  if (itineraryManagerOpen) return <ItineraryManager apiBase={apiBase} permissions={permissions} itineraries={itineraries} loading={itinerariesLoading} loadError={itinerariesError} onBack={() => { setItineraryManagerOpen(false); setItineraryManagerDirty(false); setItineraryManagerBusy(false); }} onChanged={() => setItineraryRefresh((value) => value + 1)} onUnauthorized={onUnauthorized} onDirtyChange={setItineraryManagerDirty} onBusyChange={setItineraryManagerBusy} />;
  if (form) return <ProgramEditor form={form} company={company} currentPackageTerms={data?.packageTerms} itineraries={itineraries} itinerariesLoading={itinerariesLoading} itinerariesError={itinerariesError} editing={editing} busy={busy} error={error} notice={notice} dirty={dirty} permissions={permissions} onChange={change} onOpenItineraries={() => setItineraryManagerOpen(true)} onWatermarkFile={selectWatermark} onHeaderImageFile={selectHeaderImage} onDayChange={changeDay} onDayPlaceSearchChange={changeDayPlaceSearch} onSelectDayRoute={selectDayRoute} onDayRouteFilterChange={changeDayRouteFilter} onStartDateChange={changeStartDate} onChooseDayItinerary={chooseDayItinerary} onRemoveDayItinerary={removeDayItinerary} onDayCountChange={changeDayCount} onAddDay={addDay} onRemoveDay={removeDay} onMoveDay={moveDay} onAddQuotation={addQuotation} onQuotationChange={changeQuotation} onRemoveQuotation={removeQuotation} onAddHotel={addHotel} onHotelChange={changeHotel} onRemoveHotel={removeHotel} onSave={save} onCancel={cancelEdit} />;
  if (termsEditing) return <PackageTermsEditor sections={termsDraft} version={data?.packageTerms?.version} busy={busy} dirty={termsDirty} error={error} notice={notice} onSectionChange={changeTermSection} onItemChange={changeTermItem} onAddItem={addTermItem} onRemoveItem={removeTermItem} onSave={() => void saveTerms()} onReset={() => void saveTerms(true)} onCancel={cancelTermsEdit} />;
  return <section className="programs-workspace">
    <header className="programs-heading"><div><span className="programs-eyebrow">ETERNAL INDIA / OPERATIONS</span><h1>Tour Program Management</h1><p>Plan day-wise itineraries, accommodation and quotation options.</p></div><div className="program-heading-actions">{(permissions.has("create") || permissions.has("edit") || permissions.has("delete")) && <button type="button" disabled={busy || loading} onClick={() => setItineraryManagerOpen(true)}>Add Itinerary</button>}{(permissions.has("manageTerms") || permissions.has("edit")) && <button type="button" disabled={busy || loading} onClick={editTerms}>Edit package terms</button>}{permissions.has("create") && <button className="program-primary" disabled={busy} onClick={startNew}>+ Create tour program</button>}</div></header>
    {error && <p className="program-alert program-alert-error" role="alert">{error}</p>}{notice && <p className="program-alert program-alert-success" role="status">{notice}</p>}
    <section className="program-company-strip"><img src="/logo.webp" alt={`${data?.company?.name || "Company"} logo`} /><div><span>Company details used on new itineraries</span><strong>{data?.company?.name || "Loading company profile…"}</strong><p>{[data?.company?.address, data?.company?.phone, data?.company?.email, data?.company?.website].filter(Boolean).join(" · ")}</p></div></section>
    <section className="program-terms-summary"><div><span>PACKAGE TERMS</span><strong>Inclusions, exclusions and cancellation policy</strong><p>Version {data?.packageTerms?.version || "—"} · {data?.packageTerms?.sections?.reduce((total, section) => total + section.items.length, 0) || 0} points · Added to every new program PDF</p></div>{(permissions.has("manageTerms") || permissions.has("edit")) && <button type="button" disabled={busy || loading} onClick={editTerms}>Manage terms</button>}</section>
    <section className="program-list-card"><div className="program-list-heading"><div><h2>Saved tour programs</h2><span>{data?.total ?? 0} programs</span></div><button type="button" disabled={loading || busy} onClick={() => setRefresh((value) => value + 1)}>Refresh</button></div>
      <form className="program-filters" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); setPage(1); }}><label>Find a program<input type="search" value={search} placeholder="Program name, tour or destination" onChange={(event) => setSearch(event.target.value)} /></label><label>Status<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All statuses</option><option value="saved">Saved</option><option value="draft">Draft</option></select></label><button type="submit">Search</button></form>
      {loading && <p className="program-loading" role="status">Loading tour programs…</p>}
      <div className="program-table-wrap"><table className="program-table"><thead><tr><th>Program</th><th>Tour</th><th>Duration</th><th>Travellers</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{data?.programs.map((program) => <tr key={program._id}><td data-label="Program"><strong>{program.programName}</strong><small>{program.programId}</small></td><td data-label="Tour">{program.tourName}</td><td data-label="Duration">{program.duration.days} days / {program.duration.nights} nights</td><td data-label="Travellers">{program.travellers}</td><td data-label="Status"><span className={`program-status ${program.status}`}>{program.status}</span></td><td data-label="Updated">{dateTime(program.updatedAt)}</td><td data-label="Actions"><div className="program-row-actions">{permissions.has("export") && <><button disabled={busy} onClick={() => void preview(program)}>Preview</button><button disabled={busy} onClick={() => void share(program)}>Share</button><button disabled={busy} onClick={() => void download(program)}>PDF</button><button disabled={busy} title="Visual copy; text is not editable" onClick={() => void downloadWord(program)}>Word</button></>}{permissions.has("edit") && <button disabled={busy} onClick={() => editProgram(program)}>Edit</button>}{permissions.has("delete") && <button className="program-danger" disabled={busy} onClick={() => void remove(program)}>Delete</button>}</div></td></tr>)}</tbody></table></div>
      {!loading && !data?.programs.length && <p className="program-empty">No tour programs match these filters.</p>}
      <div className="program-pagination"><button disabled={loading || page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {data?.page || page} of {data?.pages || 1}</span><button disabled={loading || page >= (data?.pages || 1)} onClick={() => setPage((value) => value + 1)}>Next</button></div>
    </section>
  </section>;
}

function ProgramEditor({ form, company, currentPackageTerms, itineraries, itinerariesLoading, itinerariesError, editing, busy, error, notice, dirty, permissions, onChange, onOpenItineraries, onWatermarkFile, onHeaderImageFile, onDayChange, onDayPlaceSearchChange, onSelectDayRoute, onDayRouteFilterChange, onStartDateChange, onChooseDayItinerary, onRemoveDayItinerary, onDayCountChange, onAddDay, onRemoveDay, onMoveDay, onAddQuotation, onQuotationChange, onRemoveQuotation, onAddHotel, onHotelChange, onRemoveHotel, onSave, onCancel }) {
  const canSave = permissions.has(editing ? "edit" : "create");
  const packageTerms = editing ? form.packageTerms : currentPackageTerms;
  const savedRoutes = [...new Map(itineraries.map((entry) => [routeKey(entry.from, entry.to), entry])).values()];
  return <section className="programs-workspace program-editor">
    <header className="programs-heading"><div><span className="programs-eyebrow">{editing ? `${editing.programId} / VERSION ${editing.version}` : "NEW TOUR PROGRAM"}</span><h1>{editing ? "Edit tour program" : "Create tour program"}</h1><p>{editing ? `Package terms version ${form.packageTerms?.version || "—"} is saved with this program.` : `Package terms version ${currentPackageTerms?.version || "—"} will be saved with this program and included in its PDF.`}</p></div><div className="program-heading-actions">{(permissions.has("create") || permissions.has("edit") || permissions.has("delete")) && <button type="button" disabled={busy} onClick={onOpenItineraries}>Add Itinerary</button>}<button type="button" disabled={busy} onClick={onCancel}>Back to programs</button></div></header>
    {error && <p className="program-alert program-alert-error" role="alert">{error}</p>}{notice && <p className="program-alert program-alert-success" role="status">{notice}</p>}
    <form onSubmit={(event) => event.preventDefault()}>
      <section className="program-form-card program-company-details"><div className="program-card-heading"><div><span>COMPANY PROFILE</span><h2>Company details</h2></div><img src="/logo.webp" alt={`${company.name || "Company"} logo`} /></div><dl><div><dt>Company name</dt><dd>{company.name || "—"}</dd></div><div><dt>Address</dt><dd>{company.address || "—"}</dd></div><div><dt>Contact</dt><dd>{company.phone || "—"}</dd></div><div><dt>Email</dt><dd>{company.email || "—"}</dd></div><div><dt>Website</dt><dd>{company.website || "—"}</dd></div></dl></section>
      <section className="program-form-card"><div className="program-card-heading"><div><span>TOUR DETAILS</span><h2>Enter tour details</h2></div></div><div className="program-form-grid"><label>Tour name<input required maxLength={160} value={form.tourName} onChange={(event) => onChange("tourName", event.target.value)} placeholder="Enter tour name" /></label><label>Program title<input required maxLength={160} value={form.programName} onChange={(event) => onChange("programName", event.target.value)} placeholder="Enter package or program title" /></label><label>Tour starting date <small>(optional)</small><input type="date" value={form.startDate} onChange={(event) => onStartDateChange(event.target.value)} /></label><label>Number of travellers<input type="number" min="1" max="100000" value={form.travellers} onChange={(event) => onChange("travellers", Number(event.target.value))} /></label></div></section>
      <section className="program-form-card"><div className="program-card-heading"><div><span>TOUR DURATION</span><h2>Select days and nights</h2><p>Choosing a day count creates or removes the matching day entries below.</p></div></div><div className="program-form-grid program-duration-grid"><label>Total tour days<select value={form.duration.days} onChange={(event) => onDayCountChange(Number(event.target.value))}>{Array.from({ length: 180 }, (_, index) => index + 1).map((days) => <option key={days} value={days}>{days} {days === 1 ? "day" : "days"}</option>)}</select></label><label>Total nights<select value={form.duration.nights} onChange={(event) => onChange("duration", { ...form.duration, nights: Number(event.target.value) })}>{Array.from({ length: form.duration.days + 1 }, (_, nights) => nights).map((nights) => <option key={nights} value={nights}>{nights} {nights === 1 ? "night" : "nights"}</option>)}</select></label></div></section>
      <section className="program-form-card"><div className="program-card-heading"><div><span>DESTINATIONS</span><h2>Tour route</h2><p>Add the destinations included in this package.</p></div></div><div className="program-destination-list">{(form.destinations || []).map((destination, index) => <div className="program-destination-row" key={`destination-${index}`}><label>Tour destination {index + 1}<input maxLength={100} value={destination} placeholder="e.g. Jaipur" onChange={(event) => onChange("destinations", form.destinations.map((item, i) => i === index ? event.target.value : item))} /></label><button type="button" className="program-danger" disabled={busy} onClick={() => onChange("destinations", form.destinations.filter((_, i) => i !== index))}>Remove</button></div>)}<button type="button" disabled={busy || (form.destinations || []).length >= 30} onClick={() => onChange("destinations", [...(form.destinations || []), ""])}>+ Add destination</button></div></section>
      <section className="program-form-card">
        <div className="program-card-heading"><div><span>DAY BY DAY</span><h2>Tour itinerary</h2><p>{form.days.length} day entries · Add requirements and destination details for each day.</p></div><button type="button" disabled={busy || form.days.length >= 180} onClick={onAddDay}>+ Add day</button></div>
        <div className="program-days">{form.days.map((day, index) => <article className="program-day-card" key={`${index}:${day.dayNo}`}>
          <header><div><span>DAY {day.dayNo}</span><label className="program-day-date">Date<input type="date" value={day.date || ""} onChange={(event) => onDayChange(index, "date", event.target.value)} disabled={busy} /></label></div><div className="program-day-actions"><button type="button" title="Move earlier" aria-label={`Move ${day.title || `Day ${day.dayNo}`} earlier`} disabled={busy || index === 0} onClick={() => onMoveDay(index, -1)}>↑</button><button type="button" title="Move later" aria-label={`Move ${day.title || `Day ${day.dayNo}`} later`} disabled={busy || index === form.days.length - 1} onClick={() => onMoveDay(index, 1)}>↓</button><button type="button" className="program-danger" disabled={busy || form.days.length <= 1} onClick={() => onRemoveDay(index)}>Delete</button></div></header>
          <div className="program-form-grid">
            <div className="program-requirements-block">
              <label className="program-day-requirements">Day-wise requirements
                <span className="program-day-color-control">Text color<input type="color" aria-label={`Day ${day.dayNo} requirements text color`} value={day.requirementsColor || "#173b35"} disabled={busy} onChange={(event) => onDayChange(index, "requirementsColor", event.target.value)} /></span>
                <textarea rows="5" maxLength={5000} value={day.requirements || ""} onChange={(event) => onDayChange(index, "requirements", event.target.value)} placeholder="Select a saved itinerary below, then add or edit this day’s requirements here." style={{ color: day.requirementsColor || "#173b35" }} />
              </label>
              <div className="program-day-filter">
                <div className="program-day-filter-heading"><strong>Filter saved itineraries</strong>{day.itinerary && <button type="button" className="program-danger" disabled={busy} onClick={() => onRemoveDayItinerary(index)}>Remove selected itinerary</button>}</div>
                <div className="program-day-filter-fields">
                  {(() => {
                    const query = locationKey(day.itineraryPlaceSearch);
                    const matches = savedRoutes.filter((entry) => !query || locationKey(entry.from).includes(query) || locationKey(entry.to).includes(query));
                    return <>
                      <label>Place search<input type="search" value={day.itineraryPlaceSearch || ""} disabled={busy} onChange={(event) => onDayPlaceSearchChange(index, event.target.value)} placeholder="Search a city or place" /></label>
                      <label>Matching From → To<select value={day.itineraryRouteSearch || ""} disabled={busy || itinerariesLoading || !matches.length} onChange={(event) => onSelectDayRoute(index, event.target.value)}><option value="">{matches.length ? "Choose a route" : "No route matches this place"}</option>{matches.map((entry) => <option key={routeKey(entry.from, entry.to)} value={routeKey(entry.from, entry.to)}>{routeLabel(entry.from, entry.to)}</option>)}</select></label>
                      {!itinerariesLoading && day.itineraryPlaceSearch && !matches.length && <p className="program-itinerary-hint">No saved route contains this place.</p>}
                    </>;
                  })()}
                  <label>From<input list={`itinerary-from-${day.dayNo}`} maxLength={120} value={day.itineraryFrom || ""} disabled={busy} onChange={(event) => onDayRouteFilterChange(index, "itineraryFrom", event.target.value)} placeholder="Starting location" /><datalist id={`itinerary-from-${day.dayNo}`}>{[...new Set(itineraries.map((entry) => entry.from))].map((value) => <option key={value} value={value} />)}</datalist></label>
                  <label>To<input list={`itinerary-to-${day.dayNo}`} maxLength={120} value={day.itineraryTo || ""} disabled={busy} onChange={(event) => onDayRouteFilterChange(index, "itineraryTo", event.target.value)} placeholder="Destination" /><datalist id={`itinerary-to-${day.dayNo}`}>{[...new Set(itineraries.map((entry) => entry.to))].map((value) => <option key={value} value={value} />)}</datalist></label>
                </div>
                {itinerariesLoading && <p className="program-itinerary-hint" role="status">Loading saved itinerary options…</p>}
                {itinerariesError && <p className="program-alert program-alert-error" role="alert">{itinerariesError}</p>}
                {!itinerariesLoading && !itinerariesError && (!day.itineraryFrom || !day.itineraryTo) && <p className="program-itinerary-hint">Choose both locations to see matching messages.</p>}
                {day.itineraryFrom && day.itineraryTo && (() => {
                  const fromKey = locationKey(day.itineraryFrom), toKey = locationKey(day.itineraryTo);
                  const matches = itineraries.filter((entry) => locationKey(entry.from) === fromKey && locationKey(entry.to) === toKey);
                  const selectedId = matches.some((entry) => entry._id === day.itinerary?.itineraryId) ? day.itinerary.itineraryId : "";
                  return <>
                    <label className="program-day-itinerary-picker">Matching messages<select value={selectedId} disabled={busy || itinerariesLoading || !matches.length} onChange={(event) => onChooseDayItinerary(index, event.target.value)}><option value="">{matches.length ? "Choose a saved itinerary" : "No saved itinerary matches this route"}</option>{matches.map((entry) => <option key={entry._id} value={entry._id}>{entry.message.length > 150 ? `${entry.message.slice(0, 147)}…` : entry.message}</option>)}</select></label>
                    {!matches.length && !itinerariesLoading && <p className="program-itinerary-hint">No saved message matches this route.</p>}
                  </>;
                })()}
              </div>
            </div>
            <label>Day destination
              <span className="program-day-color-control">Text color<input type="color" aria-label={`Day ${day.dayNo} destination text color`} value={day.destinationColor || "#173b35"} disabled={busy} onChange={(event) => onDayChange(index, "destinationColor", event.target.value)} /></span>
              <input maxLength="120" value={day.destination || ""} onChange={(event) => onDayChange(index, "destination", event.target.value)} placeholder="Destination or city" style={{ color: day.destinationColor || "#173b35" }} />
            </label>
          </div>
        </article>)}</div>
      </section>
      <section className="program-form-card">
        <div className="program-card-heading"><div><span>PDF DESIGN</span><h2>PDF layout, header image and watermark</h2><p>The header image fills the A4 page width and is center-cropped to the selected height without stretching.</p></div></div>
        <div className="program-pdf-options">
          <label className="program-checkbox-row"><input type="checkbox" checked={Boolean(form.showCompanyHeader)} onChange={(event) => onChange("showCompanyHeader", event.target.checked)} /><span><strong>Include company branding in the PDF header</strong><small>Show the company logo, name and contact details at the top of each page.</small></span></label>
          <div className="program-watermark-grid">
            <label>Upload image at top of PDF<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={onHeaderImageFile} /><small>PNG, JPEG or WebP; maximum 1.5 MB. The image fills the A4 page width above the program title.</small></label>
            <label className="program-watermark-opacity">Image height<input type="range" min="10" max="120" step="1" value={form.pdfHeaderImageHeightMm} disabled={busy || !form.pdfHeaderImage} onChange={(event) => onChange("pdfHeaderImageHeightMm", Number(event.target.value))} /><small>10 mm <span>{form.pdfHeaderImageHeightMm} mm</span> 120 mm</small></label>
          </div>
          {form.pdfHeaderImage && <div className="program-watermark-preview program-header-preview"><img src={form.pdfHeaderImage} alt="PDF header image preview" style={{ height: `${form.pdfHeaderImageHeightMm}px` }} /><button type="button" disabled={busy} onClick={() => onChange("pdfHeaderImage", "")}>Remove header image</button></div>}
          <div className="program-watermark-grid">
            <label>Upload watermark image<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={onWatermarkFile} /><small>PNG, JPEG or WebP; maximum 1.5 MB. It covers the full page on every page of the PDF preview and printout.</small></label>
            <label className="program-watermark-opacity">Watermark darkness<input type="range" min="5" max="45" step="5" value={form.watermarkOpacity} disabled={busy || !form.watermarkImage} onChange={(event) => onChange("watermarkOpacity", Number(event.target.value))} /><small>Light 5% <span>{form.watermarkOpacity}%</span> Dark 45%</small></label>
          </div>
          {form.watermarkImage && <div className="program-watermark-preview"><img src={form.watermarkImage} alt="Current watermark preview" /><button type="button" disabled={busy} onClick={() => onChange("watermarkImage", "")}>Remove watermark</button></div>}
        </div>
      </section>
      <section className="program-form-card"><div className="program-card-heading"><div><span>PRICING OPTIONS</span><h2>Quotation table</h2></div><label className="program-section-toggle"><input type="checkbox" checked={form.showQuotationTable} onChange={(event) => onChange("showQuotationTable", event.target.checked)} /><span>Show in PDF</span></label><button type="button" disabled={busy || form.quotations.length >= 100} onClick={onAddQuotation}>+ Add quotation row</button></div><div className="program-table-wrap"><table className="program-edit-table"><thead><tr><th>Number of persons</th><th>Cost per person (INR)</th><th>Transportation</th><th /></tr></thead><tbody>{form.quotations.map((row, index) => <tr key={index}><td><input type="number" min="1" max="100000" value={row.persons} onChange={(event) => onQuotationChange(index, "persons", Number(event.target.value))} /></td><td><input type="number" min="0" step="0.01" value={row.costPerPerson} onChange={(event) => onQuotationChange(index, "costPerPerson", event.target.value)} /></td><td><input maxLength={300} value={row.transportation} placeholder="Coach, train or flight" onChange={(event) => onQuotationChange(index, "transportation", event.target.value)} /></td><td><button type="button" className="program-danger" disabled={busy} onClick={() => onRemoveQuotation(index)}>Delete</button></td></tr>)}</tbody></table></div>{!form.quotations.length && <p className="program-empty">Add a quotation option when pricing is ready.</p>}</section>
      <section className="program-form-card"><div className="program-card-heading"><div><span>ACCOMMODATION</span><h2>Hotel details</h2></div><label className="program-section-toggle"><input type="checkbox" checked={form.showHotelDetails} onChange={(event) => onChange("showHotelDetails", event.target.checked)} /><span>Show in PDF</span></label><button type="button" disabled={busy || form.hotels.length >= 100} onClick={onAddHotel}>+ Add hotel</button></div><div className="program-table-wrap"><table className="program-edit-table"><thead><tr><th>Hotel name</th><th>Category</th><th>Duration of stay</th><th>Destination</th><th /></tr></thead><tbody>{form.hotels.map((row, index) => <tr key={index}><td><input maxLength={180} value={row.name} onChange={(event) => onHotelChange(index, "name", event.target.value)} /></td><td><select value={row.category} onChange={(event) => onHotelChange(index, "category", event.target.value)}><option value="">Choose category</option>{["3 Star", "4 Star", "5 Star", "Luxury", "Other"].map((category) => <option key={category}>{category}</option>)}</select></td><td><input maxLength={80} value={row.duration} placeholder="2 nights" onChange={(event) => onHotelChange(index, "duration", event.target.value)} /></td><td><input maxLength={120} value={row.destination} onChange={(event) => onHotelChange(index, "destination", event.target.value)} /></td><td><button type="button" className="program-danger" disabled={busy} onClick={() => onRemoveHotel(index)}>Delete</button></td></tr>)}</tbody></table></div>{!form.hotels.length && <p className="program-empty">Add hotel arrangements for this tour.</p>}</section>
      {editing?.history?.length > 0 && <section className="program-form-card"><div className="program-card-heading"><div><span>RECORD ACTIVITY</span><h2>Program edit history</h2></div></div><ol className="program-history">{[...editing.history].reverse().map((entry) => <li key={entry.version}><strong>Version {entry.version}</strong><span>{entry.action === "created" ? "Created" : "Updated"} as {entry.status}</span><small>{dateTime(entry.at)} · {entry.by?.name || entry.by?.email || "Team member"}</small></li>)}</ol></section>}
      <section className="program-form-card"><div className="program-card-heading"><div><span>BOTTOM DETAILS</span><h2>Additional notes and requirements</h2><p>These notes appear before the package terms in the generated document.</p></div></div><label className="program-full-label">Additional notes<textarea rows="5" maxLength={12000} value={form.additionalNotes} onChange={(event) => onChange("additionalNotes", event.target.value)} placeholder="Add any extra booking details or requirements for this package." /></label></section>
      <section className="program-form-card program-package-terms-preview"><div className="program-card-heading"><div><span>FINAL DOCUMENT SECTION</span><h2>Package terms and conditions</h2><p>These terms continue immediately after the last program section in the PDF when enabled.</p></div><label className="program-section-toggle"><input type="checkbox" checked={form.showPackageTerms} onChange={(event) => onChange("showPackageTerms", event.target.checked)} /><span>Show in PDF</span></label><span className="program-terms-version">{packageTerms?.version ? `Version ${packageTerms.version}` : "No saved terms"}</span></div>
        {packageTerms?.sections?.length ? <div className="program-terms-preview-sections">{packageTerms.sections.map((section) => <section key={section.key}><h3>{section.title}</h3>{section.items.length ? <ol>{section.items.map((item, index) => <li key={item.id || `${section.key}-${index}`}><span dangerouslySetInnerHTML={{ __html: cleanTermsMarkup(item.html) }} /></li>)}</ol> : <p className="program-empty">No points in this section.</p>}</section>)}</div> : <p className="program-empty">This saved program has no terms snapshot. New programs use the current package terms version automatically.</p>}
      </section>
      <footer className="program-editor-actions"><span>{dirty ? "Unsaved changes" : editing ? `Last updated ${dateTime(editing.updatedAt)}` : "Changes are saved only when you choose an action."}</span><div><button type="button" disabled={busy || !canSave} onClick={() => onSave("draft")}>{busy ? "Saving…" : "Save draft"}</button><button type="button" className="program-primary" disabled={busy || !canSave} onClick={() => onSave("saved")}>{busy ? "Saving…" : "Save program"}</button></div></footer>
    </form>
  </section>;
}

function cleanTermsMarkup(markup) {
  const parsed = new DOMParser().parseFromString(String(markup || ""), "text/html");
  const allowed = new Set(["b", "strong", "i", "em", "u", "br", "span"]);
  const escape = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const render = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return escape(node.nodeValue || "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const tag = node.tagName.toLowerCase(), children = [...node.childNodes].map(render).join("");
    if (tag === "br") return "<br>";
    if (tag === "p" || tag === "div") return `${children}<br>`;
    if (tag === "span") {
      const color = normalizeTermColor(node.getAttribute("data-color") || node.style.color);
      return color ? `<span data-color="${color}">${children}</span>` : children;
    }
    return allowed.has(tag) ? `<${tag}>${children}</${tag}>` : children;
  };
  return [...parsed.body.childNodes].map(render).join("").replace(/(?:<br>)+$/g, "").slice(0, 1600);
}

function RichTextField({ value, onChange, disabled, label }) {
  const editor = useRef(null);
  useEffect(() => {
    if (editor.current && document.activeElement !== editor.current) {
      const safe = cleanTermsMarkup(value);
      if (editor.current.innerHTML !== safe) editor.current.innerHTML = safe;
    }
  }, [value]);
  function format(command) {
    if (!editor.current || disabled) return;
    editor.current.focus();
    document.execCommand(command, false);
    const safe = cleanTermsMarkup(editor.current.innerHTML);
    if (editor.current.innerHTML !== safe) editor.current.innerHTML = safe;
    onChange(safe);
  }
  function input(event) {
    const raw = event.currentTarget.innerHTML, safe = cleanTermsMarkup(raw);
    if (raw !== safe) event.currentTarget.innerHTML = safe;
    onChange(safe);
  }
  function formatColor(color) {
    if (!editor.current || disabled) return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !editor.current.contains(selection.anchorNode) || !editor.current.contains(selection.focusNode)) return;
    const range = selection.getRangeAt(0), span = document.createElement("span");
    span.dataset.color = color;
    span.append(range.extractContents());
    range.insertNode(span);
    selection.removeAllRanges();
    const next = document.createRange(); next.selectNodeContents(span); selection.addRange(next);
    input({ currentTarget: editor.current });
  }
  return <div className="program-rich-field">
    <div className="program-rich-toolbar" role="toolbar" aria-label={`${label} formatting`}>
      <button type="button" disabled={disabled} aria-label="Bold" title="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => format("bold")}><strong>B</strong></button>
      <button type="button" disabled={disabled} aria-label="Italic" title="Italic" onMouseDown={(event) => event.preventDefault()} onClick={() => format("italic")}><em>I</em></button>
      <button type="button" disabled={disabled} aria-label="Underline" title="Underline" onMouseDown={(event) => event.preventDefault()} onClick={() => format("underline")}><u>U</u></button>
      <span className="program-rich-color-label">Text color</span>
      {termColors.map((color, index) => <button key={color} type="button" className="program-rich-color-button" disabled={disabled} aria-label={`Set text color ${index + 1}`} title={`Text color ${color}`} onMouseDown={(event) => event.preventDefault()} onClick={() => formatColor(color)}><span style={{ backgroundColor: color }} /></button>)}
    </div>
    <div ref={editor} className="program-rich-editor" role="textbox" aria-label={label} aria-multiline="true" contentEditable={!disabled} suppressContentEditableWarning dangerouslySetInnerHTML={{ __html: cleanTermsMarkup(value) }} onInput={input} />
  </div>;
}

function PackageTermsEditor({ sections, version, busy, dirty, error, notice, onSectionChange, onItemChange, onAddItem, onRemoveItem, onSave, onReset, onCancel }) {
  return <section className="programs-workspace program-terms-editor">
    <header className="programs-heading"><div><span className="programs-eyebrow">DOCUMENT SETTINGS / VERSION {version || "—"}</span><h1>Package terms and conditions</h1><p>These terms are added after all itinerary, pricing and hotel details in each new program PDF.</p></div><button type="button" disabled={busy} onClick={onCancel}>Back to programs</button></header>
    {error && <p className="program-alert program-alert-error" role="alert">{error}</p>}{notice && <p className="program-alert program-alert-success" role="status">{notice}</p>}
    <p className="program-terms-note">Changes apply to programs created after saving. Existing saved programs keep their own terms.</p>
    {sections.map((section, sectionIndex) => <section className="program-form-card program-terms-section" key={section.key}>
      <div className="program-card-heading"><div><span>FINAL DOCUMENT SECTION {sectionIndex + 1}</span><h2>{section.key === "inclusions" ? "Package inclusions" : section.key === "exclusions" ? "Exclusions" : "Cancellation policy"}</h2></div><button type="button" disabled={busy || section.items.length >= 100} onClick={() => onAddItem(sectionIndex)}>+ Add point</button></div>
      <label className="program-terms-title">Section heading<input maxLength={100} value={section.title} onChange={(event) => onSectionChange(sectionIndex, { title: event.target.value })} /></label>
      <ol className="program-terms-list">{section.items.map((item, itemIndex) => <li key={item.id}>
        <span className="program-terms-number">{itemIndex + 1}</span>
        <RichTextField value={item.html} onChange={(html) => onItemChange(sectionIndex, itemIndex, html)} disabled={busy} label={`${section.title} point ${itemIndex + 1}`} />
        <button type="button" className="program-danger" disabled={busy} onClick={() => onRemoveItem(sectionIndex, itemIndex)}>Delete</button>
      </li>)}</ol>
      {!section.items.length && <p className="program-empty">No points in this section. Add a point to include text in new program PDFs.</p>}
    </section>)}
    <footer className="program-editor-actions"><span>{dirty ? "Unsaved package terms" : "Saved terms are versioned with each new program."}</span><div><button type="button" disabled={busy} onClick={onReset}>Reset to Default</button><button type="button" className="program-primary" disabled={busy || !dirty} onClick={onSave}>{busy ? "Saving…" : "Save terms"}</button></div></footer>
  </section>;
}
