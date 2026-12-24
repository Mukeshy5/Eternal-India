import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { paymentError } from "./validation.js";

function vault(secret) {
  const key = createHash("sha256").update(`eternal-india:razorpay-settings:${secret}`).digest();
  return {
    encrypt(value) {
      const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
      return { iv: iv.toString("base64"), data: Buffer.concat([cipher.update(value, "utf8"), cipher.final()]).toString("base64"), tag: cipher.getAuthTag().toString("base64") };
    },
    decrypt(value) {
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.iv, "base64"));
      decipher.setAuthTag(Buffer.from(value.tag, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]).toString("utf8");
    },
  };
}

export function createPaymentSettingsStore({ db, config }) {
  const collection = db.collection("integration_credentials");
  const encryption = vault(config.enquiries?.tokenSecret || config.sessionSecret);
  const environment = config.payments || { keyId: "", keySecret: "", webhookSecret: "", mode: "test", minAmount: 100, maxAmount: 50000000 };

  async function read() {
    const stored = await collection.findOne({ _id: "razorpay" });
    if (!stored) return { ...environment };
    try {
      return { ...environment, ...JSON.parse(encryption.decrypt(stored.value)) };
    } catch {
      throw paymentError(503, "Saved Razorpay settings could not be opened. Check the backend integration encryption secret.");
    }
  }

  async function save(settings, actorId) {
    const now = new Date();
    await collection.updateOne({ _id: "razorpay" }, {
      $set: { value: encryption.encrypt(JSON.stringify(settings)), updatedAt: now, updatedBy: actorId },
      $setOnInsert: { createdAt: now },
    }, { upsert: true });
  }

  return { read, save };
}
