import { ObjectId } from "mongodb";
import { billingError } from "../vouchers/validation.js";
import { permanentCompanyPhone } from "../../shared/companyContacts.js";

export const permanentCompanyContact = Object.freeze({
  _id: "permanent",
  label: "Permanent company number",
  phone: permanentCompanyPhone,
  permanent: true,
});

const collectionName = "company_contacts";
const phonePattern = /^\+?[0-9][0-9\s().-]{5,24}$/;
const maxCompanyContacts = 200;
const readiness = new WeakMap();

function ensureCompanyContacts(db) {
  let ready = readiness.get(db);
  if (!ready) {
    ready = db.collection(collectionName).createIndex({ phone: 1 }, { unique: true }).catch((error) => {
      readiness.delete(db);
      throw error;
    });
    readiness.set(db, ready);
  }
  return ready;
}

export async function companyContactOptions(db) {
  await ensureCompanyContacts(db);
  const records = await db.collection(collectionName).find({}, { projection: { label: 1, phone: 1, createdAt: 1 } }).sort({ label: 1, phone: 1 }).limit(maxCompanyContacts).toArray();
  const savedAt = ({ _id, createdAt }) => (createdAt instanceof Date ? createdAt : _id.getTimestamp()).getTime();
  const defaultCompanyContactIds = [...records]
    .sort((a, b) => savedAt(b) - savedAt(a) || b._id.toString().localeCompare(a._id.toString()))
    .slice(0, 3)
    .map(({ _id }) => _id.toString());
  if (defaultCompanyContactIds.length < 3) defaultCompanyContactIds.unshift(permanentCompanyContact._id);
  return {
    contacts: [permanentCompanyContact, ...records.map(({ _id, label, phone }) => ({ _id: _id.toString(), label, phone }))],
    defaultCompanyContactIds,
  };
}

export async function selectedCompanyContact(db, body, previous) {
  const suppliedIds = body && Object.hasOwn(body, "companyContactIds");
  const suppliedId = body && Object.hasOwn(body, "companyContactId");
  const previousIds = Array.isArray(previous?.companyContactIds) ? previous.companyContactIds : [previous?.companyContactId || permanentCompanyContact._id];
  const requestedIds = suppliedIds
    ? body.companyContactIds
    : suppliedId
      ? [body.companyContactId]
      : previousIds;
  const invalid = !Array.isArray(requestedIds)
    || requestedIds.length > 3
    || requestedIds.length === 0
    || requestedIds[0] === ""
    || requestedIds.some((id) => typeof id !== "string")
    || requestedIds.filter(Boolean).length === 0
    || new Set(requestedIds.filter(Boolean)).size !== requestedIds.filter(Boolean).length;
  if (invalid) {
    throw billingError("Choose one to three different company contact numbers.", 400, {
      companyContactIds: "Choose a required first number and up to two additional numbers.",
      companyContactId: "Choose a saved company contact number.",
    });
  }
  const contactIds = requestedIds.filter(Boolean);
  const previousPhones = Array.isArray(previous?.companyPhones) ? previous.companyPhones : [previous?.companyPhone || ""];
  const previousPhoneById = new Map(previousIds.map((id, index) => [id, previousPhones[index] || previous?.companyPhone || ""]));
  const companies = await Promise.all(contactIds.map(async (contactId) => {
    if (contactId === permanentCompanyContact._id) return { id: contactId, phone: permanentCompanyContact.phone };
    if (/^[a-f\d]{24}$/i.test(contactId)) {
      const contact = await db.collection(collectionName).findOne({ _id: new ObjectId(contactId) });
      if (contact) return { id: contact._id.toString(), phone: contact.phone };
    }
    const savedPhone = previousPhoneById.get(contactId);
    if (savedPhone) return { id: contactId, phone: savedPhone };
    throw billingError("Select an available company contact number.", 400, {
      companyContactIds: "A selected contact is no longer available. Choose a saved contact.",
      companyContactId: "Select a saved company contact number.",
    });
  }));
  const companyContactIds = companies.map(({ id }) => id);
  const companyPhones = companies.map(({ phone }) => phone);
  return {
    companyContactIds,
    companyPhones,
    companyContactId: companyContactIds[0],
    companyPhone: companyPhones.join(" / "),
  };
}

export function registerContactRoutes({ management, db, requireAdmin, realtime }) {
  const contacts = db.collection(collectionName);
  management.get("/contacts", requireAdmin, async (_req, res) => {
    const { contacts } = await companyContactOptions(db);
    res.json({ contacts });
  });
  management.post("/contacts", requireAdmin, async (req, res) => {
    const label = typeof req.body?.label === "string" ? req.body.label.trim() : "";
    const batch = req.body?.phones !== undefined;
    const requested = batch ? req.body.phones : [req.body?.phone];
    if (!label || label.length > 80) throw billingError("Enter a contact label of up to 80 characters.", 400);
    if (!Array.isArray(requested) || !requested.length || requested.length > maxCompanyContacts) {
      throw billingError(`Enter between 1 and ${maxCompanyContacts} contact numbers.`, 400);
    }
    const phones = requested.map((phone) => typeof phone === "string" ? phone.trim().replace(/\s+/g, " ") : "");
    if (phones.some((phone) => !phonePattern.test(phone))) throw billingError("Enter a valid phone number in each field.", 400);
    const permanentDigits = permanentCompanyContact.phone.replace(/\D/g, "");
    if (phones.some((phone) => phone.replace(/\D/g, "") === permanentDigits)) {
      throw billingError("The permanent company number is already available and cannot be added again.", 409, { phone: "This permanent number is already listed." });
    }
    if (new Set(phones).size !== phones.length) throw billingError("Enter each contact number only once.", 409);
    await ensureCompanyContacts(db);
    const newCount = await contacts.countDocuments({ phone: { $nin: phones } });
    if (newCount + phones.length > maxCompanyContacts) {
      throw billingError(`You can save up to ${maxCompanyContacts} additional company contact numbers.`, 409);
    }
    const now = new Date();
    const entries = phones.map((phone) => ({ label, phone, createdAt: now, updatedAt: now }));
    const result = await contacts.bulkWrite(entries.map(({ phone, ...details }) => ({
      updateOne: { filter: { phone }, update: { $setOnInsert: details }, upsert: true },
    })), { ordered: false });
    const added = entries.flatMap((entry, index) => {
      const id = result.upsertedIds[index];
      return id ? [{ ...entry, _id: id.toString() }] : [];
    });
    if (added.length) void realtime?.voucherOptionsChanged("contact", "created", added[0]._id);
    if (batch) {
      const duplicatePhones = phones.filter((_, index) => !result.upsertedIds[index]);
      return res.status(added.length ? 201 : 200).json({ contacts: added, duplicatePhones });
    }
    if (!added.length) throw billingError("This contact number is already saved.", 409, { phone: "Choose a different number." });
    res.status(201).json({ contact: added[0] });
  });
  management.delete("/contacts/:id", requireAdmin, async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: "Choose a saved contact number." });
    const result = await contacts.deleteOne({ _id: new ObjectId(req.params.id) });
    if (result.deletedCount) void realtime?.voucherOptionsChanged("contact", "deleted", req.params.id);
    res.sendStatus(204);
  });
}
