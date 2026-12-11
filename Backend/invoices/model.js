import { invoiceBasePaiseMax, invoiceNumberMaxLength, invoiceNumberPattern } from "../../shared/invoices.js";

export const invoiceCollection = "billing_invoices";
const readiness = new WeakMap();
export function ensureInvoiceModels(db) {
  let ready = readiness.get(db);
  if (!ready) {
    ready = initializeInvoiceModels(db).catch((error) => {
      readiness.delete(db);
      throw error;
    });
    readiness.set(db, ready);
  }
  return ready;
}
async function initializeInvoiceModels(db) {
  const string = { bsonType: "string" }, numeric = { bsonType: ["int", "long", "double", "decimal"] };
  const options = { validator: { $jsonSchema: {
    bsonType: "object", required: ["invoiceNumber", "invoiceDate", "clientName", "agentName", "totalPerson", "totalAmount", "totalPaise", "recipientDetails", "companyBankDetails", "paymentQrAsset", "notes", "createdBy", "updatedBy", "createdAt", "updatedAt", "version", "requestKey"],
    properties: {
      invoiceNumber: { ...string, maxLength: invoiceNumberMaxLength, pattern: invoiceNumberPattern }, invoiceDate: { ...string, pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
      clientName: { ...string, minLength: 1, maxLength: 160 }, agentName: { ...string, maxLength: 160 }, totalPerson: { ...numeric, minimum: 1, maximum: 999999, multipleOf: 1 },
      perPersonAmount: { ...numeric, minimum: 0.01, maximum: 99999999.99 },
      baseAmount: { ...numeric, minimum: 0.01, maximum: invoiceBasePaiseMax / 100 },
      gstPercent: { ...numeric, minimum: 0, maximum: 100 }, gstPaise: { ...numeric, minimum: 0, maximum: invoiceBasePaiseMax, multipleOf: 1 },
      totalAmount: { ...numeric, minimum: 0.01, maximum: 2 * invoiceBasePaiseMax / 100 }, totalPaise: { ...numeric, minimum: 1, maximum: 2 * invoiceBasePaiseMax, multipleOf: 1 },
      headerAddressId: { bsonType: "string", pattern: "^(|[a-fA-F0-9]{24})$" }, companyAddress: { ...string, maxLength: 600 },
      companyContactId: { bsonType: "string", pattern: "^(permanent|[a-fA-F0-9]{24})$" }, companyPhone: { ...string, maxLength: 100 },
      companyContactIds: { bsonType: "array", maxItems: 3, items: { ...string, pattern: "^(permanent|[a-fA-F0-9]{24})$" } },
      companyPhones: { bsonType: "array", maxItems: 3, items: { ...string, maxLength: 30 } },
      branchAddressId: { bsonType: "string", pattern: "^(|[a-fA-F0-9]{24})$" }, gstId: { bsonType: "string", pattern: "^(|[a-fA-F0-9]{24})$" },
      recipientDetails: { ...string, maxLength: 4000 }, notes: { ...string, maxLength: 6000 }, description: { ...string, maxLength: 300 },
      invoiceType: { enum: ["invoice", "tax_invoice"] }, companyBankDetails: { bsonType: "object", required: ["accountName", "accountNumber", "ifsc", "branch", "accountType", "gstin"] },
      paymentQrAsset: { enum: ["payment-QR", "Joyvacation QR"] }, createdBy: { bsonType: "object" }, updatedBy: { bsonType: "object" },
      createdAt: { bsonType: "date" }, updatedAt: { bsonType: "date" }, version: { ...numeric, minimum: 1, multipleOf: 1 }, requestKey: string,
    },
  } }, validationLevel: "strict", validationAction: "error" };
  try { await db.createCollection(invoiceCollection, options); }
  catch (error) { if (error.code !== 48) throw error; await db.command({ collMod: invoiceCollection, ...options }); }
  await Promise.all([
    db.collection(invoiceCollection).createIndex({ invoiceNumber: 1 }, { unique: true }),
    db.collection(invoiceCollection).createIndex({ requestKey: 1 }, { unique: true }),
    db.collection(invoiceCollection).createIndex({ invoiceDate: -1, _id: -1 }),
    db.collection("invoice_requests").createIndex({ requestKey: 1 }, { unique: true }),
    db.collection("invoice_requests").createIndex({ invoiceNumber: 1 }, { unique: true }),
  ]);
}
