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
  const contacts = await db.collection(collectionName).find({}, { projection: { label: 1, phone: 1 } }).sort({ label: 1, phone: 1 }).limit(200).toArray();
  return [permanentCompanyContact, ...contacts.map((contact) => ({ ...contact, _id: contact._id.toString() }))];
}

export async function selectedCompanyContact(db, body, previous) {
  const suppliedId = body && Object.hasOwn(body, "companyContactId");
  if (suppliedId && (typeof body.companyContactId !== "string" || !body.companyContactId)) {
    throw billingError("Select an available company contact number.", 400, { companyContactId: "Select a saved company contact number." });
  }
  const contactId = suppliedId ? body.companyContactId : previous?.companyContactId || permanentCompanyContact._id;
  if (contactId === permanentCompanyContact._id) {
    return { companyContactId: contactId, companyPhone: permanentCompanyContact.phone };
  }
  if (/^[a-f\d]{24}$/i.test(contactId)) {
    const contact = await db.collection(collectionName).findOne({ _id: new ObjectId(contactId) });
    if (contact) return { companyContactId: contact._id.toString(), companyPhone: contact.phone };
  }
  if (previous?.companyContactId === contactId && previous.companyPhone) {
    return { companyContactId: contactId, companyPhone: previous.companyPhone };
  }
  throw billingError("Select an available company contact number.", 400, { companyContactId: "Select a saved company contact number." });
}

export function registerContactRoutes({ management, db, requireAdmin }) {
  const contacts = db.collection(collectionName);
  management.get("/contacts", requireAdmin, async (_req, res) => {
    res.json({ contacts: await companyContactOptions(db) });
  });
  management.post("/contacts", requireAdmin, async (req, res) => {
    await ensureCompanyContacts(db);
    const label = typeof req.body?.label === "string" ? req.body.label.trim() : "";
    const phone = typeof req.body?.phone === "string" ? req.body.phone.trim().replace(/\s+/g, " ") : "";
    if (!label || label.length > 80 || !phonePattern.test(phone)) {
      throw billingError("Enter a contact label and valid phone number.", 400, {
        ...(!label ? { label: "Enter a contact label." } : {}),
        ...(!phonePattern.test(phone) ? { phone: "Enter a valid phone number." } : {}),
      });
    }
    if (phone.replace(/\D/g, "") === permanentCompanyContact.phone.replace(/\D/g, "")) {
      throw billingError("The permanent company number is already available and cannot be added again.", 409, { phone: "This permanent number is already listed." });
    }
    if (await contacts.countDocuments() >= maxCompanyContacts) {
      throw billingError(`You can save up to ${maxCompanyContacts} additional company contact numbers.`, 409);
    }
    const now = new Date();
    const contact = { label, phone, createdAt: now, updatedAt: now };
    try {
      const result = await contacts.insertOne(contact);
      res.status(201).json({ contact: { _id: result.insertedId.toString(), label, phone, createdAt: now, updatedAt: now } });
    } catch (error) {
      if (error.code === 11000) throw billingError("This contact number is already saved.", 409, { phone: "Choose a different number." });
      throw error;
    }
  });
  management.delete("/contacts/:id", requireAdmin, async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: "Choose a saved contact number." });
    await ensureCompanyContacts(db);
    const result = await contacts.deleteOne({ _id: new ObjectId(req.params.id) });
    if (!result.deletedCount) return res.status(404).json({ message: "Contact number not found." });
    res.sendStatus(204);
  });
}