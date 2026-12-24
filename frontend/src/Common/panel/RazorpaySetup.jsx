import { useEffect, useState } from "react";
import { api, apiUrl } from "../api";
import "../AdminTools.css";
import "./RazorpaySetup.css";

const emptySettings = { keyId: "", mode: "test", minAmount: "1", maxAmount: "500000", enabled: false, keySecretConfigured: false, webhookSecretConfigured: false, source: "environment" };

export default function RazorpaySetup({ apiBase, onUnauthorized }) {
  const [settings, setSettings] = useState(emptySettings);
  const [keySecret, setKeySecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [confirmLive, setConfirmLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const webhookUrl = new URL(apiUrl("/payments/webhook"), window.location.href).toString();

  useEffect(() => {
    const controller = new AbortController();
    api(`${apiBase}/razorpay-settings`, { signal: controller.signal }).then(({ settings: saved }) => {
      if (!controller.signal.aborted) setSettings({ ...saved, minAmount: String(saved.minAmount), maxAmount: String(saved.maxAmount) });
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      setError(failure.message);
      if (failure.status === 401) onUnauthorized();
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [apiBase, onUnauthorized]);

  function update(field, value) {
    setSettings((current) => ({ ...current, [field]: value }));
    setError("");
    setNotice("");
  }

  async function copyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy was blocked by the browser. Select and copy the webhook URL instead.");
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const result = await api(`${apiBase}/razorpay-settings`, {
        method: "PUT",
        maxRetries: 0,
        body: JSON.stringify({ mode: settings.mode, keyId: settings.keyId, keySecret, webhookSecret, minAmount: settings.minAmount, maxAmount: settings.maxAmount, confirmLive }),
      });
      setSettings({ ...result.settings, minAmount: String(result.settings.minAmount), maxAmount: String(result.settings.maxAmount) });
      setKeySecret("");
      setWebhookSecret("");
      setConfirmLive(false);
      setNotice(result.message);
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 401) onUnauthorized();
    } finally { setSaving(false); }
  }

  return <section className="admin-tools razorpay-setup">
    <header className="admin-tools-heading"><div><span className="dashboard-section-label">TECHNICAL PANEL / PAYMENTS</span><h1>Razorpay setup</h1><p>Connect Razorpay once, verify the keys, then manage online payment readiness here.</p></div><span className={`razorpay-status ${settings.enabled ? "is-ready" : "is-pending"}`}><i aria-hidden="true" />{settings.enabled ? "Checkout ready" : "Setup needed"}</span></header>

    <div className="razorpay-setup-grid">
      <form className="admin-tool-card admin-tool-form razorpay-credentials" onSubmit={submit}>
        <div className="razorpay-card-heading"><div><span className="dashboard-section-label">GATEWAY CREDENTIALS</span><h2>Connect your Razorpay account</h2></div>{!loading && <span className="razorpay-source">{settings.source === "panel" ? "Saved in this panel" : "Backend environment"}</span>}</div>
        {loading ? <p className="razorpay-loading" role="status">Loading current payment setup…</p> : <>
          <label className="admin-tool-field"><span>Razorpay mode</span><select value={settings.mode} onChange={(event) => { update("mode", event.target.value); setConfirmLive(false); }} disabled={saving}><option value="test">Test Mode · practice payments</option><option value="live">Live Mode · real payments</option></select></label>
          {settings.mode === "live" && <p className="razorpay-live-warning">Live Mode accepts real payments. Confirm the Test Mode checkout and webhook before switching.</p>}
          <label className="admin-tool-field"><span>Key ID</span><input type="text" autoComplete="off" spellCheck="false" required maxLength={200} placeholder={settings.mode === "test" ? "rzp_test_…" : "rzp_live_…"} value={settings.keyId} onChange={(event) => update("keyId", event.target.value)} disabled={saving} /></label>
          <label className="admin-tool-field"><span>Key Secret</span><input type="password" autoComplete="new-password" maxLength={256} placeholder={settings.keySecretConfigured ? "Saved securely · leave blank to keep" : "Paste the matching Key Secret"} value={keySecret} onChange={(event) => { setKeySecret(event.target.value); setError(""); setNotice(""); }} disabled={saving} /></label>
          <label className="admin-tool-field"><span>Webhook signing secret</span><input type="password" autoComplete="new-password" maxLength={256} placeholder={settings.webhookSecretConfigured ? "Saved securely · leave blank to keep" : "Paste the secret entered in Razorpay Webhooks"} value={webhookSecret} onChange={(event) => { setWebhookSecret(event.target.value); setError(""); setNotice(""); }} disabled={saving} /></label>
          <div className="razorpay-limit-grid"><label className="admin-tool-field"><span>Minimum amount (₹)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" required value={settings.minAmount} onChange={(event) => update("minAmount", event.target.value)} disabled={saving} /></label><label className="admin-tool-field"><span>Maximum amount (₹)</span><input type="number" inputMode="decimal" min="0.01" step="0.01" required value={settings.maxAmount} onChange={(event) => update("maxAmount", event.target.value)} disabled={saving} /></label></div>
          {settings.mode === "live" && <label className="razorpay-live-confirm"><input type="checkbox" checked={confirmLive} onChange={(event) => setConfirmLive(event.target.checked)} disabled={saving} /><span>I verified the live keys and understand that customers can make real payments.</span></label>}
          <p className="razorpay-secret-note">Secrets are encrypted on the backend. They are never returned to this page; blank secret fields keep the current values.</p>
          {error && <p className="admin-error" role="alert">{error}</p>}{notice && <p className="razorpay-success" role="status">{notice}</p>}
          <div className="admin-tool-actions"><button type="submit" className="dashboard-button dashboard-button-primary" disabled={saving || loading || settings.mode === "live" && !confirmLive}>{saving ? "Verifying with Razorpay…" : "Verify & save settings"}</button></div>
        </>}
      </form>

      <aside className="admin-tool-card razorpay-guide">
        <span className="dashboard-section-label">QUICK SETUP</span><h2>Finish setup in Razorpay</h2>
        <ol><li>Open <strong>Account & Settings → API Keys</strong> in your Razorpay Dashboard.</li><li>Create a Test Mode key and paste the matching Key ID and Key Secret here.</li><li>Open <strong>Webhooks</strong>, add this endpoint and choose a signing secret.</li><li>Enable <code>payment.captured</code>, <code>payment.failed</code>, <code>order.paid</code> and <code>refund.processed</code>. Add <code>payment.authorized</code> if you want authorization updates too.</li><li>Click <strong>Verify & save settings</strong>. The server checks the API keys before saving.</li></ol>
        <label className="admin-tool-field razorpay-webhook-field"><span>Webhook endpoint</span><span className="razorpay-copy-row"><input readOnly value={webhookUrl} onFocus={(event) => event.target.select()} aria-label="Razorpay webhook endpoint" /><button type="button" className="dashboard-button" onClick={() => void copyWebhookUrl()}>{copied ? "Copied" : "Copy"}</button></span></label>
        <p className="razorpay-guide-note">Use the same endpoint shown above and the same signing secret in Razorpay. Keep Test Mode selected until a real test payment and webhook delivery both succeed.</p>
      </aside>
    </div>
  </section>;
}
