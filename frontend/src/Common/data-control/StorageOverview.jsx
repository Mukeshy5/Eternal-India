import { useEffect, useState } from "react";
import { api } from "../api";
import "./data-control.css";

const base = "/technical/data-control";
const usageRefreshSeconds = 5;
const periods = [["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"], ["year", "Yearly"], ["total", "Total"]];

export const formatBytes = value => value === null || value === undefined ? "—" : value < 1024 ? `${value} B` : value < 1048576 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1048576).toFixed(2)} MB`;
export const dateTime = (value, timeStyle = "short") => value ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle }) : "—";

export default function StorageOverview({ onUnauthorized, compact = false, refreshKey = 0 }) {
  const [measurement, setMeasurement] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [fileFilter, setFileFilter] = useState({ location: "", page: 1 });
  const query = new URLSearchParams({ page: fileFilter.page });
  if (fileFilter.location) query.set("location", fileFilter.location);
  const usagePath = `${base}/storage?${query}`;

  useEffect(() => {
    const controller = new AbortController();
    let measuring = false;
    async function refreshUsage() {
      if (measuring || document.hidden) return;
      measuring = true;
      try {
        const current = await api(usagePath, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!Number.isFinite(current.capacityBytes) || !Number.isFinite(current.usedBytes) || !Array.isArray(current.warnings) ||
            !Array.isArray(current.locations) || !Array.isArray(current.filePage?.files)) {
          throw new Error("The server returned an incomplete storage measurement.");
        }
        setMeasurement({ usage: current, path: usagePath });
        setError("");
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure.status === 401 || failure.status === 403) setMeasurement(null);
        setError(failure.message);
        if (failure.status === 401) onUnauthorized?.();
      } finally {
        measuring = false;
      }
    }
    void refreshUsage();
    const timer = window.setInterval(refreshUsage, usageRefreshSeconds * 1000);
    document.addEventListener("visibilitychange", refreshUsage);
    window.addEventListener("online", refreshUsage);
    if (compact) window.addEventListener("panel:data-changed", refreshUsage);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshUsage);
      window.removeEventListener("online", refreshUsage);
      if (compact) window.removeEventListener("panel:data-changed", refreshUsage);
    };
  }, [usagePath, revision, refreshKey, onUnauthorized, compact]);

  const usage = measurement?.usage;
  const filePage = measurement?.path === usagePath ? usage.filePage : null;
  const percent = usage?.percent ?? 0;
  const cards = [
    ["Total capacity", usage?.capacityBytes, "Workspace storage budget"],
    ["Currently used", usage?.usedBytes, "Database allocation and server files"],
    ["Available storage", usage?.availableBytes, "Remaining workspace budget"],
    ["Database storage", usage?.databaseBytes, "Allocated data and indexes"],
    ["Uploaded files", usage && usage.uploadedFilesBytes + usage.embeddedUploadBytes, "Server uploads and MongoDB files"],
    ["Backup storage", usage?.backupBytes, "Stored archives on disk or in MongoDB"],
  ];
  const inventory = usage && <StorageInventory usage={usage} fileFilter={fileFilter} filePage={filePage} onFilter={setFileFilter} error={error} />;
  return <section className={`dc-overview ${compact ? "dc-overview-compact" : ""}`} aria-label="Storage overview">
    <div className="dc-heading"><div><span className="dc-eyebrow">DATA HEALTH · LIVE MONITORING</span><h2>Storage overview</h2><p>Usage refreshes every {usageRefreshSeconds} seconds while this tab is visible.</p></div><button type="button" onClick={() => setRevision(value => value + 1)}>↻ Refresh usage</button></div>
    {error && <p className="dc-alert dc-error" role="alert">{error} {usage ? "Showing the last successful measurement." : "Storage measurements are unavailable."}</p>}
    {!usage && !error && <p role="status">Measuring MongoDB and file storage…</p>}
    {usage && <><div className="dc-capacity"><div><strong>{formatBytes(usage.usedBytes)} <span>of {formatBytes(usage.capacityBytes)} used</span></strong><span className={`dc-status dc-${usage.status}`}>{percent >= 100 ? "Critical" : percent >= 90 ? "Urgent" : percent >= 80 ? "High usage" : percent >= 60 ? "Monitor usage" : "Healthy"} · {percent.toFixed(2)}%</span></div><div className={`dc-progress dc-${usage.status}`} role="progressbar" aria-label="Storage capacity used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)}><span style={{ width: `${Math.min(100, percent)}%` }} /></div><small>Last measured <time dateTime={usage.measuredAt}>{dateTime(usage.measuredAt, "medium")} IST</time></small></div>
      {!!usage.warnings.length && <p className="dc-alert" role="alert">Storage has reached {usage.warnings.at(-1)}%. Download verified backups and review historical data. New uploads and records are blocked when they cannot fit safely.</p>}
      {!usage.persistentBackupDirectoryConfigured && !compact && <p className="dc-alert">Production backups need a persistent backup directory. Ask your deployment administrator to configure DATA_CONTROL_BACKUP_DIR before enabling unattended production backups.</p>}
      <div className="dc-metrics">{cards.map(([title, bytes, hint]) => <article key={title}><small>{title}</small><strong>{formatBytes(bytes)}</strong><span>{hint}</span></article>)}</div>
      {compact ? <details className="dc-inventory-details"><summary>Storage locations and files</summary>{inventory}</details> : inventory}
      <StorageHistory usage={usage} revision={revision} refreshKey={refreshKey} onUnauthorized={onUnauthorized} />
    </>}
  </section>;
}

function StorageInventory({ usage, fileFilter, filePage, onFilter, error }) {
  const { locations, databaseDocumentBytes, databaseIndexBytes } = usage;
  const fileLocations = locations.filter(source => source.fileCount !== undefined);
  const selected = fileLocations.find(source => source.id === filePage?.location);
  return <div className="dc-inventory">
    <h3>Usage by storage location</h3>
    <div className="dc-table-wrap dc-storage-table">
      <table aria-label="Usage by storage location">
        <thead><tr><th scope="col">Storage location</th><th scope="col">Files</th><th scope="col">Used</th></tr></thead>
        <tbody>{locations.map(source => <tr key={source.id}>
          <th scope="row">{source.label}<small>{source.location}{source.includedIn === "database" && " · Included in database"}</small></th>
          <td>{source.fileCount?.toLocaleString("en-IN") ?? "—"}</td>
          <td title={`${source.bytes.toLocaleString("en-IN")} bytes`}>{formatBytes(source.bytes)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="dc-note">MongoDB measures {formatBytes(databaseDocumentBytes)} of document data and {formatBytes(databaseIndexBytes)} of allocated indexes. MongoDB file rows show stored payload sizes.</p>
    <div className="dc-heading dc-file-heading">
      <div><h3>File sizes</h3><p>{selected ? `${selected.label} · Largest first` : "Select a location to view its files."}</p></div>
      <label>Storage location
        <select value={fileFilter.location} onChange={event => onFilter({ location: event.target.value, page: 1 })}>
          <option value="">Largest file location</option>
          {fileLocations.map(source => <option value={source.id} key={source.id}>{source.label}</option>)}
        </select>
      </label>
    </div>
    {!filePage ? <p role="status">{error ? "File sizes are unavailable for this selection." : "Loading file sizes…"}</p> :
      filePage.files.length ? <div className="dc-table-wrap dc-storage-table">
        <table aria-label={`File sizes in ${selected?.label || "selected storage"}`}>
          <thead><tr><th scope="col">File</th><th scope="col">Size</th></tr></thead>
          <tbody>{filePage.files.map(file => <tr key={file.id}>
            <th scope="row" className="dc-file-name">{file.name}</th>
            <td>{formatBytes(file.bytes)}{file.bytes >= 1024 && <small>{file.bytes.toLocaleString("en-IN")} bytes</small>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="dc-empty">No files at this location.</div>}
    {filePage && filePage.total > 0 && <div className="dc-pagination">
      <span>{filePage.total.toLocaleString("en-IN")} files · Page {filePage.page} of {filePage.pages}</span>
      {filePage.pages > 1 && <>
        <button type="button" disabled={filePage.page <= 1} onClick={() => onFilter({ location: filePage.location, page: filePage.page - 1 })}>Previous files</button>
        <button type="button" disabled={filePage.page >= filePage.pages} onClick={() => onFilter({ location: filePage.location, page: filePage.page + 1 })}>Next files</button>
      </>}
    </div>}
  </div>;
}

function StorageHistory({ usage, revision, refreshKey, onUnauthorized }) {
  const [period, setPeriod] = useState("day");
  const [history, setHistory] = useState(null);
  const [focusId, setFocusId] = useState(null);
  useEffect(() => {
    if (period === "total") return;
    const controller = new AbortController();
    let loading = false;
    async function refreshHistory() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const result = await api(`${base}/statistics?period=${period}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!Array.isArray(result.points)) throw new Error("The server returned an incomplete storage history.");
        setHistory({ period, points: result.points });
      } catch (failure) {
        if (controller.signal.aborted) return;
        setHistory({ period, error: failure.message });
        if (failure.status === 401) onUnauthorized?.();
      } finally {
        loading = false;
      }
    }
    void refreshHistory();
    const timer = window.setInterval(refreshHistory, 60000);
    document.addEventListener("visibilitychange", refreshHistory);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshHistory);
    };
  }, [period, revision, refreshKey, onUnauthorized]);

  const current = history?.period === period ? history : null;
  const points = current?.points ?? [];
  const chart = points.map((point, index) => ({
    ...point,
    x: points.length === 1 ? 400 : 30 + index / (points.length - 1) * 740,
    y: 140 - Math.min(1, point.usedBytes / usage.capacityBytes) * 115,
  }));
  const focus = chart.find(point => point._id === focusId);
  return <div className="dc-chart">
    <div className="dc-heading">
      <div><h3>Storage over time</h3><p>{period === "total" ? "Current allocation by source" : "Peak measured usage per period · Asia/Kolkata"}</p></div>
      <div className="dc-segments" aria-label="Storage chart period">
        {periods.map(([key, title]) => <button type="button" aria-pressed={period === key} onClick={() => { setPeriod(key); setFocusId(null); }} key={key}>{title}</button>)}
      </div>
    </div>
    {period === "total" ? <div className="dc-breakdown">
      {usage.locations.filter(source => !source.includedIn).map(source => <div key={source.id}>
        <span>{source.label}</span>
        <div className="dc-progress"><span style={{ width: `${Math.min(100, source.bytes / usage.capacityBytes * 100)}%` }} /></div>
        <strong>{formatBytes(source.bytes)}</strong>
      </div>)}
    </div> : chart.length ? <>
      <svg viewBox="0 0 800 170" role="img" aria-label={`${period} storage usage chart`}>
        <line x1="30" y1="25" x2="770" y2="25" stroke="#e5edf4" strokeDasharray="5 5" />
        <text x="30" y="17">{formatBytes(usage.capacityBytes)} capacity</text>
        <line x1="30" y1="140" x2="770" y2="140" stroke="#dae5ef" />
        <polygon points={`30,140 ${chart.map(point => `${point.x},${point.y}`).join(" ")} 770,140`} fill="#e5f1fc" />
        <polyline points={chart.map(point => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#488dc6" strokeWidth="3" />
        {chart.map(point => <circle tabIndex={0} role="button" aria-label={`${dateTime(point._id)}: ${formatBytes(point.usedBytes)}`} onFocus={() => setFocusId(point._id)} onMouseEnter={() => setFocusId(point._id)} onClick={() => setFocusId(point._id)} key={point._id} cx={point.x} cy={point.y} r="5" fill="#488dc6"><title>{dateTime(point._id)}: {formatBytes(point.usedBytes)}</title></circle>)}
        <text x="30" y="163">{new Date(chart[0]._id).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</text>
        <text x="770" y="163" textAnchor="end">{new Date(chart.at(-1)._id).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</text>
      </svg>
      <p className="dc-chart-detail" aria-live="polite">{focus ? `${dateTime(focus._id)} · ${formatBytes(focus.usedBytes)} used · ${focus.samples} measurements` : "Hover or focus a point to inspect its measured usage."}</p>
    </> : <div className="dc-empty">{current?.error ?? (current ? "The first scheduled measurement will appear here." : "Loading storage history…")}</div>}
  </div>;
}
