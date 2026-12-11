import { ObjectId } from "mongodb";
import { createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { invoiceBank, invoiceBankForBrand, invoicePaymentQrAsset, invoicePdfFilename, invoiceToday } from "../../shared/invoices.js";
import { companyGstNumber } from "../../shared/gst.js";
import { billingError, validObjectId } from "../vouchers/validation.js";
import { officeCollection } from "../offices/models.js";
import { ensureInvoiceModels, invoiceCollection } from "./model.js";
import { invoiceQuery, validateInvoice } from "./validation.js";
import { invoicePdf } from "./documents.js";
import { companyContactOptions, selectedCompanyContact } from "../contacts/routes.js";

function duplicateInvoiceNumber() {
  return billingError("This invoice number has already been used.", 409, { invoiceNumber: "Enter a different invoice number." });
}

export function registerInvoiceRoutes({ router, db, requireAccount, realtime, staffMode = false }) {
  const guard = [requireAccount, async (_req, _res, next) => {
    await ensureInvoiceModels(db); next();
  }];
  const records = db.collection(invoiceCollection), requests = db.collection("invoice_requests");
  router.get("/invoices/options", ...guard, async (_req, res) => {
    res.json(await companyContactOptions(db));
  });
  const actor = (req) => staffMode
    ? { id: req.staffAccount._id.toString(), name: req.employee.name, email: req.employee.email, employeeId: req.employee.employeeId, staffId: req.employee._id.toString(), role: "staff" }
    : { id: req.admin._id.toString(), name: req.admin.name || req.admin.email, email: req.admin.email };
  const publicInvoice = (invoice, req) => {
    const { requestKey: _key, ...publicData } = invoice;
    if (staffMode) {
      delete publicData.authorizedStaffIds;
      publicData.canEdit = invoice.createdBy?.id === req.staffAccount._id.toString() && invoice.createdBy?.role === "staff";
    }
    return publicData;
  };
  async function get(id, req) {
    if (!validObjectId(id)) throw billingError("Choose a valid invoice.");
    const invoice = await records.findOne({ _id: new ObjectId(id) });
    if (!invoice) throw billingError("Invoice not found.", 404);
    return invoice;
  }
  async function selectedBankDetails(body, previous) {
    const branchAddressId = typeof body?.branchAddressId === "string" ? body.branchAddressId : "";
    const gstId = typeof body?.gstId === "string" ? body.gstId : "";
    if (body?.logoKey === "joy_vacation") {
      if (!validObjectId(branchAddressId)) {
        throw billingError("Select an office address for the Branch details.", 400, { branchAddressId: "Select a saved office address." });
      }
      if (gstId && !validObjectId(gstId)) {
        throw billingError("Choose a valid company GST number.", 400, { gstId: "Choose a saved company GST number." });
      }
      const [addressRecord, gstRecord] = await Promise.all([
        db.collection(officeCollection).findOne({ _id: new ObjectId(branchAddressId) }),
        gstId ? db.collection("gst_rates").findOne({ _id: new ObjectId(gstId) }) : null,
      ]);
      const address = addressRecord?.address || (previous?.branchAddressId === branchAddressId ? previous.companyBankDetails?.branch : "");
      if (!address) {
        throw billingError("The selected office address is no longer available. Refresh your selections.", 400, { branchAddressId: "Select an existing office address." });
      }
      const gstin = gstRecord ? companyGstNumber(gstRecord) : gstId && previous?.gstId === gstId ? previous.companyBankDetails?.gstin : "";
      if (gstId && !gstin) {
        throw billingError("The selected GST number is no longer available. Refresh your selections.", 400, { gstId: "Choose an existing company GST number." });
      }
      return { branchAddressId, gstId, companyBankDetails: { ...invoiceBankForBrand(body.logoKey), branch: address, gstin } };
    }
    if (!branchAddressId && !gstId && previous && !previous.branchAddressId && !previous.gstId && previous.logoKey === body?.logoKey) {
      return { branchAddressId, gstId, companyBankDetails: previous.companyBankDetails };
    }
    if (!validObjectId(branchAddressId) || !validObjectId(gstId)) {
      throw billingError("Select an office address and company GST number.", 400, {
        ...(!validObjectId(branchAddressId) ? { branchAddressId: "Select a saved office address." } : {}),
        ...(!validObjectId(gstId) ? { gstId: "Select a saved company GST number." } : {}),
      });
    }
    const [addressRecord, gstRecord] = await Promise.all([
      db.collection(officeCollection).findOne({ _id: new ObjectId(branchAddressId) }),
      db.collection("gst_rates").findOne({ _id: new ObjectId(gstId) }),
    ]);
    const address = addressRecord?.address || (previous?.branchAddressId === branchAddressId ? previous.companyBankDetails?.branch : "");
    const gstin = gstRecord ? companyGstNumber(gstRecord) : previous?.gstId === gstId ? previous.companyBankDetails?.gstin : "";
    if (!address || !gstin) {
      throw billingError("A selected office address or GST number is no longer available. Refresh your selections.", 400, {
        ...(!address ? { branchAddressId: "Select an existing office address." } : {}),
        ...(!gstin ? { gstId: "Select an existing company GST number." } : {}),
      });
    }
    return {
      branchAddressId,
      gstId,
      companyBankDetails: { ...invoiceBank, branch: address, gstin },
    };
  }
  async function selectedInvoiceAddress(body, previous) {
    const headerAddressId = typeof body?.headerAddressId === "string" ? body.headerAddressId : "";
    if (!headerAddressId && previous && !previous.headerAddressId) {
      return { headerAddressId, companyAddress: previous.companyAddress || "" };
    }
    if (!validObjectId(headerAddressId)) {
      throw billingError("Select an invoice address to print at the top.", 400, { headerAddressId: "Select a saved office address." });
    }
    const record = await db.collection(officeCollection).findOne({ _id: new ObjectId(headerAddressId) });
    const address = record?.address || (previous?.headerAddressId === headerAddressId ? previous.companyAddress : "");
    if (!address) throw billingError("The selected invoice address is no longer available. Refresh your selections.", 400, { headerAddressId: "Select an existing office address." });
    return { headerAddressId, companyAddress: address };
  }
  router.get("/invoices", ...guard, async (req, res) => {
    const { filter, page: requested, pageSize, direction, registerView } = invoiceQuery(req.query);
    const today = invoiceToday(), month = today.slice(0, 7);
    const filtered = Object.keys(filter).length > 0;
    const projection = registerView
      ? { invoiceNumber: 1, invoiceDate: 1, clientName: 1, totalPerson: 1, totalAmount: 1, "createdBy.name": 1, version: 1, ...(staffMode ? { "createdBy.id": 1, "createdBy.role": 1 } : {}) }
      : { requestKey: 0, ...(staffMode ? { authorizedStaffIds: 0 } : {}) };
    const loadPage = (page) => records.find(filter, { projection }).sort({ invoiceDate: direction, _id: direction }).skip((page - 1) * pageSize).limit(pageSize).toArray();
    const totals = { _id: null, total: { $sum: 1 }, totalPaise: { $sum: "$totalPaise" } };
    const [summary, matching, firstPage] = await Promise.all([
      records.aggregate([{ $group: {
        ...totals,
        today: { $sum: { $cond: [{ $eq: ["$invoiceDate", today] }, 1, 0] } },
        month: { $sum: { $cond: [{ $eq: [{ $substrBytes: ["$invoiceDate", 0, 7] }, month] }, 1, 0] } },
      } }]).next(),
      filtered ? records.aggregate([{ $match: filter }, { $group: totals }]).next() : null,
      requested === 1 ? loadPage(1) : null,
    ]);
    const matches = filtered ? matching : summary;
    const total = matches?.total || 0;
    const pages = Math.max(1, Math.ceil(total / pageSize)), page = Math.min(requested, pages);
    const invoices = firstPage ?? await loadPage(page);
    res.json({ invoices: invoices.map((invoice) => publicInvoice(invoice, req)), total, page, pages, pageSize, filteredAmount: (matches?.totalPaise || 0) / 100, stats: { total: summary?.total || 0, totalAmount: (summary?.totalPaise || 0) / 100, today: summary?.today || 0, month: summary?.month || 0 } });
  });
  router.get("/invoices/:id/pdf", ...guard, rateLimit({ windowMs: 60000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false }), async (req, res) => {
    const invoice = await get(req.params.id, req), bytes = await invoicePdf(invoice);
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `${req.query.inline === "1" ? "inline" : "attachment"}; filename="${invoicePdfFilename(invoice.invoiceNumber)}"` }).send(bytes);
  });
  router.get("/invoices/:id", ...guard, async (req, res) => res.json({ invoice: publicInvoice(await get(req.params.id, req), req) }));
  router.post("/invoices", ...guard, async (req, res) => {
    const validated = validateInvoice(req.body, { requireInvoiceNumber: true });
    if (typeof req.body.requestId !== "string" || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(req.body.requestId)) throw billingError("Supply a valid invoice request ID.");
    const [address, bank, contact] = await Promise.all([selectedInvoiceAddress(req.body), selectedBankDetails(req.body), selectedCompanyContact(db, req.body)]);
    const fields = { ...validated, ...address, ...bank, ...contact };
    const createdBy = actor(req), requestKey = `${createdBy.id}:${req.body.requestId}`, hash = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
    let reservation = await requests.findOne({ requestKey });
    if (!reservation) {
      const existing = await records.findOne({ invoiceNumber: fields.invoiceNumber }, { projection: { requestKey: 1 } });
      if (existing && existing.requestKey !== requestKey) throw duplicateInvoiceNumber();
      reservation = { _id: new ObjectId(), requestKey, hash, invoiceNumber: fields.invoiceNumber, createdAt: new Date() };
      try { await requests.insertOne(reservation); }
      catch (error) {
        if (error.code !== 11000) throw error;
        reservation = await requests.findOne({ requestKey });
        if (!reservation) throw duplicateInvoiceNumber();
      }
    }
    if (reservation.deletedAt) throw billingError("This invoice was deleted. Start a new invoice to issue another number.", 410);
    if (reservation.hash !== hash) throw billingError("This save request already belongs to different invoice details. Reopen the form to create another invoice.", 409);
    const now = new Date(), invoice = { _id: reservation._id, ...fields, paymentQrAsset: invoicePaymentQrAsset(fields.logoKey), createdBy, updatedBy: createdBy, ...(staffMode ? { authorizedStaffIds: [req.employee._id.toString()] } : {}), createdAt: reservation.createdAt, updatedAt: now, version: 1, requestKey };
    let created = true;
    try { await records.insertOne(invoice); }
    catch (error) { if (error.code !== 11000) throw error; created = false; }
    // Recheck deletion to cover a retry racing a permanent delete.
    if ((await requests.findOne({ requestKey })).deletedAt) throw billingError("This invoice was deleted.", 410);
    const saved = created ? invoice : await records.findOne({ _id: reservation._id });
    if (!saved) throw billingError("This invoice was deleted.", 410);
    if (created) await realtime?.invoicesChanged("created", saved._id);
    res.status(created ? 201 : 200).json({ invoice: publicInvoice(saved, req) });
  });
  router.put("/invoices/:id", ...guard, async (req, res) => {
    const previous = await get(req.params.id, req);
    if (staffMode && (previous.createdBy?.id !== req.staffAccount._id.toString() || previous.createdBy?.role !== "staff")) throw billingError("You can only edit invoices created by your Staff account.", 403);
    const validated = validateInvoice(req.body);
    if (!Number.isInteger(req.body.version) || req.body.version !== previous.version) throw billingError("This invoice changed in another panel. Reload it before editing.", 409);
    const [address, bank, contact] = await Promise.all([selectedInvoiceAddress(req.body, previous), selectedBankDetails(req.body, previous), selectedCompanyContact(db, req.body, previous)]);
    const fields = { ...validated, ...address, ...bank, ...contact };
    const unsetPriceFields = fields.gstPercent === undefined ? { baseAmount: "", gstPercent: "", gstPaise: "" } : null;
    const update = {
      $set: { ...fields, paymentQrAsset: invoicePaymentQrAsset(fields.logoKey), updatedBy: actor(req), updatedAt: new Date() },
      ...(unsetPriceFields ? { $unset: unsetPriceFields } : {}),
      $inc: { version: 1 },
    };
    const invoice = await records.findOneAndUpdate({ _id: previous._id, version: req.body.version }, update, { returnDocument: "after" });
    if (!invoice) throw billingError("This invoice changed or was deleted. Reload it before editing.", 409);
    await realtime?.invoicesChanged("updated", invoice._id);
    res.json({ invoice: publicInvoice(invoice, req) });
  });
  router.delete("/invoices/:id", ...guard, async (req, res) => {
    const previous = await get(req.params.id, req);
    if (staffMode && (previous.createdBy?.id !== req.staffAccount._id.toString() || previous.createdBy?.role !== "staff")) throw billingError("You can only delete invoices created by your Staff account.", 403);
    const versionMatches = req.query.version === undefined
      ? Number.isInteger(req.body?.version) && req.body.version === previous.version
      : req.query.version === String(previous.version);
    if (!versionMatches) throw billingError("This invoice changed in another panel. Reload it before deleting.", 409);
    // Block creation retries before removal. A stale delete releases only its own
    // claim; a concurrent successful delete keeps its permanent tombstone.
    const deletionToken = new ObjectId().toString();
    const requestFilter = { _id: previous._id };
    try {
      await requests.updateOne({ ...requestFilter, $or: [{ deletedAt: { $exists: false } }, { deletedAt: { $lt: new Date(Date.now() - 60000) } }] }, {
        $set: { deletedAt: new Date(), deletionToken },
        $setOnInsert: { requestKey: previous.requestKey || `legacy:${previous._id}`, invoiceNumber: previous.invoiceNumber, createdAt: previous.createdAt },
      }, { upsert: true });
    } catch (error) {
      if (error.code === 11000) throw billingError("This invoice is already being deleted. Refresh the list.", 409);
      throw error;
    }
    const deleted = await records.findOneAndDelete({ _id: previous._id, version: previous.version });
    if (!deleted) {
      // An expired claim can be recovered after a process restart. Keep the
      // tombstone if another claimant has already removed the record.
      if (await records.findOne({ _id: previous._id }, { projection: { _id: 1 } })) await requests.updateOne({ ...requestFilter, deletionToken }, { $unset: { deletedAt: "", deletionToken: "" } });
      throw billingError("This invoice changed. Reload it before deleting.", 409);
    }
    await realtime?.invoicesChanged("deleted", previous._id);
    res.sendStatus(204);
  });
}
