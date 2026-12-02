import assert from "node:assert/strict";
import { act, createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { Window } from "happy-dom";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
const browser = new Window({ url: "http://localhost/technical/data-control?view=enquiries" });
const previous = new Map(), calls = [];
const originals = { window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
for (const [key, value] of Object.entries(originals)) { previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); }
const originalFetch = globalThis.fetch;
const setInterval = browser.setInterval.bind(browser);
let pollUsage;
browser.setInterval = (callback, milliseconds, ...args) => {
  if (milliseconds === 5000) pollUsage = callback;
  return setInterval(callback, milliseconds, ...args);
};
const record = { _id: "507f1f77bcf86cd799439011", reference: "UI-CLOSED", name: "UI Test Guest", status: "CLOSED", receivedAt: "2024-01-15T09:00:00.000Z", storageBytes: 512 };
const backup = { _id: "12345678-1234-1234-1234-123456789abc", section: "all", reason: "manual", status: "verified", bytes: 1024, records: 1, files: 0, createdAt: "2026-11-15T09:00:00Z" };
const fixturePolicy = { frequency: "daily", backupRetentionDays: 30, retentionDays: 90, cleanupEnabled: false, cleanupSections: ["enquiries", "notifications"], nextBackupAt: "2026-11-16T09:00:00Z" };
let attachmentBytes = 512;
globalThis.fetch = async (input, options = {}) => {
  const { pathname: path, searchParams } = new URL(String(input), "http://localhost"), body = options.body ? JSON.parse(options.body) : null; calls.push({ path, method: options.method || "GET", body });
  let response;
  if (path.endsWith("/preview")) response = { id: "preview-test", action: "delete", count: 1, bytes: 512, from: "2024-01-01", to: "2024-01-31" };
  else if (path.endsWith("/records/execute")) response = { changed: 1, skipped: 0, backupId: backup._id };
  else if (path.includes("/records/")) response = { records: [record], total: 1, bytes: 512, pages: 1, page: 1, fields: ["reference", "name", "status", "receivedAt"], protected: false };
  else if (path.endsWith("/storage")) {
    const uploadedFilesBytes = attachmentBytes + 25, usedBytes = 1048064 + uploadedFilesBytes;
    const locations = [
      { id: "database", label: "Database", location: "MongoDB · Data and indexes", bytes: 1048064 },
      { id: "uploads", label: "External uploads", location: "Server · Uploads folder", bytes: uploadedFilesBytes, fileCount: 26 },
      { id: "staff", label: "Staff photos", location: "MongoDB · staff", includedIn: "database", bytes: 256, fileCount: 1 },
    ];
    const location = searchParams.get("location") || "uploads", page = Number(searchParams.get("page")), staff = location === "staff";
    const files = staff ? [{ id: "photo", name: "EI-0123456789AB.jpg", bytes: 256 }] : page === 2 ?
      [{ id: "page-two", name: "page-two.txt", bytes: 1 }] : [{ id: "guest", name: "enquiries/guest.pdf", bytes: attachmentBytes }];
    response = {
      capacityBytes: 524288000, usedBytes, availableBytes: 524288000 - usedBytes,
      databaseBytes: 1048064, databaseDocumentBytes: 512, databaseIndexBytes: 0, uploadedFilesBytes,
      embeddedUploadBytes: 256, backupBytes: 0, percent: .2, status: "green", warnings: [],
      measuredAt: "2026-11-15T09:00:00Z", persistentBackupDirectoryConfigured: true,
      locations, filePage: { location, files, total: staff ? 1 : 26, page, pages: staff ? 1 : 2 },
    };
  }
  else if (path.endsWith("/statistics")) response = { points: [] };
  else if (path.endsWith("/policy")) response = body || fixturePolicy;
  else if (path.endsWith("/backups")) response = { backups: [backup], total: 1, page: 1 };
  else if (path.endsWith("/audit") || path.endsWith("/reports")) response = { records: [], total: 0, page: 1 };
  else throw new Error(`Unexpected UI API request: ${path}`);
  return new Response(JSON.stringify(response), { status: 200, headers: { "Content-Type": "application/json" } });
};
const { createRoot } = await import("react-dom/client"), container = browser.document.createElement("div"); browser.document.body.append(container); const root = createRoot(container);
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
const click = async text => { const button = [...container.querySelectorAll("button")].find(item => item.textContent.trim() === text); assert.ok(button, `Button exists: ${text}`); await act(async () => button.click()); await settle(); return button; };
try {
  const { default: DataControl } = await server.ssrLoadModule("/src/Common/data-control/DataControl.jsx");
  const { panelSections, panelSection } = await server.ssrLoadModule("/src/Common/panel/panelNavigation.js"); assert.ok(panelSections["data-control"].technical); assert.equal(panelSection("/technical/data-control", "/technical"), "data-control");
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ["/technical/data-control?view=enquiries"] }, createElement(DataControl)))); await settle();
  assert.match(container.textContent, /UI-CLOSED/); assert.equal(container.querySelectorAll('.dc-tabs button').length, 7);
  const checkbox = container.querySelector('input[aria-label="Select 507f1f77bcf86cd799439011"]'); await act(async () => checkbox.click());
  await click("Delete selected"); assert.ok(container.querySelector("dialog[open]")); assert.match(container.querySelector("dialog").textContent, /Records selected1/); assert.match(container.querySelector("dialog").textContent, /512 B/);
  assert.ok(!calls.some(call => call.path.endsWith("/records/execute")), "preview never executes deletion");
  await click("Cancel"); assert.equal(container.querySelector("dialog"), null);
  await click("Delete selected"); await click("Back up & delete"); assert.equal(calls.filter(call => call.path.endsWith("/records/execute")).length, 1); assert.equal(calls.find(call => call.path.endsWith("/records/execute")).body.confirm, true);
  await click("Storage & Backup Management"); assert.match(container.textContent, /Storage overview/); assert.match(container.textContent, /first scheduled measurement/); assert.match(container.textContent, /Backup management/);
  const progress = container.querySelector('[role="progressbar"]'); assert.equal(progress.getAttribute("aria-valuenow"), "0.2");
  const usageTable = container.querySelector('table[aria-label="Usage by storage location"]');
  assert.match(usageTable.textContent, /MongoDB · staff · Included in database/);
  assert.match(container.querySelector('table[aria-label="File sizes in External uploads"]').textContent, /enquiries\/guest\.pdf512 B/);
  assert.equal(typeof pollUsage, "function");
  const historyReads = calls.filter(call => call.path.endsWith("/statistics")).length;
  attachmentBytes = 4096;
  await act(async () => pollUsage()); await settle();
  assert.match(container.querySelector('table[aria-label="File sizes in External uploads"]').textContent, /4\.0 KB4,096 bytes/);
  assert.equal(calls.filter(call => call.path.endsWith("/statistics")).length, historyReads, "live usage refresh does not reload historical measurements");
  await click("Next files");
  assert.match(container.textContent, /Page 2 of 2/);
  assert.match(container.textContent, /page-two\.txt/);
  const locationSelect = container.querySelector(".dc-file-heading select");
  await act(async () => {
    locationSelect.value = "staff";
    locationSelect.dispatchEvent(new browser.Event("change", { bubbles: true }));
  });
  await settle();
  assert.match(container.querySelector('table[aria-label="File sizes in Staff photos"]').textContent, /EI-0123456789AB\.jpg256 B/);
  await click("Total"); assert.ok(container.querySelector(".dc-breakdown")); await click("Monthly");
  await click("Restore"); const dialog = container.querySelector("dialog"); assert.match(dialog.textContent, /Existing production records/); const restoreButton = [...dialog.querySelectorAll("button")].find(button => button.textContent.includes("Create safety backup")); assert.ok(restoreButton.disabled); assert.equal(dialog.querySelector("button").disabled, false, "restore can be cancelled before typing confirmation");
  await click("Cancel"); assert.ok(!calls.some(call => call.path.endsWith("/restore")), "cancelled restore never reaches server");
  console.log("Data Control UI passed: navigation, live measurement display, charts, selection, backup-gated confirmation, cancellation and restore warning.");
} finally {
  await act(async () => root.unmount()); globalThis.fetch = originalFetch; await server.close(); await browser.happyDOM.close();
  for (const [key, descriptor] of previous) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
}
