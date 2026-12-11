import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ObjectId } from "mongodb";
import { readConfig } from "../config/env.js";
import { connectDatabase } from "../config/database.js";
import { ensureAdmin, hashPassword } from "../lib/passwords.js";
import { cookieHeader } from "../lib/cookies.js";
import { createApp } from "../app.js";
import { calculateInvoice, joyVacationBank, invoiceNotes, invoiceToday } from "../../shared/invoices.js";
import { invoiceCollection } from "../invoices/model.js";

test("invoice totals use integer paise and remain independent of person count", () => {
  assert.deepEqual(calculateInvoice(4, "15000"), { totalPerson: 4, totalAmount: 15000, totalPaise: 1500000 });
  assert.deepEqual(calculateInvoice(4, "60000", "18"), { totalPerson: 4, totalAmount: 70800, totalPaise: 7080000, baseAmount: 60000, gstPercent: 18, gstPaise: 1080000 });
  assert.equal(calculateInvoice(1, "0.03", "50").gstPaise, 2, "GST rounds to the nearest paise");
  assert.equal(calculateInvoice(4, "15000").totalAmount, 15000);
  assert.equal(calculateInvoice(3, "0.10").totalPaise, 10);
  for (const [people, amount] of [[0, 10], [-1, 10], [1.5, 10], [true, 10], [1, 0], [1, "1.001"], [1, "1e3"], [1, {}], [999999, "10000000000.00"]]) assert.equal(calculateInvoice(people, amount), null);
  for (const gstPercent of ["", "-1", "100.01", "1.001", {}]) assert.equal(calculateInvoice(1, "100", gstPercent), null);
});

test("invoice APIs persist manual numbers, authorize, synchronize and generate PDFs", async (t) => {
  const config = { ...readConfig(), databaseName: `eternal_india_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`, adminEmail: "invoice-owner@example.com", technicalEmail: "", adminPassword: "InvoiceIntegration9" };
  const { client, db } = await connectDatabase(config); await ensureAdmin(db, config);
  const system = createApp({ client, db, config, schedulerOptions: { intervalMs: 0 } }); await system.decorationsReady;
  const server = system.app.listen(0, "127.0.0.1"); await once(server, "listening"); system.enquirySystem.realtime.attach(server);
  const origin = `http://127.0.0.1:${server.address().port}/api`; let cookie = "", technicalCookie = "", invoice;
  let base = { invoiceNumber: "EI/QA/001", invoiceDate: invoiceToday(), clientName: "Invoice QA Client", agentName: "Invoice QA Agent", totalPerson: 4, totalAmount: "60000", recipientDetails: "Accounts Department\n12 Garden Road, New Delhi", description: "Travel / Tour Services", notes: invoiceNotes, invoiceType: "invoice", logoKey: "joy_vacation" };
  const request = (path, { method = "GET", body, auth = cookie } = {}) => fetch(origin + path, { method, headers: { "Content-Type": "application/json", ...(auth ? { Cookie: auth } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  async function json(path, options) { const reply = await request(path, options), data = reply.status === 204 ? null : await reply.json(); assert.ok(reply.ok, `${path}: ${reply.status} ${JSON.stringify(data)}`); return data; }
  const create = (patch = {}, path = "/invoices") => json(path, { method: "POST", body: { ...base, requestId: randomUUID(), ...patch } });
  async function pdf(id, filename, attachment) {
    const reply = await request(`/technical/invoices/${id}/pdf`); assert.equal(reply.status, 200); assert.equal(reply.headers.get("content-type"), "application/pdf");
    assert.equal(reply.headers.get("content-disposition"), `attachment; filename="${attachment}"`);
    const bytes = Buffer.from(await reply.arrayBuffer()); assert.match(bytes.toString("latin1"), /^%PDF-/); assert.ok(bytes.length > 20000);
    // The logo, original QR and company stamp must be embedded as image XObjects.
    assert.ok((bytes.toString("latin1").match(/\/Subtype \/Image/g) || []).length >= 3);
    if (process.env.INVOICE_QA_DIR) { await mkdir(resolve(process.env.INVOICE_QA_DIR), { recursive: true }); await writeFile(resolve(process.env.INVOICE_QA_DIR, filename), bytes); }
    return bytes;
  }
  try {
    await t.test("all routes require authentication and reject unrelated roles", async () => {
      for (const prefix of ["", "/admin", "/technical"]) for (const [suffix, method, body] of [["", "GET"], ["", "POST", base], [`/${new ObjectId()}`, "GET"], [`/${new ObjectId()}/pdf`, "GET"], [`/${new ObjectId()}`, "PUT", base], [`/${new ObjectId()}`, "DELETE", { version: 1 }]]) assert.equal((await request(`${prefix}/invoices${suffix}`, { method, body })).status, 401);
      const outsider = { email: "outsider@example.com", passwordHash: await hashPassword("InvoiceOutsider9"), roles: ["visitor"], status: "active" };
      await db.collection("admins").insertOne(outsider);
      assert.equal((await request("/admin/login", { method: "POST", body: { email: outsider.email, password: "InvoiceOutsider9" } })).status, 403);
      cookie = cookieHeader(await request("/admin/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword } })); assert.ok(cookie);
      await db.collection("admins").insertOne({ email: "invoice-tech@example.com", name: "Invoice Technical", passwordHash: await hashPassword("InvoiceTechnical9"), roles: ["technical"], status: "active" });
      technicalCookie = cookieHeader(await request("/technical/login", { method: "POST", auth: "", body: { email: "invoice-tech@example.com", password: "InvoiceTechnical9" } })); assert.ok(technicalCookie);
      assert.equal((await request("/admin/invoices", { auth: technicalCookie })).status, 403);
      assert.equal((await request("/invoices", { auth: technicalCookie })).status, 200);
      const address = (await json("/admin/office-addresses", { method: "POST", body: { address: "12 Garden Road, New Delhi" } })).address;
      const headerAddress = (await json("/admin/office-addresses", { method: "POST", body: { address: "ETERNAL INDIA, 20 Connaught Place, New Delhi" } })).address;
      const gst = (await json("/admin/gst", { method: "POST", body: { gstNumber: "07ABCDE1234F1Z5" } })).gstRate;
      assert.deepEqual((await json("/invoices/options")).defaultCompanyContactIds, ["permanent"]);
      const contact = (await json("/admin/contacts", { method: "POST", body: { label: "Accounts team", phone: "+91 98765 43210" } })).contact;
      assert.deepEqual((await json("/invoices/options")).defaultCompanyContactIds, ["permanent", contact._id]);
      const additionalContacts = await Promise.all([
        ["Billing team two", "+91 98765 43211"],
        ["Billing team three", "+91 98765 43212"],
      ].map(async ([label, phone]) => (await json("/admin/contacts", { method: "POST", body: { label, phone } })).contact));
      const savedContacts = await json("/admin/contacts");
      assert.equal(savedContacts.contacts.find((item) => item._id === contact._id).phone, contact.phone);
      assert.equal(savedContacts.contacts.find((item) => item._id === "permanent").phone, "+91 11 41715155");
      const contactOptions = await json("/invoices/options");
      assert.deepEqual(new Set(contactOptions.defaultCompanyContactIds), new Set([contact._id, ...additionalContacts.map((item) => item._id)]));
      assert.equal(contactOptions.contacts.find((item) => item._id === "permanent").phone, "+91 11 41715155");
      assert.equal(contactOptions.contacts.find((item) => item._id === contact._id).phone, contact.phone);
      assert.equal((await request("/admin/contacts/permanent", { method: "DELETE" })).status, 400, "the permanent number cannot be removed");
      base = { ...base, headerAddressId: headerAddress._id, branchAddressId: address._id, gstId: gst._id, companyContactId: contact._id, companyContactIds: [contact._id, ...additionalContacts.map((item) => item._id)] };
    });
    await t.test("server validates input and snapshots trusted bank details and amount", async () => {
      for (const invoiceNumber of [undefined, "  ", 123, "x".repeat(65), "EI\n001"]) {
        const response = await request("/invoices", { method: "POST", body: { ...base, requestId: randomUUID(), invoiceNumber } });
        assert.equal(response.status, 400);
        assert.ok((await response.json()).errors.invoiceNumber);
      }
      for (const patch of [{ clientName: "" }, { agentName: 123 }, { agentName: "x".repeat(161) }, { totalPerson: 0 }, { totalPerson: 1.5 }, { totalAmount: -1 }, { totalAmount: "12.001" }, { headerAddressId: "" }, { branchAddressId: "" }, { gstId: "bad" }, { invoiceDate: "2026-02-30" }, { recipientDetails: {} }, { notes: "x".repeat(6001) }, { requestId: "bad" }, { companyContactIds: [...base.companyContactIds, "permanent"] }, { companyContactIds: [base.companyContactIds[0], base.companyContactIds[0]] }]) assert.equal((await request("/invoices", { method: "POST", body: { ...base, requestId: randomUUID(), ...patch } })).status, 400);
      assert.equal((await request("/invoices", { method: "POST", body: { ...base, requestId: randomUUID(), logoKey: "eternal_india", gstId: "" } })).status, 400, "Eternal India requires a GST number");
      invoice = (await create({ gstId: "", totalPaise: 1, companyBankDetails: { accountNumber: "forged" }, paymentQrAsset: "bad", invoiceNumber: " EI/QA/001 ", createdBy: { name: "forged" } })).invoice;
      assert.equal(invoice.logoKey, "joy_vacation");
      assert.equal(invoice.agentName, "Invoice QA Agent");
      assert.equal(invoice.invoiceNumber, "EI/QA/001"); assert.equal(invoice.totalAmount, 60000); assert.equal(invoice.totalPaise, 6000000); assert.equal(invoice.companyAddress, "ETERNAL INDIA, 20 Connaught Place, New Delhi"); assert.deepEqual(invoice.companyBankDetails, { ...joyVacationBank, branch: "12 Garden Road, New Delhi" }); assert.equal(invoice.gstId, ""); assert.equal(invoice.companyContactId, base.companyContactId); assert.deepEqual(invoice.companyContactIds, base.companyContactIds); assert.deepEqual(invoice.companyPhones, ["+91 98765 43210", "+91 98765 43211", "+91 98765 43212"]); assert.equal(invoice.companyPhone, invoice.companyPhones.join(" / ")); assert.equal(invoice.paymentQrAsset, "Joyvacation QR"); assert.equal(invoice.createdBy.email, config.adminEmail);
      const saved = await db.collection(invoiceCollection).findOne({ _id: new ObjectId(invoice._id) }); assert.equal(saved.totalAmount, 60000); assert.ok(saved.createdAt instanceof Date);
      await assert.rejects(db.collection(invoiceCollection).insertOne({ clientName: "Malformed" }), (error) => error.code === 121);
      assert.equal((await json(`/technical/invoices/${invoice._id}`, { auth: technicalCookie })).invoice.invoiceNumber, invoice.invoiceNumber);
    });
    await t.test("simultaneous creates keep entered numbers, reject duplicates and retry idempotently", async () => {
      const numbers = Array.from({ length: 12 }, (_, i) => `Concurrent/${i * 10}`);
      const replies = await Promise.all(numbers.map((invoiceNumber, i) => create({ invoiceNumber, clientName: `Concurrent ${i}` })));
      assert.equal(replies[0].invoice.companyBankDetails.gstin, "07ABCDE1234F1Z5", "Joy Vacation can include a selected GST number");
      assert.deepEqual(replies.map(({ invoice: item }) => item.invoiceNumber), numbers);
      const requestId = randomUUID(), invoiceNumber = "QA-SAME";
      const duplicate = await request("/invoices", { method: "POST", body: { ...base, requestId } });
      assert.equal(duplicate.status, 409);
      assert.ok((await duplicate.json()).errors.invoiceNumber);
      const same = await Promise.all(Array.from({ length: 5 }, () => create({ requestId, invoiceNumber, clientName: "Same submission" })));
      assert.equal(new Set(same.map(({ invoice: item }) => item._id)).size, 1);
      assert.equal(await db.collection(invoiceCollection).countDocuments({ clientName: "Same submission" }), 1);
      assert.equal((await request("/invoices", { method: "POST", body: { ...base, requestId, invoiceNumber, clientName: "Changed submission" } })).status, 409);
    });
    await t.test("search, date, range, month, year, sorting, pagination and totals use MongoDB", async () => {
      const all = await json("/invoices"); assert.equal(all.total, 14); assert.equal(all.stats.totalAmount, 840000); assert.equal(all.stats.today, 14); assert.equal(all.stats.month, 14);
      const register = await json(`/invoices?view=register&invoiceNumber=${invoice.invoiceNumber}&page=3`);
      assert.equal(register.page, 1); assert.equal(register.total, 1); assert.equal(register.filteredAmount, 60000);
      assert.deepEqual(register.stats, all.stats);
      assert.deepEqual(register.invoices[0].createdBy, { name: invoice.createdBy.name });
      assert.equal(register.invoices[0].version, invoice.version);
      assert.equal(register.invoices[0].recipientDetails, undefined);
      assert.equal(all.invoices.find((item) => item._id === invoice._id).recipientDetails, base.recipientDetails);
      assert.equal((await json(`/invoices?invoiceNumber=${invoice.invoiceNumber}`)).total, 1);
      assert.equal((await json("/invoices?clientName=Invoice%20QA")).total, 1);
      assert.equal((await json("/invoices?search=Concurrent&pageSize=10")).invoices.length, 10);
      assert.equal((await json("/invoices?search=Concurrent&pageSize=10&page=2")).invoices.length, 2);
      assert.equal((await json("/invoices?search=%5B%2E*%5D")).total, 0, "search is literal, not an injected expression");
      await create({ invoiceNumber: "QA-HISTORICAL", clientName: "Historical client", invoiceDate: "2024-01-15", totalAmount: "0.10", totalPerson: 3 });
      for (const filter of ["date=2024-01-15", "from=2024-01-01&to=2024-01-31", "month=2024-01", "year=2024"]) { const result = await json(`/invoices?${filter}`); assert.equal(result.total, 1); assert.equal(result.filteredAmount, .1); }
      assert.equal((await json("/invoices?sort=oldest")).invoices[0].clientName, "Historical client");
      for (const query of ["date=2026-02-30", "from=2026-12-31&to=2026-01-01", "month=2026-13", "year=1800", "pageSize=13", "sort=bad", "search[x]=x", "page=1.5"]) assert.equal((await request(`/invoices?${query}`)).status, 400);
    });
    await t.test("cross-panel updates preserve number, audit identity and reject stale writes", async () => {
      const old = invoice;
      invoice = (await json(`/technical/invoices/${invoice._id}`, { method: "PUT", auth: technicalCookie, body: { ...base, clientName: "Updated client", totalPerson: 3, baseAmount: "100.10", gstPercent: "18", invoiceNumber: "forged", version: invoice.version } })).invoice;
      assert.equal(invoice.totalAmount, 118.12); assert.equal(invoice.baseAmount, 100.1); assert.equal(invoice.gstPercent, 18); assert.equal(invoice.gstPaise, 1802); assert.equal(invoice.invoiceNumber, old.invoiceNumber); assert.deepEqual(invoice.createdBy, old.createdBy); assert.equal(invoice.updatedBy.email, "invoice-tech@example.com"); assert.equal(invoice.version, 2);
      assert.equal((await request(`/invoices/${invoice._id}`, { method: "PUT", body: { ...base, version: 1 } })).status, 409);
      assert.equal((await request(`/invoices/${invoice._id}`, { method: "DELETE", body: { version: 1 } })).status, 409);
      assert.ok(await db.collection("enquiry_events").findOne({ type: "invoice-change", invoiceId: invoice._id, action: "updated" }));
    });
    await t.test("normal and multipage PDFs embed original assets and use A4 pages", async () => {
      const initialBytes = await pdf(invoice._id, "invoice-a4.pdf", "Invoice-EI-QA-001.pdf");
      const repeated = await request(`/technical/invoices/${invoice._id}/pdf`);
      assert.deepEqual(Buffer.from(await repeated.arrayBuffer()), initialBytes, "repeated prints reuse the same generated PDF");
      invoice = (await json(`/technical/invoices/${invoice._id}`, { method: "PUT", auth: technicalCookie, body: { ...base, clientName: "Cache invalidation client", baseAmount: "100.10", gstPercent: null, version: invoice.version } })).invoice;
      assert.equal(invoice.totalAmount, 100.1); assert.equal(invoice.baseAmount, undefined); assert.equal(invoice.gstPercent, undefined); assert.equal(invoice.gstPaise, undefined);
      const regenerated = await pdf(invoice._id, "invoice-a4-updated.pdf", "Invoice-EI-QA-001.pdf");
      assert.notDeepEqual(regenerated, initialBytes, "an updated invoice version generates a fresh PDF");
      const unicode = (await create({ invoiceNumber: "QA-UNICODE", clientName: "हिंदी ग्राहक", recipientDetails: "दिल्ली ".repeat(500), notes: "हिंदी ".repeat(900) })).invoice;
      assert.equal(unicode.clientName, "हिंदी ग्राहक", "valid Unicode details fit the request body limit");
      const long = (await create({ invoiceNumber: "QA-LONG", clientName: "Long invoice / बहु पृष्ठ", invoiceType: "tax_invoice", recipientDetails: Array.from({ length: 40 }, (_, i) => `Recipient address line ${i + 1}: New Delhi billing address`).join("\n"), notes: Array.from({ length: 40 }, (_, i) => `Note ${i + 1}. Keep the invoice reference with your payment confirmation and contact the accounts department.`).join("\n") })).invoice;
      const bytes = await pdf(long._id, "invoice-multipage.pdf", "Invoice-QA-LONG.pdf");
      assert.ok((bytes.toString("latin1").match(/\/Type \/Page\b/g) || []).length > 1);
      assert.match(bytes.toString("latin1"), /\/MediaBox \[0 0 595\.28 841\.89\]/);
    });
    await t.test("permanent deletion prevents retry resurrection and number reuse", async () => {
      const requestId = randomUUID(), invoiceNumber = "QA-DELETED", item = (await create({ requestId, invoiceNumber })).invoice;
      const deletion = await request(`/technical/invoices/${item._id}?version=${item.version}`, { method: "DELETE", auth: technicalCookie });
      assert.equal(deletion.status, 204);
      const backupId = deletion.headers.get("X-Data-Control-Backup"), contents = [];
      await system.dataControl.readBackup(backupId, (name, doc) => contents.push([name, doc._id.toString()]));
      assert.deepEqual(contents, [[invoiceCollection, item._id], ["invoice_requests", item._id]]);
      assert.equal(await db.collection(invoiceCollection).countDocuments({ _id: new ObjectId(item._id) }), 0);
      assert.equal((await request(`/invoices/${item._id}`)).status, 404);
      assert.equal((await request("/invoices", { method: "POST", body: { ...base, requestId, invoiceNumber } })).status, 410);
      assert.equal((await request("/invoices", { method: "POST", body: { ...base, requestId: randomUUID(), invoiceNumber } })).status, 409);
      const interrupted = (await create({ invoiceNumber: "QA-INTERRUPTED" })).invoice;
      await db.collection("invoice_requests").updateOne({ _id: new ObjectId(interrupted._id) }, { $set: { deletedAt: new Date(Date.now() - 120000), deletionToken: "interrupted-process" } });
      await json(`/invoices/${interrupted._id}`, { method: "DELETE", body: { version: interrupted.version } });
      assert.equal(await db.collection(invoiceCollection).countDocuments({ _id: new ObjectId(interrupted._id) }), 0, "interrupted deletion can be recovered");
      const legacy = (await create({ invoiceNumber: "QA-MISSING-REQUEST" })).invoice;
      await db.collection("invoice_requests").deleteOne({ _id: new ObjectId(legacy._id) });
      await json(`/invoices/${legacy._id}?version=${legacy.version}`, { method: "DELETE" });
      assert.ok((await db.collection("invoice_requests").findOne({ _id: new ObjectId(legacy._id) })).deletedAt);
    });
  } finally {
    await system.enquirySystem.stop(); await system.decorationScheduler.stop(); await system.drainSessions();
    await new Promise((done) => server.close(done)); assert.ok(db.databaseName.startsWith("eternal_india_test_")); await db.dropDatabase(); await client.close();
  }
});
