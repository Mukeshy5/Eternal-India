import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { rateLimit } from "express-rate-limit";
import sharp from "sharp";
import { letterCompany } from "../../shared/employmentLetters.js";
import { technicalAccess } from "../festivals/permissions.js";
import { authenticateStaff, staffCookie } from "../staff-portal/auth.js";
import { itineraryCollection, programCollection, programSettingsCollection } from "./models.js";
import { fullProgramPermissions } from "../../shared/programs.js";
import { validateProgram } from "./validation.js";
import { defaultPackageTerms, normalizePackageTerms } from "./terms.js";
import { tourProgramPdf } from "./documents.js";
import { tourProgramWord } from "./word.js";

const validId = (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value) ? new ObjectId(value) : null;
const validKey = (value) => typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const excluded = { "company.logoBytes": 0, requestHash: 0 };
const watermarkLimit = 1_500_000;
const binaryBuffer = (value) => {
  if (Buffer.isBuffer(value)) return value;
  if (value?.buffer) return Buffer.from(value.buffer).subarray(0, value.position || value.buffer.length);
  return null;
};
const publicRecord = (record, includeImages = false) => {
  if (!record) return record;
  const { company, requestHash: _hash, watermarkImage, pdfHeaderImage, ...rest } = record;
  const { logoBytes: _logo, ...publicCompany } = company || {};
  const watermark = includeImages ? binaryBuffer(watermarkImage) : null;
  const headerImage = includeImages ? binaryBuffer(pdfHeaderImage) : null;
  return { ...rest, ...(includeImages ? { watermarkImage: watermark ? `data:image/png;base64,${watermark.toString("base64")}` : "", pdfHeaderImage: headerImage ? `data:image/png;base64,${headerImage.toString("base64")}` : "" } : {}), company: publicCompany };
};
const reuseProgramImage = (dataUrl, storedImage) => {
  const stored = binaryBuffer(storedImage);
  return dataUrl && stored && dataUrl === `data:image/png;base64,${stored.toString("base64")}` ? stored : null;
};
const listProjection = { _id: 1, programId: 1, programName: 1, tourName: 1, duration: 1, travellers: 1, status: 1, updatedAt: 1, version: 1 };
const projection = { ...excluded, watermarkImage: 0, pdfHeaderImage: 0 };
const detailProjection = { ...excluded };
const searchPattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cleanText = (value, max) => typeof value === "string" ? value.trim().replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, max) : "";
const itineraryKey = (value) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
const itineraryRouteTaken = async (collection, fields, exceptId = null) => Boolean(await collection.findOne({
  fromKey: fields.fromKey,
  toKey: fields.toKey,
  ...(exceptId ? { _id: { $ne: exceptId } } : {}),
}, { projection: { _id: 1 } }));
const parseItinerary = (body) => {
  const from = cleanText(body?.from, 120), to = cleanText(body?.to, 120), message = cleanText(body?.message, 5000);
  if (!from || !to || !message) return null;
  return { from, to, message, fromKey: itineraryKey(from), toKey: itineraryKey(to), messageKey: itineraryKey(message) };
};
const publicItinerary = (record) => {
  if (!record) return record;
  const { fromKey: _fromKey, toKey: _toKey, messageKey: _messageKey, ...publicRecord } = record;
  return publicRecord;
};
const actorFor = (req) => req.staffAccount
  ? { type: "staff", id: req.staffAccount._id.toString(), staffId: req.employee._id.toString(), name: req.employee.name, employeeId: req.employee.employeeId }
  : { type: req.originalUrl.startsWith("/api/technical/") ? "technical" : "admin", id: req.admin._id.toString(), name: req.admin.name || req.admin.email, email: req.admin.email };

async function normalizeProgramImage(dataUrl, label) {
  if (!dataUrl) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error(`Use a PNG, JPEG or WebP ${label} image.`);
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length > watermarkLimit) throw new Error(`The ${label} image must be 1.5 MB or smaller.`);
  let metadata;
  try { metadata = await sharp(bytes, { limitInputPixels: 16_000_000 }).metadata(); }
  catch { throw new Error(`The ${label} image is invalid or could not be processed.`); }
  if (!["png", "jpeg", "webp"].includes(metadata.format) || metadata.format !== match[1] || !metadata.width || !metadata.height) {
    throw new Error(`The ${label} image content does not match its file type.`);
  }
  let image;
  try {
    image = await sharp(bytes, { limitInputPixels: 16_000_000 })
      .rotate()
      .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
      .png({ palette: true, quality: 80, effort: 8 })
      .toBuffer();
  } catch { throw new Error(`The ${label} image could not be optimized.`); }
  if (image.length > watermarkLimit) throw new Error(`The optimized ${label} image is too large. Choose a simpler image.`);
  return image;
}

export function registerProgramRoutes({ app, management, db, requireAdmin, config, dataControl }) {
  const programs = db.collection(programCollection), settings = db.collection(programSettingsCollection), itineraries = db.collection(itineraryCollection), router = Router();
  let companyLogoPromise;
  const pdfLimit = rateLimit({ windowMs: 60000, limit: 30, keyGenerator: (req) => req.staffAccount?._id?.toString() || req.admin?._id?.toString() || "tour-program-unknown-account", standardHeaders: "draft-8", legacyHeaders: false, message: { message: "Too many itinerary PDF requests. Please wait a minute and try again." } });
  const companyLogo = () => {
    if (!companyLogoPromise) {
      const path = fileURLToPath(new URL("../../frontend/public/logo.webp", import.meta.url));
      companyLogoPromise = readFile(path)
        .then((bytes) => sharp(bytes).resize({ width: 500, withoutEnlargement: true }).png().toBuffer())
        .catch((error) => { companyLogoPromise = null; throw error; });
    }
    return companyLogoPromise;
  };
  const companyDetails = async () => {
    const saved = await db.collection("employment_letter_settings").findOne({ _id: "company" }, { projection: { company: 1 } });
    return { ...letterCompany, ...(saved?.company || {}), name: saved?.company?.name || config.companyName || letterCompany.name, email: saved?.company?.email || config.smtp.from || config.email.from || "", logoBytes: await companyLogo() };
  };
  const packageTerms = async () => {
    await settings.updateOne({ _id: "package-terms" }, { $setOnInsert: { version: 1, sections: defaultPackageTerms(), updatedAt: new Date(), updatedBy: { type: "system", name: "System default" } } }, { upsert: true });
    return settings.findOne({ _id: "package-terms" });
  };
  const managementGuard = (action = "view") => [requireAdmin, (req, res, next) => {
    if (!req.originalUrl.startsWith("/api/technical/")) return next();
    const access = technicalAccess(req.admin, config);
    const permission = action === "view" || action === "export" ? "dashboard" : "settings";
    if (!access.technical || !access.permissions.includes(permission)) return res.status(403).json({ message: "Your Technical Panel permissions do not allow this tour program action." });
    next();
  }];
  const staffSession = async (req, res, next) => {
    const auth = await authenticateStaff({ db, config, token: req.cookies?.[staffCookie] });
    if (!auth) return res.status(401).json({ message: "Your staff session expired or access was disabled. Please sign in again." });
    req.staffAccount = auth.account;
    req.employee = auth.employee;
    req.staffClaims = auth.claims;
    next();
  };
  const staffGuard = (permission = "view") => [staffSession, (req, res, next) => {
    const permissions = Array.isArray(req.staffAccount.programPermissions) ? req.staffAccount.programPermissions : fullProgramPermissions;
    const required = permission === "settings" ? "edit" : permission;
    if (!permissions.includes(required)) return res.status(403).json({ message: "Your Staff Login does not have permission for this tour program action." });
    next();
  }];
  const permissionsFor = (req) => {
    if (req.staffAccount) return Array.isArray(req.staffAccount.programPermissions) ? req.staffAccount.programPermissions : fullProgramPermissions;
    if (!req.originalUrl.startsWith("/api/technical/")) return ["view", "create", "edit", "delete", "export", "manageTerms"];
    const access = technicalAccess(req.admin, config);
    return ["view", ...(access.permissions.includes("dashboard") ? ["export"] : []), ...(access.permissions.includes("settings") ? ["create", "edit", "delete", "manageTerms"] : [])];
  };
  const sendPdf = (res, pdf, record, download) => res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${record.programId}.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  }).send(pdf);
  const sendWord = (res, word, record) => res.set({
    "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "Content-Disposition": `attachment; filename="${record.programId}.docx"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  }).send(word);

  async function list(req, res) {
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const status = ["draft", "saved"].includes(req.query.status) ? req.query.status : "";
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1)), limit = 20;
    const filter = { ...(status ? { status } : {}), ...(search ? { $or: ["programId", "programName", "tourName", "destinations"].map((key) => ({ [key]: { $regex: searchPattern(search), $options: "i" } })) } : {}) };
    const [records, total, company, activeTerms] = await Promise.all([
      programs.find(filter, { projection: listProjection }).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      programs.countDocuments(filter), companyDetails(), packageTerms(),
    ]);
    res.set("Cache-Control", "private, no-store").json({ programs: records.map(publicRecord), total, page, pages: Math.max(1, Math.ceil(total / limit)), company: publicRecord({ company }).company, packageTerms: { version: activeTerms.version, sections: activeTerms.sections, updatedAt: activeTerms.updatedAt, updatedBy: activeTerms.updatedBy }, permissions: permissionsFor(req) });
  }
  async function getPackageTerms(req, res) {
    const active = await packageTerms();
    res.set("Cache-Control", "private, no-store").json({ packageTerms: { version: active.version, sections: active.sections, updatedAt: active.updatedAt, updatedBy: active.updatedBy } });
  }
  async function updatePackageTerms(req, res) {
    const active = await packageTerms();
    if (!Number.isInteger(req.body?.version) || req.body.version !== active.version) return res.status(409).json({ message: "Package terms changed in another session. Refresh them before saving." });
    let sections;
    try { sections = req.body.reset === true ? defaultPackageTerms() : normalizePackageTerms({ sections: req.body.sections }); }
    catch (error) { return res.status(400).json({ message: error.message || "Please check the package terms and try again." }); }
    const saved = await settings.findOneAndUpdate(
      { _id: "package-terms", version: active.version },
      { $set: { sections, updatedAt: new Date(), updatedBy: actorFor(req) }, $inc: { version: 1 } },
      { returnDocument: "after" },
    );
    if (!saved) return res.status(409).json({ message: "Package terms changed in another session. Refresh them before saving." });
    res.set("Cache-Control", "private, no-store").json({ packageTerms: { version: saved.version, sections: saved.sections, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy } });
  }
  async function detail(req, res) {
    const id = validId(req.params.id), record = id && await programs.findOne({ _id: id }, { projection: detailProjection });
    if (!record) return res.status(404).json({ message: "Tour program not found." });
    res.set("Cache-Control", "private, no-store").json({ program: publicRecord(record, true) });
  }
  async function listItineraries(req, res) {
    const from = typeof req.query.from === "string" ? itineraryKey(req.query.from).slice(0, 120) : "";
    const to = typeof req.query.to === "string" ? itineraryKey(req.query.to).slice(0, 120) : "";
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const filter = {
      ...(from ? { fromKey: from } : {}),
      ...(to ? { toKey: to } : {}),
      ...(search ? { $or: ["from", "to", "message"].map((key) => ({ [key]: { $regex: searchPattern(search), $options: "i" } })) } : {}),
    };
    const records = await itineraries.find(filter).sort({ fromKey: 1, toKey: 1, updatedAt: -1, _id: -1 }).toArray();
    res.set("Cache-Control", "private, no-store").json({ itineraries: records.map(publicItinerary), total: records.length });
  }
  async function createItinerary(req, res) {
    const fields = parseItinerary(req.body);
    if (!fields) return res.status(400).json({ message: "Enter a starting location, destination and itinerary message." });
    if (await itineraryRouteTaken(itineraries, fields)) return res.status(409).json({ message: "Data is already saved for this From and To route. Edit the existing itinerary instead." });
    const now = new Date(), actor = actorFor(req), record = { ...fields, version: 1, createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor };
    try {
      const result = await itineraries.insertOne(record);
      res.status(201).json({ itinerary: publicItinerary({ ...record, _id: result.insertedId }) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      res.status(409).json({ message: "This itinerary message already exists for the same route." });
    }
  }
  async function updateItinerary(req, res) {
    const id = validId(req.params.id);
    if (!id) return res.status(400).json({ message: "Choose a valid saved itinerary." });
    if (!Number.isInteger(req.body?.version) || req.body.version < 1) return res.status(400).json({ message: "Refresh this itinerary before saving your changes." });
    const fields = parseItinerary(req.body);
    if (!fields) return res.status(400).json({ message: "Enter a starting location, destination and itinerary message." });
    const current = await itineraries.findOne({ _id: id }, { projection: { version: 1, fromKey: 1, toKey: 1 } });
    if (!current) return res.status(404).json({ message: "Saved itinerary not found." });
    if (current.version !== req.body.version) return res.status(409).json({ message: "This itinerary changed. Refresh it before saving." });
    if ((fields.fromKey !== current.fromKey || fields.toKey !== current.toKey) && await itineraryRouteTaken(itineraries, fields, id)) return res.status(409).json({ message: "Data is already saved for this From and To route. Edit the existing itinerary instead." });
    const now = new Date(), actor = actorFor(req);
    try {
      const saved = await itineraries.findOneAndUpdate(
        { _id: id, version: current.version },
        { $set: { ...fields, updatedAt: now, updatedBy: actor }, $inc: { version: 1 } },
        { returnDocument: "after" },
      );
      if (!saved) return res.status(409).json({ message: "This itinerary changed. Refresh it before saving." });
      res.json({ itinerary: publicItinerary(saved) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      res.status(409).json({ message: "This itinerary message already exists for the same route." });
    }
  }
  async function removeItinerary(req, res) {
    const id = validId(req.params.id);
    if (!id || !Number.isInteger(req.body?.version) || req.body.version < 1) return res.status(400).json({ message: "Choose a saved itinerary and its current version." });
    if (req.staffAccount && dataControl) {
      return dataControl.withQueuedLock(async (check) => {
        const current = await itineraries.findOne({ _id: id }, { projection: { version: 1 } });
        if (!current) return res.status(404).json({ message: "Saved itinerary not found." });
        if (current.version !== req.body.version) return res.status(409).json({ message: "This itinerary changed or was deleted. Refresh the list before deleting." });
        await dataControl.createBackup({ actor: { _id: req.staffAccount._id.toString() }, reason: "before-manual-delete", check });
        await check();
        const result = await itineraries.deleteOne({ _id: id, version: req.body.version });
        if (!result.deletedCount) return res.status(409).json({ message: "This itinerary changed or was deleted. Refresh the list before deleting." });
        return res.sendStatus(204);
      });
    }
    const result = await itineraries.deleteOne({ _id: id, version: req.body.version });
    if (!result.deletedCount) return res.status(409).json({ message: "This itinerary changed or was deleted. Refresh the list before deleting." });
    res.sendStatus(204);
  }
  async function create(req, res) {
    if (!validKey(req.body?.requestKey)) return res.status(400).json({ message: "Reopen the tour program editor and try again." });
    const payloadHash = hash(JSON.stringify({ ...req.body, requestKey: undefined }));
    const previous = await programs.findOne({ requestKey: req.body.requestKey }, { projection: { "company.logoBytes": 0 } });
    if (previous) return previous.requestHash === payloadHash ? res.json({ program: publicRecord(previous, true) }) : res.status(409).json({ message: "This save request was already used for different content. Reopen the saved program before editing." });
    const { fields: validatedFields, errors } = validateProgram(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ message: "Please check the highlighted tour program details.", errors });
    let fields;
    try {
      const [watermarkImage, pdfHeaderImage] = await Promise.all([
        normalizeProgramImage(validatedFields.watermarkImage, "watermark"),
        normalizeProgramImage(validatedFields.pdfHeaderImage, "PDF header"),
      ]);
      fields = { ...validatedFields, watermarkImage, pdfHeaderImage };
    }
    catch (error) { return res.status(400).json({ message: error.message || "The watermark image could not be processed." }); }
    const now = new Date(), actor = actorFor(req), year = now.getFullYear();
    const counter = await db.collection("tour_program_counters").findOneAndUpdate({ _id: String(year) }, { $inc: { sequence: 1 } }, { upsert: true, returnDocument: "after" });
    const activeTerms = await packageTerms();
    const record = {
      ...fields,
      packageTerms: { version: activeTerms.version, sections: activeTerms.sections },
      _id: new ObjectId(),
      programId: `TI-${year}-${String(counter.sequence).padStart(5, "0")}`,
      company: await companyDetails(),
      version: 1,
      requestKey: req.body.requestKey,
      requestHash: payloadHash,
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
      updatedBy: actor,
      history: [{ version: 1, status: fields.status, action: "created", at: now, by: actor }],
    };
    try { await programs.insertOne(record); }
    catch (error) {
      if (error.code !== 11000) throw error;
      const retry = await programs.findOne({ requestKey: req.body.requestKey }, { projection: { "company.logoBytes": 0 } });
      if (retry?.requestHash === payloadHash) return res.json({ program: publicRecord(retry, true) });
      return res.status(409).json({ message: "A program already used this save request. Refresh the program list and try again." });
    }
    res.status(201).json({ program: publicRecord(record, true) });
  }
  async function update(req, res) {
    const id = validId(req.params.id), current = id && await programs.findOne({ _id: id }, { projection: detailProjection });
    if (!current) return res.status(404).json({ message: "Tour program not found." });
    if (!Number.isInteger(req.body?.version) || req.body.version !== current.version) return res.status(409).json({ message: "This tour program changed. Refresh it before saving." });
    const { fields: validatedFields, errors } = validateProgram(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ message: "Please check the highlighted tour program details.", errors });
    let fields;
    try {
      const [watermarkImage, pdfHeaderImage] = await Promise.all([
        reuseProgramImage(validatedFields.watermarkImage, current.watermarkImage) || normalizeProgramImage(validatedFields.watermarkImage, "watermark"),
        reuseProgramImage(validatedFields.pdfHeaderImage, current.pdfHeaderImage) || normalizeProgramImage(validatedFields.pdfHeaderImage, "PDF header"),
      ]);
      fields = { ...validatedFields, watermarkImage, pdfHeaderImage };
    }
    catch (error) { return res.status(400).json({ message: error.message || "The watermark image could not be processed." }); }
    const now = new Date(), actor = actorFor(req), version = current.version + 1;
    const updated = await programs.findOneAndUpdate(
      { _id: current._id, version: current.version },
      { $set: { ...fields, updatedAt: now, updatedBy: actor }, $inc: { version: 1 }, $push: { history: { $each: [{ version, status: fields.status, action: "updated", at: now, by: actor }], $slice: -500 } } },
      { returnDocument: "after", projection },
    );
    if (!updated) return res.status(409).json({ message: "This tour program changed. Refresh it before saving." });
    res.json({ program: publicRecord({ ...updated, watermarkImage: fields.watermarkImage, pdfHeaderImage: fields.pdfHeaderImage }, true) });
  }
  async function remove(req, res) {
    const id = validId(req.params.id);
    if (!id || !Number.isInteger(req.body?.version) || req.body.version < 1) return res.status(400).json({ message: "Choose a saved tour program and its current version." });
    if (req.staffAccount && dataControl) {
      return dataControl.withQueuedLock(async (check) => {
        const current = await programs.findOne({ _id: id }, { projection: { version: 1 } });
        if (!current) return res.status(404).json({ message: "Tour program not found." });
        if (current.version !== req.body.version) return res.status(409).json({ message: "This tour program changed or was deleted. Refresh the list before deleting." });
        await dataControl.createBackup({ actor: { _id: req.staffAccount._id.toString() }, reason: "before-manual-delete", check });
        await check();
        const result = await programs.deleteOne({ _id: id, version: req.body.version });
        if (!result.deletedCount) return res.status(409).json({ message: "This tour program changed or was deleted. Refresh the list before deleting." });
        return res.sendStatus(204);
      });
    }
    const result = await programs.deleteOne({ _id: id, version: req.body.version });
    if (!result.deletedCount) return res.status(409).json({ message: "This tour program changed or was deleted. Refresh the list before deleting." });
    res.sendStatus(204);
  }
  async function pdf(req, res) {
    const id = validId(req.params.id), record = id && await programs.findOne({ _id: id }, { projection: { requestHash: 0 } });
    if (!record) return res.status(404).json({ message: "Tour program not found." });
    sendPdf(res, await tourProgramPdf(record), record, req.query.download === "true");
  }
  async function word(req, res) {
    const id = validId(req.params.id), record = id && await programs.findOne({ _id: id }, { projection: { requestHash: 0 } });
    if (!record) return res.status(404).json({ message: "Tour program not found." });
    sendWord(res, await tourProgramWord(record), record);
  }
  const registerRoutes = (target, guard) => {
    target.get("/programs", ...guard("view"), list);
    target.get("/itineraries", ...guard("view"), listItineraries);
    target.post("/itineraries", ...guard("create"), createItinerary);
    target.patch("/itineraries/:id", ...guard("edit"), updateItinerary);
    target.delete("/itineraries/:id", ...guard("delete"), removeItinerary);
    target.get("/program-settings/package-terms", ...guard("view"), getPackageTerms);
    target.put("/program-settings/package-terms", ...guard("settings"), updatePackageTerms);
    target.get("/programs/:id", ...guard("view"), detail);
    target.post("/programs", ...guard("create"), pdfLimit, create);
    target.patch("/programs/:id", ...guard("edit"), pdfLimit, update);
    target.delete("/programs/:id", ...guard("delete"), remove);
    target.get("/programs/:id/pdf", ...guard("export"), pdfLimit, pdf);
    target.get("/programs/:id/word", ...guard("export"), pdfLimit, word);
  };
  registerRoutes(router, managementGuard);
  management.use(router);
  const staffRouter = Router();
  registerRoutes(staffRouter, staffGuard);
  app.use("/api/staff", staffRouter);
}
