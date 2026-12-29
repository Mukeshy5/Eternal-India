import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { act, createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";
import { Window } from "happy-dom";
import { readConfig } from "../../Backend/config/env.js";
import { connectDatabase } from "../../Backend/config/database.js";
import { ensureAdmin } from "../../Backend/lib/passwords.js";
import { createApp } from "../../Backend/app.js";
import { cookieHeader } from "./cookie-header.mjs";

const config = { ...readConfig(), databaseName: `eternal_india_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`, adminEmail: "invoice-ui@example.com", technicalEmail: "", adminPassword: "InvoiceUITest9" };
const { client, db } = await connectDatabase(config); await ensureAdmin(db, config);
const backend = createApp({ client, db, config, schedulerOptions: { intervalMs: 0 } }); await backend.decorationsReady;
const server = backend.app.listen(0, "127.0.0.1"); await once(server, "listening"); const origin = `http://127.0.0.1:${server.address().port}`;
const io = backend.enquirySystem.realtime.attach(server), vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
const win = new Window({ url: `${origin}/admin/invoices` }), previous = new Map(), nativeFetch = globalThis.fetch;
const createURL = URL.createObjectURL, revokeURL = URL.revokeObjectURL; let cookie = "", confirms = 0, invoiceEvents = 0; const downloads = [], wordExports = [];
let deleteGate, registerGate;
for (const [key, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) { previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); }
win.confirm = () => { confirms++; return true; }; win.HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
win.addEventListener("invoices-changed", () => invoiceEvents++);
URL.createObjectURL = (blob) => { if (blob.type.startsWith("application/msword")) wordExports.push(blob); return "blob:invoice-ui-test"; }; URL.revokeObjectURL = () => {};
globalThis.fetch = async (url, options = {}) => {
  if (typeof url === "string" && url.startsWith(`${origin}/`)) return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "Content-Type": "image/png" } });
  if (typeof url !== "string" || !url.startsWith("/api/")) return nativeFetch(url, options);
  if (options.method === "DELETE" && url.startsWith("/api/technical/invoices/")) await deleteGate;
  if (url.startsWith("/api/technical/invoices?")) await registerGate;
  const reply = await nativeFetch(origin + url, { ...options, headers: { ...options.headers, ...(cookie ? { Cookie: cookie } : {}) } });
  if (reply.headers.get("set-cookie")) cookie = cookieHeader(reply, cookie); return reply;
};
const { createRoot } = await import("react-dom/client"); const container = win.document.createElement("div"); win.document.body.append(container); const root = createRoot(container);
async function waitFor(check, label) {
  const end = Date.now() + 60000;
  while (Date.now() < end) { let result; await act(async () => { result = await check(); if (!result) await new Promise((done) => setTimeout(done, 80)); }); if (result) return; }
  assert.fail(`${label}: ${container.textContent.slice(-3000)}`);
}
const input = (name, value) => { const element = container.querySelector(`[name="${name}"]`); assert.ok(element, name); Object.getOwnPropertyDescriptor(element.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype, "value").set.call(element, value); element.dispatchEvent(new win.Event("input", { bubbles: true })); };
async function click(label, scope = container) { const target = [...scope.querySelectorAll("button")].find((button) => button.textContent.trim() === label); assert.ok(target, label); assert.equal(target.disabled, false, label); await act(async () => target.click()); }
async function submit() { await act(async () => container.querySelector(".invoice-form").dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }))); }
try {
  const reply = await globalThis.fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }) }); assert.equal(reply.status, 200);
  const { default: Admin } = await vite.ssrLoadModule("/src/Pages/Admin.jsx");
  async function render(panel) { await act(async () => root.render(createElement(MemoryRouter, { key: panel, initialEntries: [`/${panel}/invoices`] }, createElement(Admin, { technical: panel === "technical" })))); await waitFor(() => container.querySelector(".invoice-history") && !container.querySelector(".invoice-history").getAttribute("aria-busy").includes("true"), `${panel} invoice route`); }
  await render("admin"); assert.ok([...container.querySelectorAll(".panel-navigation button")].some((button) => button.textContent.endsWith("Billing / Invoice")));
  await click("+ Create invoice");
  await waitFor(() => !container.textContent.includes("Loading office addresses and GST numbers"), "invoice selectors loaded");
  const numberInput = container.querySelector('[name="invoiceNumber"]');
  assert.equal(numberInput.value, "");
  assert.equal(numberInput.required, true);
  assert.equal(numberInput.readOnly, false);
  assert.equal(container.querySelector(".invoice-letterhead .invoice-company-address").textContent, "Printout top address *");
  assert.equal(container.querySelector(".invoice-letterhead h2"), null, "regular invoices omit the INVOICE title");
  const addressReply = await globalThis.fetch("/api/admin/office-addresses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address: "Invoice UI Office, New Delhi" }) }); assert.equal(addressReply.status, 201); const address = (await addressReply.json()).address;
  const branchReply = await globalThis.fetch("/api/admin/office-addresses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address: "Invoice Bank Branch, Dwarka" }) }); assert.equal(branchReply.status, 201); const branch = (await branchReply.json()).address;
  const gstReply = await globalThis.fetch("/api/admin/gst", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gstNumber: "07ABCDE1234F1Z5" }) }); assert.equal(gstReply.status, 201); const gst = (await gstReply.json()).gstRate;
  const companyContacts = await Promise.all([
    ["Invoice billing one", "+91 98765 43221"],
    ["Invoice billing two", "+91 98765 43222"],
  ].map(async ([label, phone]) => {
    const reply = await globalThis.fetch("/api/admin/contacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label, phone }) });
    assert.equal(reply.status, 201);
    return (await reply.json()).contact;
  }));
  await act(async () => window.dispatchEvent(new window.Event("journey-voucher-options-changed")));
  const select = (name, value) => { const element = container.querySelector(`[name="${name}"]`); assert.ok(element, name); element.value = value; element.dispatchEvent(new win.Event("change", { bubbles: true })); };
  await waitFor(() => container.querySelector('[name="headerAddressId"] option[value="' + address._id + '"]') && container.querySelector('[name="branchAddressId"] option[value="' + branch._id + '"]') && container.querySelector('[name="gstId"] option[value="' + gst._id + '"]'), "invoice header address, bank address and GST options");
  const selectedContacts = () => [...container.querySelectorAll('[name^="companyContactIds."]')].map((select) => select.value);
  await waitFor(() => companyContacts.every((contact) => selectedContacts().includes(contact._id)), "newly added contacts preselected on the open invoice");
  const selectedContactIds = selectedContacts();
  assert.equal(selectedContactIds.length, 3, "invoices allow three company contact number selections");
  assert.equal(selectedContactIds[0], "permanent");
  await act(async () => { input("invoiceNumber", "EI/UI/015"); input("clientName", "Invoice UI Client"); input("agentName", "Invoice UI Agent"); input("totalPerson", "4"); input("baseAmount", "15000"); container.querySelector(".invoice-gst-toggle input").click(); input("gstPercent", "18"); select("headerAddressId", address._id); select("branchAddressId", branch._id); select("logoKey", "joy_vacation"); select("gstId", gst._id); input("recipientDetails", "Accounts\nNew Delhi"); });
  assert.ok(container.querySelector("output").textContent.includes("17,700.00"), "optional GST is added to the entered base amount");
  assert.ok(!container.textContent.includes("Invoice type"), "the invoice type control is removed");
  assert.ok(container.querySelector(".invoice-letterhead img").src.includes("Joy"), "Joy Vacation logo changes the live invoice preview");
  assert.ok(container.querySelector(".invoice-document-watermark").src.includes("Joy"), "Joy Vacation logo changes the live invoice watermark");
  assert.ok(container.querySelector(".invoice-signature img").src.includes("Joy%20Vacation%20Stamp"), "Joy Vacation selection uses its matching stamp");
  assert.ok(container.querySelector(".invoice-document").textContent.includes("https://www.joy-vacation.com"), "Joy Vacation website appears in the printout");
  assert.ok(container.querySelector(".invoice-recipient").textContent.includes("Invoice UI Agent"), "Agent name appears after the guest name in the invoice preview");
  assert.ok(container.querySelector('[name="branchAddressId"]'), "Joy Vacation keeps the required branch address selector");
  assert.equal(container.querySelector('[name="gstId"]').required, false, "Joy Vacation displays an optional GST selector");
  const documentText = container.querySelector(".invoice-document").textContent;
  for (const part of ["header", "footer"]) {
    const text = container.querySelector(`.invoice-document ${part}`).textContent;
    for (const contact of companyContacts) assert.ok(text.includes(contact.phone), `all selected contacts appear in the invoice ${part}`);
  }
  assert.ok(documentText.includes("JOY VACATION PRIVATE LIMITED")); assert.ok(documentText.includes("HDFC"));
  assert.ok(documentText.includes("50200070451334")); assert.ok(documentText.includes("HDFC0003756"));
  assert.ok(container.querySelector(".invoice-qr img").src.includes("Joyvacation%20QR.jpeg"));
  assert.ok(documentText.includes("Invoice Bank Branch, Dwarka")); assert.ok(documentText.includes("07ABCDE1234F1Z5")); assert.ok(documentText.includes("GST @ 18%"));
  assert.equal(container.querySelector(".invoice-letterhead .invoice-company-address").textContent, "Invoice UI Office, New Delhi");
  assert.equal(container.querySelector(".invoice-letterhead strong").textContent, "EI/UI/015");
  await submit(); await waitFor(() => container.querySelector(".invoice-detail") && !container.querySelector(".invoice-detail button").disabled, "invoice saved through UI");
  let saved = await db.collection("billing_invoices").findOne(); assert.equal(saved.totalAmount, 17700); assert.equal(saved.baseAmount, 15000); assert.equal(saved.gstPercent, 18); assert.equal(saved.gstPaise, 270000); assert.equal(saved.totalPerson, 4); assert.equal(saved.companyAddress, "Invoice UI Office, New Delhi"); assert.deepEqual(saved.companyContactIds, selectedContactIds); assert.deepEqual(saved.companyPhones.slice(1), selectedContactIds.slice(1).map((id) => companyContacts.find((contact) => contact._id === id).phone)); assert.equal(saved.companyPhone, saved.companyPhones.join(" / ")); assert.equal(saved.companyBankDetails.accountName, "JOY VACATION PRIVATE LIMITED"); assert.equal(saved.companyBankDetails.bankName, "HDFC"); assert.equal(saved.companyBankDetails.branch, "Invoice Bank Branch, Dwarka"); assert.equal(saved.companyBankDetails.accountNumber, "50200070451334"); assert.equal(saved.companyBankDetails.ifsc, "HDFC0003756"); assert.equal(saved.companyBankDetails.gstin, "07ABCDE1234F1Z5"); assert.equal(saved.paymentQrAsset, "Joyvacation QR"); assert.equal(saved.gstId, gst._id); assert.equal(saved.agentName, "Invoice UI Agent"); assert.equal(saved.recipientDetails, "Accounts\nNew Delhi"); assert.equal(saved.logoKey, "joy_vacation");
  assert.equal(saved.invoiceNumber, "EI/UI/015");
  await click("Download PDF", container.querySelector(".invoice-detail")); await waitFor(() => downloads.length === 1 && !container.querySelector(".invoice-detail button").disabled, "PDF download"); assert.equal(downloads[0], "Invoice-EI-UI-015.pdf");
  await click("Download Word", container.querySelector(".invoice-detail")); await waitFor(() => downloads.length === 2 && !container.querySelector(".invoice-detail button").disabled, "Word download"); assert.equal(downloads[1], "Invoice-EI-UI-015.doc");
  const wordMarkup = await wordExports[0].text();
  assert.match(wordMarkup, /class="invoice-document"/);
  assert.match(wordMarkup, /class="invoice-payment"/);
  assert.match(wordMarkup, /@media print/);
  const invoiceImages = wordMarkup.match(/<img[^>]*>/g) || [];
  assert.ok(invoiceImages.length && invoiceImages.every((image) => image.includes('src="data:image/')), invoiceImages.join("\n"));
  const invoiceShareLink = container.querySelector(".invoice-detail .invoice-row-actions a");
  assert.ok(invoiceShareLink.href.startsWith("https://wa.me/?text="));
  assert.match(new URL(invoiceShareLink.href).searchParams.get("text"), /Invoice: EI\/UI\/015/);
  assert.match(new URL(invoiceShareLink.href).searchParams.get("text"), /₹17,700\.00/);
  assert.match(new URL(invoiceShareLink.href).searchParams.get("text"), /attach the downloaded invoice document/);
  let printCalls = 0; win.print = () => { printCalls++; };
  await click("Print", container.querySelector(".invoice-detail")); await waitFor(() => printCalls === 1, "direct HTML print");
  assert.equal(printCalls, 1, "Print opens the browser print dialog without downloading the PDF");
  assert.equal(downloads.length, 2, "Print does not trigger a PDF download");
  await click("PDF preview"); await waitFor(() => win.document.querySelector('[role="dialog"] iframe'), "shared PDF print preview");
  await act(async () => win.document.querySelector('[role="dialog"] iframe').dispatchEvent(new win.Event("load")));
  assert.ok([...win.document.querySelectorAll('[role="dialog"] button')].some((button) => button.textContent === "Print invoice" && !button.disabled)); await click("Close preview", win.document);
  await render("technical"); assert.ok(container.querySelector(".invoice-table tbody").textContent.includes(saved.invoiceNumber));
  await waitFor(() => io.engine.clientsCount > 0, "authenticated live connection"); invoiceEvents = 0;
  const remote = await nativeFetch(`${origin}/api/admin/invoices/${saved._id}`, { method: "PUT", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ ...saved, version: saved.version, clientName: "Remote panel client", totalPerson: 2, baseAmount: "100.10", gstPercent: null }) }); assert.equal(remote.status, 200);
  await waitFor(() => invoiceEvents > 0 && container.querySelector(".invoice-table tbody").textContent.includes("Remote panel client"), "cross-panel Socket.IO refresh");
  await click("Edit", container.querySelector(".invoice-table tbody")); await waitFor(() => container.querySelector('[name="clientName"]')?.value === "Remote panel client" && !container.querySelector(".invoice-form fieldset").disabled, "fresh edit fields");
  assert.equal(container.querySelector('[name="invoiceNumber"]').readOnly, true);
  await act(async () => { input("totalPerson", "3"); input("baseAmount", "0.10"); }); assert.ok(container.querySelector("output").textContent.includes("0.10")); await submit();
  await waitFor(async () => (await db.collection("billing_invoices").findOne()).version === 3 && container.querySelector(".invoice-detail") && !container.querySelector(".invoice-detail button").disabled, "edit saved");
  saved = await db.collection("billing_invoices").findOne(); assert.equal(saved.totalPaise, 10);
  await click("Back to invoices"); await waitFor(() => container.querySelector(".invoice-table tbody tr"), "invoice register");
  const search = container.querySelector('input[type="search"]'); await act(async () => { Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value").set.call(search, "missing-client"); search.dispatchEvent(new win.Event("input", { bubbles: true })); });
  await waitFor(() => container.querySelector(".invoice-empty")?.textContent.includes("No invoices found"), "backend search"); await click("Clear filters"); await waitFor(() => container.querySelector(".invoice-table tbody tr"), "filters cleared");
  const before = confirms;
  const deletion = Promise.withResolvers(), refresh = Promise.withResolvers();
  deleteGate = deletion.promise; registerGate = refresh.promise;
  try {
    await click("Delete", container.querySelector(".invoice-table tbody"));
    assert.ok(container.textContent.includes("Deleting invoice…"));
    assert.ok(container.querySelector(".invoice-table tbody tr"), "the row stays visible until deletion succeeds");
    deletion.resolve();
    await waitFor(() => container.textContent.includes("Invoice deleted successfully.") && !container.querySelector(".invoice-table tbody tr"), "row removed before the register reload completes");
  } finally { deletion.resolve(); refresh.resolve(); }
  await waitFor(async () => await db.collection("billing_invoices").countDocuments() === 0 && !!container.querySelector(".invoice-empty"), "confirmed deletion"); assert.equal(confirms, before + 1);
  console.log("Invoice UI verified: both panel routes, live calculation, Joy Vacation QR and bank details, persistence, PDF download/preview, realtime cross-panel updates, editing, search and confirmed deletion.");
} finally {
  await act(async () => root.unmount()); await win.happyDOM.abort(); globalThis.fetch = nativeFetch; URL.createObjectURL = createURL; URL.revokeObjectURL = revokeURL;
  for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  await vite.close(); await backend.enquirySystem.stop(); await backend.decorationScheduler.stop(); await backend.drainSessions(); await new Promise((done) => server.close(done)); assert.ok(db.databaseName.startsWith("eternal_india_test_")); await db.dropDatabase(); await client.close();
}
