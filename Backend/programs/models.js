import { defaultPackageTerms } from "./terms.js";

export const programCollection = "tour_programs";
export const programSettingsCollection = "tour_program_settings";
export const itineraryCollection = "tour_itineraries";

export async function ensureProgramModels(db) {
  try {
    await db.createCollection(programCollection, {
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["programId", "programName", "tourName", "duration", "destinations", "days", "quotations", "hotels", "additionalNotes", "status", "company", "version", "requestKey", "createdAt", "updatedAt", "createdBy", "updatedBy", "history"],
          properties: {
            programId: { bsonType: "string", pattern: "^TI-[0-9]{4}-[0-9]{5,}$" },
            programName: { bsonType: "string", minLength: 1, maxLength: 160 },
            tourName: { bsonType: "string", minLength: 1, maxLength: 160 },
            startDate: { bsonType: "string", pattern: "^$|^\\d{4}-\\d{2}-\\d{2}$" },
            duration: { bsonType: "object" }, destinations: { bsonType: "array", maxItems: 30 },
            travellers: { bsonType: ["int", "long", "double"], minimum: 1, maximum: 100000 },
            days: { bsonType: "array", maxItems: 180 }, quotations: { bsonType: "array", maxItems: 100 }, hotels: { bsonType: "array", maxItems: 100 },
            additionalNotes: { bsonType: "string", maxLength: 12000 }, showCompanyHeader: { bsonType: "bool" }, showQuotationTable: { bsonType: "bool" }, showHotelDetails: { bsonType: "bool" }, showPackageTerms: { bsonType: "bool" },
            watermarkImage: { bsonType: ["binData", "null"] }, watermarkOpacity: { bsonType: ["int", "long", "double"], minimum: 5, maximum: 45 },
            pdfHeaderImage: { bsonType: ["binData", "null"] }, pdfHeaderImageWidthMm: { bsonType: ["int", "long", "double"], minimum: 40, maximum: 176 }, pdfHeaderImageHeightMm: { bsonType: ["int", "long", "double"], minimum: 10, maximum: 120 },
            status: { enum: ["draft", "saved"] }, company: { bsonType: "object" }, packageTerms: { bsonType: "object" },
            version: { bsonType: ["int", "long", "double"], minimum: 1 }, requestKey: { bsonType: "string" },
            createdAt: { bsonType: "date" }, updatedAt: { bsonType: "date" }, createdBy: { bsonType: "object" }, updatedBy: { bsonType: "object" },
            history: { bsonType: "array", maxItems: 500 },
          },
        },
      },
      validationLevel: "strict",
      validationAction: "error",
    });
  } catch (error) {
    if (error.code !== 48) throw error;
  }
  await Promise.all([
    db.collection(programCollection).createIndex({ programId: 1 }, { unique: true }),
    db.collection(programCollection).createIndex({ requestKey: 1 }, { unique: true }),
    db.collection(programCollection).createIndex({ updatedAt: -1, _id: -1 }),
    db.collection(programCollection).createIndex({ status: 1, updatedAt: -1 }),
  ]);
  try {
    await db.createCollection(itineraryCollection, {
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["from", "to", "message", "fromKey", "toKey", "messageKey", "version", "createdAt", "updatedAt", "createdBy", "updatedBy"],
          properties: {
            from: { bsonType: "string", minLength: 1, maxLength: 120 },
            to: { bsonType: "string", minLength: 1, maxLength: 120 },
            message: { bsonType: "string", minLength: 1, maxLength: 5000 },
            fromKey: { bsonType: "string", minLength: 1, maxLength: 120 },
            toKey: { bsonType: "string", minLength: 1, maxLength: 120 },
            messageKey: { bsonType: "string", minLength: 1, maxLength: 5000 },
            version: { bsonType: ["int", "long", "double"], minimum: 1 },
            createdAt: { bsonType: "date" }, updatedAt: { bsonType: "date" },
            createdBy: { bsonType: "object" }, updatedBy: { bsonType: "object" },
          },
        },
      },
      validationLevel: "strict",
      validationAction: "error",
    });
  } catch (error) {
    if (error.code !== 48) throw error;
  }
  await Promise.all([
    db.collection(itineraryCollection).createIndex({ fromKey: 1, toKey: 1, messageKey: 1 }, { unique: true }),
    db.collection(itineraryCollection).createIndex({ fromKey: 1, toKey: 1, updatedAt: -1 }),
    db.collection(itineraryCollection).createIndex({ updatedAt: -1, _id: -1 }),
  ]);
  await db.collection(programSettingsCollection).updateOne(
    { _id: "package-terms" },
    { $setOnInsert: { version: 1, sections: defaultPackageTerms(), updatedAt: new Date(), updatedBy: { type: "system", name: "System default" } } },
    { upsert: true },
  );
}
