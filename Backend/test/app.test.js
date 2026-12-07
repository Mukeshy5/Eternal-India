import { ObjectId } from "mongodb";
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID, scrypt as scryptCallback } from "node:crypto";
import { once } from "node:events";
import { promisify } from "node:util";
import { readConfig } from "../config/env.js";
import { connectDatabase } from "../config/database.js";
import { ensureAdmin, hashPassword, verifyPassword } from "../lib/passwords.js";
import { createApp } from "../app.js";
import { cookieHeader } from "../lib/cookies.js";
import { promotionTargets } from "../../shared/travelCatalog.js";

const scrypt = promisify(scryptCallback);

test("MongoDB enquiry and administrator workflow", async (t) => {
  assert.throws(() => readConfig({ ...process.env, MONGO_URI: "not-a-mongo-uri" }), /valid mongodb/);
  assert.equal(readConfig({ ...process.env, SMTP_FROM: "Eternal India <sender@gmail.com>" }).smtp.from, "sender@gmail.com");
  assert.throws(() => readConfig({ ...process.env, SMTP_HOST: "smtp.gmail.com", SMTP_USER: "mailto:sender@gmail.com" }), /SMTP_USER must be a Gmail address/);
  const config = { ...readConfig(), databaseName: `eternal_india_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`, adminEmail: "test-admin@example.com", adminPassword: randomBytes(24).toString("hex") };
  const { client, db } = await connectDatabase(config);
  const admin = await ensureAdmin(db, config);
  const configuredAdmin = await ensureAdmin(db, { ...config, adminEmail: "configured-admin@example.com", adminPassword: "LocalPass9" });
  assert.ok(await verifyPassword("LocalPass9", configuredAdmin.passwordHash), "a configured nine-character password can create the local admin account");
  assert.match(configuredAdmin.passwordHash, /^bcrypt-sha256\$\$2[aby]\$12\$/, "new passwords use bcrypt with a work factor of 12");
  const longPasswordHash = await hashPassword("x".repeat(100));
  assert.ok(await verifyPassword("x".repeat(100), longPasswordHash), "bcrypt pre-hashing preserves passwords longer than bcrypt's input limit");
  assert.equal(await verifyPassword("x".repeat(72) + "y".repeat(28), longPasswordHash), false);
  await assert.rejects(ensureAdmin(db, { ...config, adminEmail: "invalid-admin@example.com", adminPassword: "short" }), /at least 8 characters/);
  const { app, decorationScheduler, drainActivity } = createApp({ client, db, config });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie;
  let reference;
  let id;
  const enquiry = { submissionId: randomUUID(), name: "Integration Test Guest", email: "guest@example.com", phone: "+91 9000000000", travellers: "3", destination: "Rajasthan", date: "", message: "A quiet family trip.\nCulture & nature.", voiceLanguage: "hi" };
  const request = (path, { method = "GET", body, sessionCookie = cookie, origin = "http://localhost:5173" } = {}) => fetch(`${base}/api${path}`, { method, headers: { "Content-Type": "application/json", Origin: origin, ...(sessionCookie ? { Cookie: sessionCookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    await t.test("rejects unauthenticated access and unsafe requests", async () => {
      assert.equal((await (await request("/health")).json()).service, "eternal-india-api");
      assert.equal((await request("/admin/enquiries")).status, 401);
      assert.equal((await request("/admin/me")).status, 401);
      assert.equal((await request("/admin/activity", { method: "DELETE", sessionCookie: "" })).status, 401);
      assert.equal((await request(`/admin/activity/${new ObjectId()}`, { method: "DELETE", sessionCookie: "" })).status, 401);
      assert.equal((await request("/enquiries", { method: "POST", body: enquiry, origin: "https://untrusted.example" })).status, 403);
      assert.equal((await request("/enquiries", { method: "POST", body: {}, origin: "http://127.0.0.1:5173" })).status, 400, "the development loopback alias reaches form validation");
      assert.equal((await request("/enquiries", { method: "POST", body: {}, origin: "http://localhost:5174" })).status, 400, "a different local development port reaches form validation");
      assert.equal((await fetch(`${base}/api/enquiries`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "name=Guest" })).status, 415);
      assert.equal((await request("/enquiries", { method: "POST", body: { ...enquiry, name: { $ne: null }, email: "invalid", travellers: 101, voiceLanguage: "fr" } })).status, 400);
      assert.equal(await db.collection("enquiries").countDocuments(), 0);
    });
    await t.test("saves an enquiry once and returns a public reference", async () => {
      const replies = await Promise.all([request("/enquiries", { method: "POST", body: enquiry }), request("/enquiries", { method: "POST", body: enquiry })]);
      assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 201]);
      const [first, retry] = await Promise.all(replies.map((reply) => reply.json()));
      reference = first.reference;
      assert.match(reference, /^EI-[A-F0-9]{12}$/);
      assert.equal(retry.reference, reference);
      assert.equal(first.email, undefined, "public response does not expose guest details");
      assert.equal(await db.collection("enquiries").countDocuments(), 1);
      assert.equal((await request("/enquiries", { method: "POST", body: { ...enquiry, destination: "Kerala" } })).status, 409, "same id cannot overwrite a saved enquiry");
      assert.equal((await request("/enquiries")).status, 404, "public clients cannot list enquiries");
    });
    await t.test("authenticates with a hashed password, MongoDB JWT and HttpOnly cookies", async () => {
      assert.notEqual(admin.passwordHash, config.adminPassword);
      assert.ok(await verifyPassword(config.adminPassword, admin.passwordHash));
      assert.equal((await request("/admin/login", { method: "POST", body: { email: config.adminEmail, password: "incorrect" } })).status, 401);
      const login = await request("/admin/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword } });
      assert.equal(login.status, 200);
      const headers = login.headers.getSetCookie();
      assert.equal(headers.length, 2, "login issues a Mongo session cookie and a JWT cookie");
      assert.ok(headers.every((header) => /HttpOnly/i.test(header) && /SameSite=Strict/i.test(header)));
      cookie = cookieHeader(login);
      assert.equal(await db.collection("admin_tokens").countDocuments({ adminId: admin._id }), 1);
      const sessionOnly = cookie.split("; ").find((value) => value.startsWith("eternal_india.sid="));
      const tampered = cookie.replace(/eternal_india\.auth=([^;]+)/, "eternal_india.auth=invalid");
      assert.equal((await request("/admin/me", { sessionCookie: sessionOnly })).status, 401, "a Mongo session alone cannot authenticate protected routes");
      assert.equal((await request("/admin/me", { sessionCookie: tampered })).status, 401, "invalid JWTs cannot authenticate protected routes");
      assert.equal((await login.json()).admin.email, config.adminEmail);
      assert.equal((await request("/admin/me")).status, 200);
      assert.equal((await request("/admin/history")).status, 200);
    });
    await t.test("manages number-only GST registrations from the administrator panel", async () => {
      assert.equal((await request("/admin/gst", { sessionCookie: "" })).status, 401);
      assert.equal((await request("/admin/gst")).status, 200);
      const invalid = [
        { name: "", rate: 5 },
        { name: "GST", rate: -1 },
        { name: "GST", rate: 100.01 },
        { name: "GST", rate: 5.555 },
        { name: "GST", rate: true },
      ];
      for (const body of invalid) assert.equal((await request("/admin/gst", { method: "POST", body })).status, 400, JSON.stringify(body));
      const createdReply = await request("/admin/gst", { method: "POST", body: { gstNumber: "07ABCDE1234F1Z5" } });
      assert.equal(createdReply.status, 201);
      const { gstRate } = await createdReply.json();
      assert.equal(gstRate.gstNumber, "07ABCDE1234F1Z5");
      assert.equal(gstRate.rate, undefined); assert.equal(gstRate.name, undefined);
      assert.equal((await request(`/admin/gst/${gstRate._id}`, { method: "PATCH", body: { gstNumber: "29ABCDE1234F1Z5", version: gstRate.version } })).status, 200);
      assert.equal((await (await request("/admin/gst")).json()).gstRates[0].gstNumber, "29ABCDE1234F1Z5");
      assert.equal((await request("/admin/gst/not-an-object-id", { method: "DELETE" })).status, 400);
      assert.equal((await request(`/admin/gst/${gstRate._id}`, { method: "DELETE", body: { version: 2 } })).status, 204);
      assert.equal((await request(`/admin/gst/${gstRate._id}`, { method: "DELETE" })).status, 404);
      assert.deepEqual((await (await request("/admin/gst")).json()).gstRates, []);
    });
    await t.test("upgrades legacy scrypt hashes to bcrypt after successful login", async () => {
      const email = "legacy-password@example.com", password = "LegacyPassword9", salt = randomBytes(16).toString("hex");
      const key = await scrypt(password, salt, 64);
      const legacy = `scrypt$${salt}$${key.toString("hex")}`;
      const inserted = await db.collection("admins").insertOne({ email, passwordHash: legacy, createdAt: new Date() });
      const login = await request("/admin/login", { method: "POST", body: { email, password } });
      assert.equal(login.status, 200);
      cookie = cookieHeader(login);
      const upgraded = await db.collection("admins").findOne({ _id: inserted.insertedId });
      assert.match(upgraded.passwordHash, /^bcrypt-sha256\$\$2[aby]\$12\$/);
      assert.ok(await verifyPassword(password, upgraded.passwordHash));
    });
    await t.test("shows saved details, supports search and status updates", async () => {
      const list = await (await request("/admin/enquiries")).json();
      assert.equal(list.total, 1);
      assert.equal(list.stats.new, 1);
      const saved = list.enquiries[0];
      id = saved._id;
      assert.equal(saved.reference, reference);
      assert.equal(saved.voiceLanguage, "hi");
      assert.equal(saved.message, enquiry.message);
      assert.equal(saved.submissionId, undefined);
      assert.equal(saved.submissionHash, undefined);
      assert.equal((await (await request("/admin/enquiries?search=rajasthan")).json()).total, 1);
      assert.equal((await (await request("/admin/enquiries?search=Rajasthan.*")).json()).total, 0, "search treats regex characters as plain text");
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "PATCH", body: { status: "contacted" }, sessionCookie: "" })).status, 401);
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "PATCH", body: { status: "invalid" } })).status, 400);
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "PATCH", body: { status: "contacted" } })).status, 200);
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "PATCH", body: { status: "confirmed" } })).status, 200);
      const filtered = await (await request("/admin/enquiries?status=new")).json();
      assert.equal(filtered.total, 0);
      assert.equal(filtered.stats.confirmed, 1);
      assert.equal((await db.collection("enquiries").findOne({ reference })).status, "RESOLVED");
      assert.ok((await (await request("/admin/history")).json()).history.some((item) => item.status === "RESOLVED"));
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "PATCH", body: { status: "pending" } })).status, 200);
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "PATCH", body: { status: "cancelled" } })).status, 200);
      assert.equal((await request(`/admin/enquiries/${id}`, { method: "DELETE" })).status, 204);
      assert.ok((await db.collection("enquiries").findOne({ reference })).archivedAt);
      assert.equal((await (await request("/admin/enquiries")).json()).total, 0);
      assert.ok(await db.collection("enquiry_history").countDocuments({ enquiryId: new ObjectId(saved._id) }) > 0);
      assert.equal((await (await request("/admin/history")).json()).history.some((item) => item.reference === reference), true);
    });
    await t.test("technical panel shares all authenticated administrator tools", async () => {
      assert.equal((await request("/technical/enquiries", { sessionCookie: "" })).status, 401);
      const login = await request("/technical/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword } });
      assert.equal(login.status, 200);
      cookie = cookieHeader(login);
      for (const path of ["me", "enquiries", "history", "activity", "hotels", "vouchers", "gst"]) assert.equal((await request(`/technical/${path}`)).status, 200, `technical ${path} is available`);
      const technicalGst = await request("/technical/gst", { method: "POST", body: { gstNumber: "07ABCDE1234F1Z5" } });
      assert.equal(technicalGst.status, 201);
      const { gstRate: technicalGstRate } = await technicalGst.json();
      assert.equal((await request(`/technical/gst/${technicalGstRate._id}`, { method: "PATCH", body: { gstNumber: "29ABCDE1234F1Z5", version: technicalGstRate.version } })).status, 200);
      assert.equal((await request(`/technical/gst/${technicalGstRate._id}`, { method: "DELETE", body: { version: 2 } })).status, 204);
      const hotelData = { name: "Technical Stay", address: "5 Garden Lane, Agra", phone: " +91 98765 43210 ", starRating: "3-Star (Mid-Scale / First Class)", amount: 3000, gst: 12 };
      assert.equal((await request("/technical/hotels", { method: "POST", body: { ...hotelData, phone: "" } })).status, 400);
      const hotelReply = await request("/technical/hotels", { method: "POST", body: hotelData });
      assert.equal(hotelReply.status, 201);
      const { hotel } = await hotelReply.json();
      assert.equal(hotel.phone, "+91 98765 43210");
      assert.equal(hotel.amount, undefined);
      await db.collection("hotels").updateOne({ _id: new ObjectId(hotel._id) }, { $set: { amount: 3000 } });
      const updateReply = await request(`/technical/hotels/${hotel._id}`, { method: "PATCH", body: { ...hotelData, address: "6 Garden Lane, Agra", phone: "+91 98765 00000", amount: 3500 } });
      assert.equal(updateReply.status, 200);
      const { hotel: updatedHotel } = await updateReply.json();
      assert.equal(updatedHotel.address, "6 Garden Lane, Agra");
      assert.equal(updatedHotel.phone, "+91 98765 00000");
      assert.equal(updatedHotel.amount, undefined);
      assert.equal((await db.collection("hotels").findOne({ _id: new ObjectId(hotel._id) })).amount, undefined);
      assert.equal(updatedHotel.gst, undefined);
      assert.equal((await request(`/technical/hotels/${hotel._id}`, { method: "DELETE" })).status, 204);
    });
    await t.test("permanently deletes filtered and individual activity records for panel administrators", async () => {
      const activities = db.collection("panel_activity_history"), marker = `delete.activity.${randomUUID()}`;
      const entry = (label, resource = "invoices") => ({ actor: { type: "admin", id: admin._id.toString(), name: "Test administrator" }, panel: "admin", action: "updated", resource, label, resourceId: "", createdAt: new Date() });
      const { insertedIds } = await activities.insertMany([
        entry(marker),
        entry(marker, "workspace"),
        entry(marker.replaceAll(".", "X")),
      ]);
      const [filtered, wrongCategory, literalOnly] = Object.values(insertedIds);
      assert.equal((await request("/admin/activity", { method: "DELETE", sessionCookie: "" })).status, 401);
      const adminLogin = await request("/admin/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword } });
      const adminCookie = cookieHeader(adminLogin);
      const filteredReply = await request(`/admin/activity?search=${encodeURIComponent(marker)}&resource=invoices`, { method: "DELETE", sessionCookie: adminCookie });
      assert.equal(filteredReply.status, 200); assert.deepEqual(await filteredReply.json(), { deletedCount: 1 });
      assert.equal(await activities.findOne({ _id: filtered }), null);
      assert.ok(await activities.findOne({ _id: wrongCategory }), "category filter preserves unrelated records");
      assert.ok(await activities.findOne({ _id: literalOnly }), "search treats regex characters literally during deletion");
      assert.equal((await (await request(`/admin/activity?search=${encodeURIComponent(marker)}&resource=invoices`, { sessionCookie: adminCookie })).json()).total, 0, "deleted history stays absent after a fresh API read");
      const technicalLogin = await request("/technical/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword } });
      const technicalCookie = cookieHeader(technicalLogin);
      const individual = await request(`/technical/activity/${wrongCategory}`, { method: "DELETE", sessionCookie: technicalCookie });
      assert.equal(individual.status, 204); assert.equal(await activities.findOne({ _id: wrongCategory }), null);
      assert.equal((await request("/admin/activity/not-an-object-id", { method: "DELETE", sessionCookie: adminCookie })).status, 400);
      await drainActivity();
      const beforeDeleteAll = await activities.countDocuments();
      const deleteAll = await request("/technical/activity", { method: "DELETE", sessionCookie: technicalCookie });
      assert.equal(deleteAll.status, 200); assert.deepEqual(await deleteAll.json(), { deletedCount: beforeDeleteAll });
      assert.equal(await activities.countDocuments(), 0, "Delete All permanently removes every record and does not create a replacement audit row");
      assert.equal((await request("/admin/logout", { method: "POST", sessionCookie: adminCookie })).status, 204);
      assert.equal((await request("/technical/logout", { method: "POST", sessionCookie: technicalCookie })).status, 204);
      assert.equal(await db.collection("admin_tokens").countDocuments({ adminId: admin._id }), 0, "test logins are cleaned up before subsequent session checks");
      const resumedLogin = await request("/technical/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword }, sessionCookie: "" });
      assert.equal(resumedLogin.status, 200); cookie = cookieHeader(resumedLogin);
    });
    await t.test("persists tour prices and offers, validates uploads, and exposes public card data", async () => {
      const path = "/technical/promotions/package:golden-triangle";
      const promotion = { amount: 25000.50, offerAmount: 20000, offerTitle: "Winter special", offerEnabled: true, offerImage: "" };
      assert.equal((await request("/technical/promotions", { sessionCookie: "" })).status, 401);
      assert.equal((await request(path, { method: "PATCH", body: promotion, sessionCookie: "" })).status, 401);
      const catalog = await (await request("/technical/promotions")).json();
      assert.equal(catalog.targets.length, 36);
      assert.deepEqual(catalog.targets, promotionTargets);
      assert.equal((await request("/technical/promotions/package:missing", { method: "PATCH", body: promotion })).status, 404);
      for (const patch of [{ amount: -1 }, { amount: true }, { amount: "25000" }, { amount: 0.001 }, { amount: 100000001 }, { offerAmount: 26000 }, { amount: null }, { offerEnabled: "true" }, { offerTitle: " " }, { offerImage: "javascript:alert(1)" }, { offerImage: "/api/offer-images/000000000000000000000001" }]) {
        assert.equal((await request(path, { method: "PATCH", body: { ...promotion, ...patch } })).status, 400, JSON.stringify(patch));
      }
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4l8AAAAASUVORK5CYII=", "base64");
      const upload = (bytes, type = "image/png", sessionCookie = cookie) => {
        const body = new FormData(); body.append("image", new Blob([bytes], { type }), "offer.png");
        return fetch(`${base}/api/technical/offer-images`, { method: "POST", headers: { Origin: "http://localhost:5173", ...(sessionCookie ? { Cookie: sessionCookie } : {}) }, body });
      };
      assert.equal((await upload(png, "image/png", "")).status, 401);
      assert.equal((await upload(Buffer.from("<svg onload='alert(1)'/>"))).status, 400);
      assert.equal((await upload(Buffer.alloc(2 * 1024 * 1024 + 1))).status, 400);
      const imageReply = await upload(png);
      assert.equal(imageReply.status, 201);
      const { image } = await imageReply.json();
      promotion.offerImage = image;
      const publicImage = await request(image.replace("/api", ""), { sessionCookie: "" });
      assert.equal(publicImage.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), png);
      assert.equal((await request(path, { method: "PATCH", body: promotion })).status, 200);
      assert.equal((await db.collection("tour_promotions").findOne({ _id: "package:golden-triangle" })).amount, 25000.50);
      let publicData = (await (await request("/promotions", { sessionCookie: "" })).json()).promotions[0];
      assert.equal(publicData.offerImage, image);
      assert.equal(publicData.offerTitle, "Winter special");
      assert.equal(publicData.offerAmount, 20000);
      assert.equal(publicData.updatedBy, undefined);
      assert.equal((await request(path, { method: "PATCH", body: { ...promotion, offerEnabled: false } })).status, 200);
      publicData = (await (await request("/promotions", { sessionCookie: "" })).json()).promotions[0];
      assert.equal(publicData.amount, 25000.50);
      assert.equal(publicData.offerImage, "");
      assert.equal(publicData.offerTitle, "");
      assert.equal(publicData.offerAmount, null);
      assert.equal((await (await request("/technical/promotions")).json()).promotions[0].offerImage, image, "disabled offer is retained for editing");
      assert.equal((await request(path, { method: "DELETE", sessionCookie: "" })).status, 401);
      assert.equal((await request(path, { method: "DELETE" })).status, 204);
      assert.equal(await db.collection("offer_images").countDocuments(), 0, "deleting the offer also deletes its unused uploaded image");
      assert.equal(await db.collection("tour_promotions").countDocuments(), 0);
      assert.equal((await (await request("/promotions")).json()).promotions.length, 0);
      assert.equal((await request(path, { method: "PATCH", body: { amount: 0, offerAmount: null, offerEnabled: false, offerTitle: "", offerImage: "" } })).status, 200);
      assert.equal((await request(path, { method: "DELETE" })).status, 204);
    });
    await t.test("shared offer images are retained until the last reference is removed", async () => {
      const body = new FormData(); body.append("image", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4l8AAAAASUVORK5CYII=", "base64")], { type: "image/png" }), "offer.png");
      const image = (await (await fetch(`${base}/api/technical/offer-images`, { method: "POST", headers: { Origin: "http://localhost:5173", Cookie: cookie }, body })).json()).image;
      const promotion = { amount: 100, offerAmount: null, offerTitle: "Test offer", offerEnabled: true, offerImage: image };
      for (const target of ["package:golden-triangle", "package:rajasthan-tour"]) assert.equal((await request(`/admin/promotions/${target}`, { method: "PATCH", body: promotion })).status, 200);
      assert.equal((await request(`/admin/offer-images/${image.split("/").at(-1)}`, { method: "DELETE" })).status, 409, "an attached image cannot be discarded directly");
      assert.equal((await request("/admin/promotions/package:golden-triangle", { method: "PATCH", body: { ...promotion, offerImage: "" } })).status, 200);
      assert.equal(await db.collection("offer_images").countDocuments(), 1, "another saved offer still uses the image");
      await request("/admin/promotions/package:rajasthan-tour", { method: "DELETE" });
      assert.equal(await db.collection("offer_images").countDocuments(), 0);
      await request("/admin/promotions/package:golden-triangle", { method: "DELETE" });
      await request("/admin/promotions/package:golden-triangle", { method: "PATCH", body: { amount: null, offerAmount: null, offerTitle: "", offerEnabled: false, offerImage: "" } });
      assert.equal(await db.collection("tour_promotions").countDocuments(), 0, "empty offer settings do not create unused documents");
    });
    await t.test("rotates login sessions and invalidates them on logout", async () => {
      const oldCookie = cookie;
      const login = await request("/admin/login", { method: "POST", body: { email: config.adminEmail, password: config.adminPassword } });
      cookie = cookieHeader(login);
      assert.notEqual(cookie, oldCookie);
      assert.equal((await request("/admin/me", { sessionCookie: oldCookie })).status, 401);
      assert.equal((await request("/admin/logout", { method: "POST", body: {} })).status, 204);
      assert.equal((await request("/admin/enquiries")).status, 401);
      assert.equal(await db.collection("admin_tokens").countDocuments({ adminId: admin._id }), 0, "logout revokes the active token");
    });
    await t.test("limits repeated failed logins", async () => {
      let last;
      for (let attempt = 0; attempt < 11; attempt += 1) last = await request("/admin/login", { method: "POST", body: { email: config.adminEmail, password: "incorrect" } });
      assert.equal(last.status, 429);
    });
  } finally {
    await decorationScheduler.stop();
    await new Promise((resolve) => server.close(resolve));
    if (!db.databaseName.startsWith("eternal_india_test_")) throw new Error("Refusing to remove a non-test database.");
    await db.dropDatabase();
    await client.close();
  }
});
