import express from "express";
import { rateLimit } from "express-rate-limit";
import { createPaymentService } from "./service.js";
import { paymentController } from "./controller.js";
import { paymentError } from "./validation.js";

const limiter = (message, count) => rateLimit({ windowMs: 15 * 60 * 1000, limit: count, standardHeaders: "draft-8", legacyHeaders: false, message: { message } });

export function registerPaymentRoutes({ app, db, config, requireAdmin, gateway, settingsStore }) {
  const controller = paymentController(createPaymentService({ db, config, gateway, settingsStore }), db);
  app.get("/api/payments/config", limiter("Too many payment requests. Please try again shortly.", 120), controller.configuration);
  app.post("/api/payments/create-order", limiter("Too many payment requests. Please try again shortly.", 30), express.json({ limit: "16kb" }), controller.createOrder);
  app.post("/api/payments/verify", limiter("Too many payment requests. Please try again shortly.", 90), express.json({ limit: "16kb" }), controller.verify);
  app.get(["/api/payments/status", "/api/payments/status/:orderId"], limiter("Too many payment requests. Please try again shortly.", 300), controller.status);
  // Keep the raw-body webhook handler before app-wide express.json().
  app.post("/api/payments/webhook", express.raw({ type: "application/json", limit: "256kb" }), controller.webhook);
  app.get("/api/admin/payments", requireAdmin, controller.list);
  app.get("/api/admin/payments/:id", requireAdmin, controller.detail);
}

export function registerPaymentSettingsRoutes({ management, db, requireAdmin, settingsStore }) {
  const technicalPanelOnly = (req, res, next) => req.originalUrl.startsWith("/api/technical/") ? next() : res.status(403).json({ message: "Razorpay setup is available from the Technical Panel." });
  const publicSettings = async () => {
    const settings = await settingsStore.read();
    const saved = await db.collection("integration_credentials").findOne({ _id: "razorpay" }, { projection: { updatedAt: 1 } });
    return { keyId: settings.keyId || "", mode: settings.mode || "test", minAmount: (settings.minAmount || 100) / 100, maxAmount: (settings.maxAmount || 50000000) / 100, enabled: !!(settings.keyId && settings.keySecret && settings.webhookSecret), keySecretConfigured: !!settings.keySecret, webhookSecretConfigured: !!settings.webhookSecret, source: saved ? "panel" : "environment", updatedAt: saved?.updatedAt || null };
  };

  management.get("/razorpay-settings", requireAdmin, technicalPanelOnly, async (_req, res) => res.json({ settings: await publicSettings() }));
  management.put("/razorpay-settings", requireAdmin, technicalPanelOnly, limiter("Too many Razorpay setup attempts. Please try again shortly.", 5), async (req, res) => {
    const input = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const current = await settingsStore.read();
    const mode = input.mode;
    const keyId = typeof input.keyId === "string" ? input.keyId.trim() : "";
    const keySecret = typeof input.keySecret === "string" && input.keySecret.trim() ? input.keySecret.trim() : current.keySecret || "";
    const webhookSecret = typeof input.webhookSecret === "string" && input.webhookSecret.trim() ? input.webhookSecret.trim() : current.webhookSecret || "";
    const amount = (value, previous, field) => {
      const parsed = value === undefined || value === "" ? previous / 100 : Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isSafeInteger(Math.round(parsed * 100)) || Math.abs(parsed * 100 - Math.round(parsed * 100)) > 0.00001) throw paymentError(400, `Enter a valid ${field} in rupees, with up to two decimals.`);
      return Math.round(parsed * 100);
    };
    if (!["test", "live"].includes(mode)) throw paymentError(400, "Choose Test Mode or Live Mode.");
    if (mode === "live" && input.confirmLive !== true) throw paymentError(400, "Confirm that you have verified the live account before saving Live Mode.");
    if (!keyId.startsWith(`rzp_${mode}_`) || !/^rzp_(?:test|live)_[A-Za-z0-9]+$/.test(keyId)) throw paymentError(400, `Enter a valid Razorpay ${mode === "test" ? "Test" : "Live"} Key ID.`);
    if (keySecret.length < 8 || keySecret.length > 256) throw paymentError(400, "Enter a valid Razorpay Key Secret.");
    if (webhookSecret.length < 8 || webhookSecret.length > 256) throw paymentError(400, "Enter a valid webhook signing secret.");
    const settings = { keyId, keySecret, webhookSecret, mode, minAmount: amount(input.minAmount, current.minAmount || 100, "minimum amount"), maxAmount: amount(input.maxAmount, current.maxAmount || 50000000, "maximum amount") };
    if (settings.minAmount > settings.maxAmount) throw paymentError(400, "Maximum amount must be greater than or equal to the minimum amount.");

    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch("https://api.razorpay.com/v1/orders?count=1", { headers: { Authorization: `Basic ${Buffer.from(`${settings.keyId}:${settings.keySecret}`).toString("base64")}` }, signal: controller.signal });
      if ([401, 403].includes(response.status)) throw paymentError(400, "Razorpay rejected these API keys. Check that the Key ID, Key Secret and mode match.");
      if (!response.ok) throw paymentError(502, "Razorpay could not verify these keys. Check the credentials and try again.");
      await response.body?.cancel();
    } catch (error) {
      if (error.publicMessage) throw error;
      throw paymentError(502, "Could not reach Razorpay to verify the keys. Check the backend connection and try again.");
    } finally { clearTimeout(timeout); }

    await settingsStore.save(settings, req.admin._id.toString());
    res.json({ message: "Razorpay settings verified and saved.", settings: await publicSettings() });
  });
}
