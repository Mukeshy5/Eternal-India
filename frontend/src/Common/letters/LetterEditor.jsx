import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { indiaDate } from "../../../../shared/staff.js";
import { defaultLetterContent, employmentDuration, letterTypes } from "../../../../shared/employmentLetters.js";
import { usePanelNavigationGuard } from "../panel/PanelNavigationContext";
import LetterDocument from "./LetterDocument";
import LetterCertification from "./LetterCertification";
import LetterMark from "./LetterMark";

function Field({ label, error, children, wide }) {
  return <label className={`letter-field${wide ? " letter-field-wide" : ""}`}><span>{label}</span>{children}{error && <small role="alert">{error}</small>}</label>;
}

function EmployeePicker({ apiBase, onSelect, onError, disabled }) {
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), [data, setData] = useState(null), [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true);
    const timer = window.setTimeout(() => {
      api(`${apiBase}/letters/employees?${new URLSearchParams({ search, page: String(page) })}`, { signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) setData(result); })
        .catch((failure) => { if (!controller.signal.aborted) { setData(null); onError(failure); } })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [apiBase, search, page, onError]);
  return <div className="letter-employee-picker"><Field label="Search employee records"><input type="search" name="employeeSearch" maxLength={100} placeholder="Name, ID, designation or department" value={search} disabled={disabled} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></Field>
    {loading ? <p role="status">Loading employees…</p> : data && <><div className="letter-employee-results" aria-label="Select employee">{data.employees.map((person) => <button type="button" key={person._id} disabled={disabled} onClick={() => onSelect(person._id)}><span className="letter-avatar">{person.name.slice(0, 1)}</span><span><strong>{person.name}</strong><small>{person.employeeId} · {person.designation} · {person.department}</small></span><span className="letter-employee-status">{person.status}</span></button>)}{!data.total && <p>No matching employees. Add an employee in Staff Management first.</p>}</div>{data.pages > 1 && <div className="letter-pagination"><button type="button" disabled={disabled || page <= 1} onClick={() => setPage(page - 1)}>Previous employees</button><span>{page} / {data.pages}</span><button type="button" disabled={disabled || page >= data.pages} onClick={() => setPage(page + 1)}>Next employees</button></div>}</>}
  </div>;
}

export default function LetterEditor({ type, record, company, apiBase, busy, errors, canExport, canSaveCompany, onError, onSave, onPreview, onCancel, onSaveCompany }) {
  const [initial] = useState(() => record ? { ...record, company: { ...record.company, certificationImageId: record.company.certificationImageId || company.certificationImageId, signatureImageId: record.company.signatureImageId ?? company.signatureImageId ?? "", stampImageId: record.company.stampImageId ?? company.stampImageId ?? "" }, salary: String(record.salaryPaise / 100), requestKey: undefined } : {
    type, staffId: "", employee: null, company: { ...company }, issueDate: indiaDate(), joiningDate: "", lastWorkingDate: "", salary: "", salaryPeriod: "month", content: "", terms: "", responsibilities: "", performance: "", requestKey: crypto.randomUUID(),
  });
  const [values, setValues] = useState(initial), [selecting, setSelecting] = useState(false), [uploading, setUploading] = useState(false), [customContent, setCustomContent] = useState(!!record && record.content !== defaultLetterContent(record));
  const employeeRequest = useRef(null), alive = useRef(true);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  usePanelNavigationGuard(dirty, busy || selecting || uploading, "Discard the unsaved letter content?");
  useEffect(() => { alive.current = true; return () => { alive.current = false; employeeRequest.current?.abort(); }; }, []);
  const composed = { ...values, salaryPaise: Math.round(Number(values.salary || 0) * 100) };
  const content = customContent ? values.content : defaultLetterContent(composed);
  const payload = { ...values, ...(type === "joining" ? { terms: "" } : {}), ...(type === "experience" ? { responsibilities: "", performance: "" } : {}), content, ...(record ? { id: record._id, version: record.version } : {}) };
  function change(key, value) { setValues((current) => ({ ...current, [key]: value })); }
  function cancel() { if (!dirty || window.confirm("Discard the unsaved letter content?")) onCancel(); }
  async function selectEmployee(id) {
    employeeRequest.current?.abort(); const controller = new AbortController(); employeeRequest.current = controller; setSelecting(true);
    try {
      const result = await api(`${apiBase}/letters/employees/${id}`, { signal: controller.signal });
      if (!controller.signal.aborted) setValues((current) => ({ ...current, staffId: id, employee: result.employee, joiningDate: result.defaults.joiningDate, salary: String(result.defaults.salary), salaryPeriod: result.defaults.salaryPeriod }));
    } catch (failure) { if (!controller.signal.aborted) onError(failure); }
    finally { if (alive.current && !controller.signal.aborted) setSelecting(false); }
  }
  async function uploadCertification(event) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { onError(new Error("Upload a certification image up to 5 MB.")); return; }
    employeeRequest.current?.abort(); const controller = new AbortController(); employeeRequest.current = controller; setUploading(true);
    try {
      const body = new FormData(); body.append("certification", file);
      const result = await api(`${apiBase}/letters/certifications`, { method: "POST", body, signal: controller.signal });
      if (!controller.signal.aborted) setValues((current) => ({ ...current, company: { ...current.company, certificationImageId: result.imageId } }));
    } catch (error) { if (!controller.signal.aborted) onError(error); }
    finally { if (alive.current && !controller.signal.aborted) setUploading(false); }
  }
  async function uploadCompanyMark(event, kind) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { onError(new Error("Upload a signature or stamp image up to 5 MB.")); return; }
    employeeRequest.current?.abort(); const controller = new AbortController(); employeeRequest.current = controller; setUploading(true);
    try {
      const body = new FormData(); body.append("mark", file);
      const result = await api(`${apiBase}/letters/marks/${kind}`, { method: "POST", body, signal: controller.signal });
      if (!controller.signal.aborted) setValues((current) => ({ ...current, company: { ...current.company, [`${kind}ImageId`]: result.imageId } }));
    } catch (error) { if (!controller.signal.aborted) onError(error); }
    finally { if (alive.current && !controller.signal.aborted) setUploading(false); }
  }
  return <div className="letter-compose"><form className="letter-editor letter-card" aria-label={`${record ? "Edit" : "Generate"} ${letterTypes[type]}`} onSubmit={(event) => { event.preventDefault(); onSave(payload); }}>
    <div className="letter-card-heading"><div><span className="letter-eyebrow">{record ? record.letterNumber : "NEW DOCUMENT"}</span><h2>{record ? "Edit letter" : "Create a letter"}</h2></div><button type="button" onClick={cancel} disabled={busy || selecting || uploading}>Back to history</button></div>
    <fieldset disabled={busy || selecting || uploading}>
      <h3><span>01</span> Employee details</h3>
      {!record && !values.employee && <EmployeePicker apiBase={apiBase} onSelect={selectEmployee} onError={onError} disabled={busy || selecting} />}
      {selecting && <p role="status">Fetching employee details…</p>}
      {errors.staffId && <p className="letter-error" role="alert">{errors.staffId}</p>}
      {values.employee && <><div className="letter-selected-employee"><span className="letter-avatar">{values.employee.name.slice(0, 1)}</span><div><strong>{values.employee.name}</strong><p>{values.employee.employeeId}</p></div>{!record && <button type="button" onClick={() => change("employee", null)}>Change employee</button>}</div><div className="letter-form-grid"><Field label="Designation"><input value={values.employee.designation} readOnly /></Field><Field label="Department"><input value={values.employee.department} readOnly /></Field></div><p className="letter-hint">{record ? "Employee details are preserved from the issued letter." : "Details are fetched from Staff Management."}</p></>}
      <h3><span>02</span> Employment information</h3><div className="letter-form-grid">
        <Field label="Issue date" error={errors.issueDate}><input required name="issueDate" type="date" min="2000-01-01" max="2100-12-31" value={values.issueDate} onChange={(event) => change("issueDate", event.target.value)} /></Field>
        <Field label="Date of joining" error={errors.joiningDate}><input required name="joiningDate" type="date" min="2000-01-01" max="2100-12-31" value={values.joiningDate} onChange={(event) => change("joiningDate", event.target.value)} /></Field>
        {type === "experience" && <><Field label="Last working date" error={errors.lastWorkingDate}><input required name="lastWorkingDate" type="date" min={values.joiningDate || "2000-01-01"} max={values.issueDate || "2100-12-31"} value={values.lastWorkingDate} onChange={(event) => change("lastWorkingDate", event.target.value)} /></Field><Field label="Employment duration (inclusive)"><input readOnly value={employmentDuration(values.joiningDate, values.lastWorkingDate)} placeholder="Calculated from employment dates" /></Field></>}
      </div>
      <h3><span>03</span> Company details</h3>
      <p className="letter-hint">Company name and letterhead identity are applied from the saved company profile.</p>
      <div className="letter-form-grid">{[["address", "Company address", true, 600], ["phone", "Company phone", false, 200], ["website", "Website", false, 200]].map(([key, label, required, maxLength]) => <Field key={key} label={label} error={errors[`company.${key}`]} wide={key === "address"}>{key === "address" ? <textarea name={`company.${key}`} rows={3} required={required} maxLength={maxLength} value={values.company[key]} onChange={(event) => change("company", { ...values.company, [key]: event.target.value })} /> : <input name={`company.${key}`} required={required} maxLength={maxLength} value={values.company[key]} onChange={(event) => change("company", { ...values.company, [key]: event.target.value })} />}</Field>)}</div>
      <div className="letter-mark-settings"><strong>Joining-letter signature and stamp</strong><p className="letter-hint">Optional images appear beside the company authorization in joining letters. PNG, JPEG or WebP, up to 5 MB.</p><div className="letter-form-grid">{[["signature", "Authorized signature"], ["stamp", "Company stamp"]].map(([kind, label]) => {
        const key = `${kind}ImageId`, currentId = values.company[key] || "";
        return <div className="letter-mark-slot" key={kind}>{canSaveCompany ? <Field label={uploading ? `Uploading ${label.toLowerCase()}…` : `Upload ${label.toLowerCase()}`} error={errors[`company.${key}`]}><input type="file" name={kind} accept="image/png,image/jpeg,image/webp" onChange={(event) => uploadCompanyMark(event, kind)} /></Field> : <p className="letter-hint">{label} from company defaults</p>}{currentId && <div className="letter-mark-preview"><LetterMark imageId={currentId} apiBase={apiBase} alt={label} /></div>}{canSaveCompany && currentId !== (company[key] || "") && company[key] && <button type="button" className="letter-text-button" onClick={() => change("company", { ...values.company, [key]: company[key] })}>Use current company {kind}</button>}{canSaveCompany && currentId && <button type="button" className="letter-text-button" onClick={() => change("company", { ...values.company, [key]: "" })}>Remove {kind} from this letter</button>}</div>;
      })}</div></div>
      <div className="letter-certification-settings"><strong>Company certification</strong><LetterCertification imageId={values.company.certificationImageId} apiBase={apiBase} />{canSaveCompany && <Field label={uploading ? "Uploading certification…" : "Upload certification image"} error={errors["company.certificationImageId"]}><input type="file" name="certification" accept="image/png,image/jpeg,image/webp" onChange={uploadCertification} /></Field>}<p className="letter-hint">The same image is used in both letter footers. PNG, JPEG or WebP, up to 5 MB. Save company details to use it for future letters in both panels.</p></div>
      {canSaveCompany && <>{company.certificationImageId && company.certificationImageId !== values.company.certificationImageId && <button type="button" className="letter-text-button" onClick={() => change("company", { ...values.company, certificationImageId: company.certificationImageId })}>Use current company certification</button>}<button type="button" className="letter-text-button" onClick={() => onSaveCompany(values.company)}>Save company details for future letters</button></>}
      <h3><span>04</span> Letter content</h3><p className="letter-hint">Review and edit the wording before generation. Employment details also appear in the letter summary.</p>
      <Field label="Letter body" error={errors.content}><textarea name="content" rows={10} maxLength={16000} value={content} onChange={(event) => { setCustomContent(true); change("content", event.target.value); }} /></Field>
      {customContent && <p className="letter-hint">Custom wording is preserved when employment details change. Review dates, role and salary in the body before saving.</p>}
      {customContent && <button type="button" className="letter-text-button" onClick={() => { if (window.confirm("Replace the letter body with the standard wording using the current details?")) { setCustomContent(false); change("content", ""); } }}>Restore standard wording</button>}
      <div className="letter-editor-actions"><button type="submit" className="letter-primary" disabled={!values.employee}>{busy ? "Preparing document…" : record ? "Save changes & regenerate PDF" : "Generate & save letter"}</button>{canExport && <button type="button" disabled={!values.employee} onClick={() => onPreview(payload)}>Preview PDF</button>}</div>
      <p className="letter-hint">{record ? "Saving updates the document and PDF under the same reference number." : "The final reference number is assigned when the letter is saved."}</p>
    </fieldset>
  </form><aside className="letter-live-preview"><div className="letter-preview-label"><span>LIVE PREVIEW</span><small>A4 · Company letterhead</small></div><LetterDocument letter={{ ...composed, content }} apiBase={apiBase} draft /></aside></div>;
}
