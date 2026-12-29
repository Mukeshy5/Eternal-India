import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { inflateSync } from "node:zlib";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import { readConfig } from "../config/env.js";
import { connectDatabase } from "../config/database.js";
import { ensureAdmin, hashPassword } from "../lib/passwords.js";
import { cookieHeader } from "../lib/cookies.js";
import { createApp } from "../app.js";
import { validateProgram } from "../programs/validation.js";
import { tourProgramPdf } from "../programs/documents.js";

const day = (dayNo) => ({ dayNo, title: `Day ${dayNo}`, destination: "Jaipur", requirements: "Comfortable shoes", activities: "City palace and local market", travelDetails: "Private coach", additionalDetails: "Guide included", notes: "Breakfast at hotel" });
const programInput = (requestKey = randomUUID()) => ({
  requestKey,
  programName: "Rajasthan Heritage Circuit",
  tourName: "Royal Rajasthan",
  startDate: "2027-02-15",
  duration: { days: 2, nights: 1 },
  destinations: ["Jaipur", "Jodhpur"],
  travellers: 4,
  days: [day(1), { ...day(2), destination: "Jodhpur" }],
  quotations: [{ persons: 4, costPerPerson: "12500.50", transportation: "Air-conditioned coach" }],
  hotels: [{ name: "Heritage House", category: "4 Star", duration: "1 night", destination: "Jaipur" }],
  additionalNotes: "Includes breakfast and local guide.",
  status: "draft",
});

function requestFor(base, cookie = "") {
  return (path, { method = "GET", body, sessionCookie = cookie } = {}) => fetch(`${base}${path}`, {
    method,
    headers: { Origin: "http://localhost:5173", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(sessionCookie ? { Cookie: sessionCookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("tour program validation and PDF pagination", async () => {
  const valid = validateProgram(programInput());
  assert.deepEqual(valid.errors, {});
  assert.equal(valid.fields.quotations[0].costPerPersonPaise, 1_250_050);
  assert.equal(valid.fields.showCompanyHeader, true, "legacy callers keep the existing branded PDF behavior");
  assert.equal(valid.fields.showQuotationTable, true);
  assert.equal(valid.fields.showHotelDetails, true);
  assert.equal(valid.fields.showPackageTerms, true);
  assert.equal(valid.fields.watermarkOpacity, 20);
  assert.equal(valid.fields.watermarkImage, "");
  const templateId = new ObjectId().toString();
  const datedDay = validateProgram({ ...programInput(), days: [{ ...day(1), date: "2027-02-15", itineraryFrom: "Delhi", itineraryTo: "Agra", itinerary: { itineraryId: templateId, from: "Delhi", to: "Agra", message: "Visit the Taj Mahal.", additionalDetails: "Guide arranged." } }, day(2)] });
  assert.deepEqual(datedDay.errors, {});
  assert.equal(datedDay.fields.days[0].date, "2027-02-15");
  assert.equal(datedDay.fields.days[0].itinerary.itineraryId, templateId);
  assert.equal(datedDay.fields.days[0].itinerary.message, "Visit the Taj Mahal.");
  const savedWithTemplate = validateProgram({ ...programInput(), status: "saved", days: [{ dayNo: 1, itinerary: { itineraryId: templateId, from: "Delhi", to: "Agra", message: "Visit the Taj Mahal." } }, day(2)] });
  assert.deepEqual(savedWithTemplate.errors, {}, "a selected reusable message counts as day itinerary content");
  assert.ok(validateProgram({ ...programInput(), days: [{ ...day(1), itinerary: { itineraryId: "invalid", from: "Delhi", to: "Agra", message: "Visit the Taj Mahal." } }, day(2)] }).errors.days, "saved itinerary references must be valid identifiers");
  assert.ok(validateProgram({ ...programInput(), days: [{ ...day(1), date: "2027-02-30" }, day(2)] }).errors.days, "invalid day dates are rejected");
  const pdfOptions = validateProgram({ ...programInput(), showCompanyHeader: false, showQuotationTable: false, showHotelDetails: false, showPackageTerms: false, watermarkImage: "data:image/png;base64,aGVsbG8=", pdfHeaderImage: "data:image/png;base64,aGVsbG8=", pdfHeaderImageHeightMm: 120, watermarkOpacity: 45 });
  assert.deepEqual(pdfOptions.errors, {});
  assert.equal(pdfOptions.fields.showCompanyHeader, false);
  assert.equal(pdfOptions.fields.showQuotationTable, false);
  assert.equal(pdfOptions.fields.showHotelDetails, false);
  assert.equal(pdfOptions.fields.showPackageTerms, false);
  assert.equal(pdfOptions.fields.pdfHeaderImageWidthMm, undefined);
  assert.equal(pdfOptions.fields.pdfHeaderImageHeightMm, 120);
  for (const patch of [
    { showCompanyHeader: "yes" },
    { showQuotationTable: "yes" },
    { showHotelDetails: "yes" },
    { showPackageTerms: "yes" },
    { watermarkOpacity: 50 },
    { watermarkImage: "https://example.com/image.png" },
    { pdfHeaderImage: "https://example.com/image.png" },
    { pdfHeaderImageHeightMm: 121 },
  ]) assert.ok(Object.keys(validateProgram({ ...programInput(), ...patch }).errors).length, JSON.stringify(patch));
  for (const patch of [
    { duration: { days: 0, nights: 1 } },
    { duration: { days: 1, nights: 2 } },
    { startDate: "2027-02-30" },
    { travellers: 0 },
    { days: [{ ...day(2) }, { ...day(2) }] },
    { quotations: [{ persons: 4, costPerPerson: "1.001", transportation: "Bus" }] },
  ]) assert.ok(Object.keys(validateProgram({ ...programInput(), status: "saved", ...patch }).errors).length, JSON.stringify(patch));
  assert.deepEqual(validateProgram({ ...programInput(), quotations: [{ persons: 4, costPerPerson: "", transportation: "" }] }).errors, {}, "incomplete quotation rows can remain in drafts");
  assert.ok(validateProgram({ ...programInput(), status: "saved", days: [day(1)] }).errors.days, "saved itineraries require an entry for every selected day");
  const longText = "A complete day plan includes local guide support, destination transfers, timed visits and practical guest assistance. ".repeat(26);
  const manyDays = Array.from({ length: 12 }, (_, index) => ({ ...day(index + 1), destination: "वाराणसी", activities: longText, notes: longText }));
  const watermarkImage = await sharp({ create: { width: 24, height: 24, channels: 4, background: { r: 32, g: 96, b: 72, alpha: 0.6 } } }).png({ palette: true, quality: 80, effort: 8 }).toBuffer();
  const pdf = await tourProgramPdf({ ...valid.fields, days: manyDays, duration: { days: 12, nights: 11 }, programId: "TI-2027-00001", company: { name: "Eternal India", address: "New Delhi", phone: "+91 9000000000", website: "www.eternal-india.com" }, showCompanyHeader: false, watermarkImage, pdfHeaderImage: watermarkImage, pdfHeaderImageHeightMm: 40, watermarkOpacity: 25 });
  const pdfText = pdf.toString("latin1");
  assert.match(pdfText, /^%PDF-/);
  const contentStreams = [...pdfText.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].flatMap((match) => {
    try { return [inflateSync(Buffer.from(match[1], "latin1")).toString("latin1")]; }
    catch (error) { if (error.code === "Z_DATA_ERROR") return []; throw error; }
  });
  assert.ok(contentStreams.some((content) => /0 0 595\.28 113\.385\d+ re/.test(content)), "an unbranded PDF starts its edge-to-edge header image at the top of A4");
  const brandedPdf = await tourProgramPdf({ ...valid.fields, showCompanyHeader: true, pdfHeaderImage: watermarkImage, pdfHeaderImageHeightMm: 40 });
  const brandedStreams = [...brandedPdf.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].flatMap((match) => {
    try { return [inflateSync(Buffer.from(match[1], "latin1")).toString("latin1")]; }
    catch (error) { if (error.code === "Z_DATA_ERROR") return []; throw error; }
  });
  assert.ok(brandedStreams.some((content) => /0 82 595\.28 113\.385\d+ re/.test(content)), "the branded PDF retains space for its company header");
  assert.ok((pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length >= 2, "long day-by-day itineraries split across pages");
  const optionalSections = { sections: [{ title: "Optional package terms", items: [{ html: "An optional saved package term." }] }] };
  const withoutOptional = await tourProgramPdf({ ...valid.fields, showQuotationTable: false, showHotelDetails: false, showPackageTerms: false, packageTerms: optionalSections });
  const withQuotation = await tourProgramPdf({ ...valid.fields, showQuotationTable: true, showHotelDetails: false, showPackageTerms: false, packageTerms: optionalSections });
  const withHotel = await tourProgramPdf({ ...valid.fields, showQuotationTable: false, showHotelDetails: true, showPackageTerms: false, packageTerms: optionalSections });
  const withTerms = await tourProgramPdf({ ...valid.fields, showQuotationTable: false, showHotelDetails: false, showPackageTerms: true, packageTerms: optionalSections });
  assert.ok(withQuotation.length > withoutOptional.length, "enabling quotations adds their table to the PDF");
  assert.ok(withHotel.length > withoutOptional.length, "enabling accommodation adds hotel details to the PDF");
  assert.ok(withTerms.length > withoutOptional.length, "enabling package terms adds the terms section to the PDF");
});

test("tour programs use isolated storage, existing panel auth, staff grants, history and saved-data PDFs", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16), config = { ...readConfig(), databaseName: `eternal_india_test_${suffix}`, adminEmail: `program-owner-${suffix}@example.com`, technicalEmail: `program-tech-owner-${suffix}@example.com`, adminPassword: "ProgramIntegration9!", dataControl: { ...readConfig().dataControl, backupStorage: "mongodb" } };
  const { client, db } = await connectDatabase(config);
  const owner = await ensureAdmin(db, config), technicalViewer = await ensureAdmin(db, { ...config, adminEmail: `program-tech-viewer-${suffix}@example.com` });
  const technicalEditor = await ensureAdmin(db, { ...config, adminEmail: `program-editor-${suffix}@example.com` });
  await db.collection("admins").updateOne({ _id: technicalViewer._id }, { $set: { roles: ["technical"], technicalPermissions: ["dashboard"] } });
  await db.collection("admins").updateOne({ _id: technicalEditor._id }, { $set: { roles: ["technical"], technicalPermissions: ["dashboard", "settings"] } });
  const employeeId = `EI-${suffix.slice(0, 12).toUpperCase()}`;
  const employee = { _id: new ObjectId(), employeeId, name: "Program QA Staff", email: `program-staff-${suffix}@example.com`, phone: "+919000000001", department: "Operations", designation: "Tour coordinator", status: "active", photo: Buffer.from("qa"), photoMime: "image/png", version: 1, createdAt: new Date(), updatedAt: new Date(), deletedAt: null };
  const account = { _id: new ObjectId(), staffId: employee._id, employeeId, username: `program.qa.${suffix.slice(0, 8)}`, usernameKey: `program.qa.${suffix.slice(0, 8)}`, passwordHash: await hashPassword("ProgramStaff9!Secure"), status: "active", canViewActivity: false, programPermissions: [], authVersion: 1, version: 1, createdAt: new Date(), updatedAt: new Date() };
  await db.collection("staff").insertOne(employee); await db.collection("staff_accounts").insertOne(account);
  const backend = createApp({ client, db, config, schedulerOptions: { intervalMs: 0 } }); await backend.decorationsReady;
  const server = backend.app.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api`, request = requestFor(base);
  let ownerCookie, viewerCookie, editorCookie, staffCookie, program;
  const login = async (email, panel = "admin") => {
    const response = await request(`/${panel}/login`, { method: "POST", body: { email, password: config.adminPassword }, sessionCookie: "" });
    assert.equal(response.status, 200, await response.clone().text()); return cookieHeader(response);
  };
  try {
    assert.equal((await request("/admin/programs")).status, 401);
    assert.equal((await request("/staff/programs")).status, 401);
    ownerCookie = await login(config.adminEmail);
    viewerCookie = await login(technicalViewer.email, "technical");
    editorCookie = await login(technicalEditor.email, "technical");
    const staffLogin = await request("/staff/login", { method: "POST", body: { username: account.username, password: "ProgramStaff9!Secure" }, sessionCookie: "" });
    assert.equal(staffLogin.status, 200); staffCookie = cookieHeader(staffLogin);
    assert.equal((await request("/staff/programs", { sessionCookie: staffCookie })).status, 403, "existing staff accounts have no program access by default");

    const companyResponse = await request("/admin/programs", { sessionCookie: ownerCookie });
    assert.equal(companyResponse.status, 200);
    const companyData = await companyResponse.json();
    assert.ok(companyData.company.name); assert.equal(companyData.company.logoBytes, undefined);
    assert.deepEqual(companyData.packageTerms.sections.map((section) => section.items.length), [10, 7, 6], "the default inclusion, exclusion and cancellation points load automatically");
    assert.deepEqual(companyData.permissions, ["view", "create", "edit", "delete", "export", "manageTerms"]);
    assert.equal((await request("/admin/itineraries", { sessionCookie: ownerCookie })).status, 200);
    assert.equal((await request("/technical/itineraries", { sessionCookie: viewerCookie })).status, 200, "Technical dashboard access can use saved itineraries");
    assert.equal((await request("/technical/itineraries", { method: "POST", body: { from: "Delhi", to: "Agra", message: "Visit the Taj Mahal." }, sessionCookie: viewerCookie })).status, 403, "Technical dashboard access cannot change saved itineraries");
    assert.equal((await request("/technical/programs", { sessionCookie: viewerCookie })).status, 200);
    assert.equal((await request("/technical/programs", { method: "POST", body: programInput(), sessionCookie: viewerCookie })).status, 403);
    assert.equal((await request("/admin/programs", { sessionCookie: viewerCookie })).status, 403, "Technical accounts do not gain Admin Panel access");

    const changedTerms = structuredClone(companyData.packageTerms.sections);
    changedTerms[0].title = "WHAT IS INCLUDED";
    changedTerms[0].items[0].html = "<script>alert(1)</script><strong>Premium boutique accommodation</strong><img src=x onerror=alert(2)>";
    assert.equal((await request("/technical/program-settings/package-terms", { method: "PUT", body: { version: 1, sections: changedTerms }, sessionCookie: viewerCookie })).status, 403, "Technical dashboard access cannot edit global package terms");
    const changedSettings = await request("/admin/program-settings/package-terms", { method: "PUT", body: { version: 1, sections: changedTerms }, sessionCookie: ownerCookie });
    assert.equal(changedSettings.status, 200, await changedSettings.clone().text());
    const savedTerms = (await changedSettings.json()).packageTerms;
    assert.equal(savedTerms.version, 2); assert.equal(savedTerms.sections[0].title, "WHAT IS INCLUDED");
    assert.equal(savedTerms.sections[0].items[0].html, "<strong>Premium boutique accommodation</strong>", "editable formatting is retained while unsafe HTML is removed");

    const incompleteItinerary = await request("/admin/itineraries", { method: "POST", body: { from: "Delhi", to: "Agra", message: " " }, sessionCookie: ownerCookie });
    assert.equal(incompleteItinerary.status, 400, "incomplete reusable itinerary records are rejected");
    const itineraryResponse = await request("/admin/itineraries", { method: "POST", body: { from: "Delhi", to: "Agra", message: "After breakfast, visit the Taj Mahal and Agra Fort." }, sessionCookie: ownerCookie });
    assert.equal(itineraryResponse.status, 201, await itineraryResponse.clone().text());
    let itinerary = (await itineraryResponse.json()).itinerary;
    assert.equal(itinerary.version, 1);
    const filteredItineraries = await request("/admin/itineraries?from=delhi&to=AGRA", { sessionCookie: ownerCookie });
    assert.equal((await filteredItineraries.json()).total, 1, "route filtering ignores location letter case");
    const duplicateItinerary = await request("/admin/itineraries", { method: "POST", body: { from: " Delhi ", to: "Agra", message: "A different message for the same route." }, sessionCookie: ownerCookie });
    assert.equal(duplicateItinerary.status, 409, "duplicate route messages are rejected");
    const itineraryUpdate = await request(`/admin/itineraries/${itinerary._id}`, { method: "PATCH", body: { version: 1, from: "Delhi", to: "Agra", message: "After breakfast, visit the Taj Mahal and Agra Fort. Overnight stay in Agra." }, sessionCookie: ownerCookie });
    assert.equal(itineraryUpdate.status, 200); itinerary = (await itineraryUpdate.json()).itinerary;
    assert.equal(itinerary.version, 2);

    const watermark = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 36, g: 96, b: 72, alpha: 0.6 } } }).png().toBuffer();
    const payload = { ...programInput(), days: [
      { ...day(1), date: "2027-02-15", itineraryFrom: "Delhi", itineraryTo: "Agra", itinerary: { itineraryId: itinerary._id, from: itinerary.from, to: itinerary.to, message: itinerary.message, additionalDetails: "Overnight stay in Agra." } },
      { ...day(2), date: "2027-02-16" },
    ], showCompanyHeader: false, showQuotationTable: false, showHotelDetails: false, showPackageTerms: false, pdfHeaderImage: `data:image/png;base64,${watermark.toString("base64")}`, pdfHeaderImageHeightMm: 36, watermarkImage: `data:image/png;base64,${watermark.toString("base64")}`, watermarkOpacity: 35 };
    const created = await request("/admin/programs", { method: "POST", body: payload, sessionCookie: ownerCookie });
    assert.equal(created.status, 201, await created.clone().text());
    program = (await created.json()).program;
    assert.match(program.programId, /^TI-\d{4}-\d{5}$/);
    assert.equal(program.company.logoBytes, undefined); assert.equal(program.quotations[0].costPerPersonPaise, 1_250_050);
    assert.equal(program.showCompanyHeader, false); assert.equal(program.showQuotationTable, false); assert.equal(program.showHotelDetails, false); assert.equal(program.showPackageTerms, false);
    assert.equal(program.pdfHeaderImageWidthMm, undefined); assert.equal(program.pdfHeaderImageHeightMm, 36);
    assert.match(program.pdfHeaderImage, /^data:image\/png;base64,/); assert.equal(program.watermarkOpacity, 35); assert.match(program.watermarkImage, /^data:image\/png;base64,/);
    assert.equal(program.days[0].date, "2027-02-15"); assert.equal(program.days[0].itinerary.message, itinerary.message);
    assert.equal(program.packageTerms.version, 2); assert.equal(program.packageTerms.sections[0].title, "WHAT IS INCLUDED", "new programs snapshot the currently saved package terms");
    assert.equal(program.createdBy.type, "admin"); assert.equal(program.history.length, 1);
    const stored = await db.collection("tour_programs").findOne({ _id: new ObjectId(program._id) });
    assert.ok(stored.company.logoBytes, "the company logo is captured with the itinerary for consistent PDFs");
    assert.ok(stored.watermarkImage, "the normalized watermark image is stored with the program");
    assert.ok(stored.pdfHeaderImage, "the normalized PDF header image is stored with the program");
    const programList = await request("/admin/programs", { sessionCookie: ownerCookie });
    const listedProgram = (await programList.json()).programs[0];
    assert.equal(listedProgram.days, undefined, "program lists return compact summaries instead of full itinerary text");
    assert.equal(listedProgram.watermarkImage, undefined, "large watermark data is omitted from list responses");
    assert.equal(listedProgram.pdfHeaderImage, undefined, "large header image data is omitted from list responses");
    assert.equal((await request("/technical/programs", { sessionCookie: viewerCookie })).status, 200);
    const programDetail = await request(`/technical/programs/${program._id}`, { sessionCookie: viewerCookie });
    assert.equal(programDetail.status, 200);
    const detailRecord = (await programDetail.json()).program;
    assert.match(detailRecord.watermarkImage, /^data:image\/png;base64,/, "editing receives the saved watermark image");
    assert.match(detailRecord.pdfHeaderImage, /^data:image\/png;base64,/, "editing receives the saved PDF header image");

    const retry = await request("/admin/programs", { method: "POST", body: payload, sessionCookie: ownerCookie });
    assert.equal(retry.status, 200); assert.equal((await retry.json()).program._id, program._id);
    assert.equal((await request("/admin/programs", { method: "POST", body: { ...payload, tourName: "Different payload" }, sessionCookie: ownerCookie })).status, 409);

    const savedWatermarkImage = program.watermarkImage, savedHeaderImage = program.pdfHeaderImage;
    const updatePayload = { ...payload, watermarkImage: savedWatermarkImage, pdfHeaderImage: savedHeaderImage, days: [{ ...payload.days[0], itinerary: { ...payload.days[0].itinerary, message: "Customized copy for the Jaipur group." } }, payload.days[1]], requestKey: program.requestKey, version: program.version, status: "saved", additionalNotes: "Revised details." };
    const updated = await request(`/admin/programs/${program._id}`, { method: "PATCH", body: updatePayload, sessionCookie: ownerCookie });
    assert.equal(updated.status, 200, await updated.clone().text()); program = (await updated.json()).program;
    assert.equal(program.version, 2); assert.equal(program.status, "saved"); assert.equal(program.history.length, 2);
    assert.equal(program.watermarkImage, savedWatermarkImage); assert.equal(program.pdfHeaderImage, savedHeaderImage, "editing returns the already-normalized images for quick subsequent saves");
    assert.equal(program.days[0].itinerary.message, "Customized copy for the Jaipur group.");
    assert.equal((await db.collection("tour_itineraries").findOne({ _id: new ObjectId(itinerary._id) })).message, itinerary.message, "program-day edits do not change the reusable itinerary template");
    assert.equal((await request(`/admin/programs/${program._id}`, { method: "PATCH", body: updatePayload, sessionCookie: ownerCookie })).status, 409);
    assert.equal((await request(`/technical/programs/${program._id}`, { method: "PATCH", body: { ...updatePayload, version: 2 }, sessionCookie: viewerCookie })).status, 403);
    const pdf = await request(`/admin/programs/${program._id}/pdf?download=true`, { sessionCookie: ownerCookie });
    assert.equal(pdf.status, 200);
    const pdfBytes = Buffer.from(await pdf.arrayBuffer()), pdfText = pdfBytes.toString("latin1");
    assert.match(pdfText, /^%PDF-/); assert.ok((pdfText.match(/\/Type \/Page\b/g) || []).length >= 1, "the saved program with optional sections disabled still generates an A4 PDF");
    const word = await request(`/admin/programs/${program._id}/word`, { sessionCookie: ownerCookie });
    assert.equal(word.status, 200);
    assert.match(word.headers.get("content-type"), /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
    assert.match(word.headers.get("content-disposition"), /^attachment;.*\.docx"$/);
    const wordBytes = Buffer.from(await word.arrayBuffer()), wordPackage = wordBytes.toString("latin1");
    assert.equal(wordBytes.subarray(0, 2).toString(), "PK", "the Word export is an OOXML package");
    assert.match(wordPackage, /word\/document\.xml/);
    assert.ok((wordPackage.match(/word\/media\/image\d+\.png/g) || []).length >= 1, "the Word document embeds the program page as an image");
    const deletedItinerary = await request(`/admin/itineraries/${itinerary._id}`, { method: "DELETE", body: { version: itinerary.version }, sessionCookie: ownerCookie });
    assert.equal(deletedItinerary.status, 204);
    assert.equal((await db.collection("tour_programs").findOne({ _id: new ObjectId(program._id) })).days[0].itinerary.message, "Customized copy for the Jaipur group.", "removing a reusable template keeps saved program-day copies intact");

    const reset = await request("/technical/program-settings/package-terms", { method: "PUT", body: { version: savedTerms.version, reset: true }, sessionCookie: editorCookie });
    assert.equal(reset.status, 200, await reset.clone().text());
    const resetTerms = (await reset.json()).packageTerms;
    assert.equal(resetTerms.version, 3); assert.equal(resetTerms.sections[0].title, "PACKAGE INCLUSIONS", "Reset to Default restores the initial wording");
    assert.equal((await db.collection("tour_programs").findOne({ _id: new ObjectId(program._id) })).packageTerms.sections[0].title, "WHAT IS INCLUDED", "saved programs retain their original terms snapshot after global settings change");

    const technicalCreate = await request("/technical/programs", { method: "POST", body: programInput(), sessionCookie: editorCookie });
    assert.equal(technicalCreate.status, 201, "technical settings permission can create a program");
    assert.equal((await technicalCreate.json()).program.packageTerms.version, 3, "new programs use the latest reset settings");
    const granted = await request(`/technical/staff-accounts/${account._id}`, { method: "PATCH", body: { version: 1, programPermissions: ["view", "create", "edit", "delete", "export"] }, sessionCookie: editorCookie });
    assert.equal(granted.status, 200, await granted.clone().text());
    let staffVersion = (await granted.json()).account.version;
    const staffList = await request("/staff/programs", { sessionCookie: staffCookie });
    assert.equal(staffList.status, 200); assert.equal((await staffList.json()).programs.length, 2);
    const staffProgram = await request("/staff/programs", { method: "POST", body: programInput(), sessionCookie: staffCookie });
    assert.equal(staffProgram.status, 201, await staffProgram.clone().text());
    const createdByStaff = (await staffProgram.json()).program;
    assert.equal(createdByStaff.createdBy.type, "staff");
    assert.equal((await request(`/staff/programs/${createdByStaff._id}/pdf`, { sessionCookie: staffCookie })).status, 200);
    assert.equal((await request(`/staff/programs/${createdByStaff._id}`, { method: "DELETE", body: { version: 1 }, sessionCookie: staffCookie })).status, 204);
    assert.equal(await db.collection("tour_programs").countDocuments(), 2, "the staff deletion removed only the explicitly selected program");
    const revoked = await request(`/technical/staff-accounts/${account._id}`, { method: "PATCH", body: { version: staffVersion, programPermissions: [] }, sessionCookie: editorCookie });
    assert.equal(revoked.status, 200);
    assert.equal((await request("/staff/programs", { sessionCookie: staffCookie })).status, 403, "revoked itinerary permission applies to existing staff sessions");
    assert.equal(await db.collection("data_control_backups").countDocuments({ reason: "before-manual-delete", status: "verified" }), 1, "staff program deletes are protected by a verified backup");
    const adminDelete = await request(`/admin/programs/${program._id}`, { method: "DELETE", body: { version: program.version }, sessionCookie: ownerCookie });
    assert.equal(adminDelete.status, 204); assert.equal(await db.collection("tour_programs").countDocuments(), 1);
    assert.equal(await db.collection("data_control_backups").countDocuments({ reason: "before-manual-delete", status: "verified" }), 2, "administrator program deletes are protected by a verified backup");
  } finally {
    await backend.enquirySystem.stop(); await backend.decorationScheduler.stop(); await backend.drainSessions(); await backend.drainActivity();
    await new Promise((done) => server.close(done)); await db.dropDatabase(); await client.close();
  }
});
