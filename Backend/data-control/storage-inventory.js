import { backupBucketName } from "./backup-store.js";
import { fail } from "./catalog.js";

const gridFsFiles = `${backupBucketName}.files`;
const imageExtensions = new Map([["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/webp", ".webp"], ["image/gif", ".gif"], ["audio/mpeg", ".mp3"], ["audio/wav", ".wav"], ["audio/ogg", ".ogg"], ["audio/mp4", ".m4a"], ["video/mp4", ".mp4"], ["video/webm", ".webm"]]);
const imageExtension = mime => imageExtensions.get(mime) || "";
const databaseSources = {
  offer_images: { label: "Offer images", field: "data", metadata: ["contentType"], name: file => `${file._id}${imageExtension(file.contentType)}` },
  decoration_assets: { label: "Festival media", field: "data", metadata: ["contentType"], name: file => `${file._id}${imageExtension(file.contentType)}` },
  employment_letter_images: { label: "Letter artwork", field: "bytes", name: file => `${file._id}.png` },
  staff: { label: "Staff photos", field: "photo", metadata: ["employeeId", "photoMime"], name: file => `${file.employeeId || file._id}${imageExtension(file.photoMime)}` },
  employment_letters: { label: "Employment letter PDFs", field: "pdf", metadata: ["letterNumber"], name: file => `${String(file.letterNumber || file._id).replaceAll("/", "-")}.pdf` },
  [gridFsFiles]: { label: "MongoDB backups", metadata: ["filename"], name: file => file.filename || `${file._id}.ndjson.gz` },
};
const diskLocations = {
  uploads: { label: "External uploads", location: "Server · Uploads folder" },
  temporary: { label: "Temporary files", location: "Server · Temporary folder" },
  backups: { label: "Local backups", location: "Server · Backups folder" },
  "backup-cache": { label: "Backup cache", location: "Server · Backup cache folder" },
};
const pageSize = 25;

export function storageInventoryQuery({ location, page = "1" }) {
  const validLocation = location === undefined ||
    (typeof location === "string" && (Object.hasOwn(diskLocations, location) || Object.hasOwn(databaseSources, location)));
  if (!validLocation || typeof page !== "string" || !/^[1-9]\d{0,5}$/.test(page)) {
    throw fail(400, "Choose a valid storage location and file page.");
  }
  return { location, page: Number(page) };
}

function fileMetadata(source, includeNames) {
  const field = `$${source.field}`;
  const bytes = source.field ? { $cond: [{ $eq: [{ $type: field }, "binData"] }, { $binarySize: field }, null] } : "$length";
  const metadata = includeNames ? Object.fromEntries((source.metadata || []).map(key => [key, 1])) : {};
  return [{ $project: { ...metadata, bytes } }, { $match: { bytes: { $gte: 0 } } }];
}

export function measureDatabaseFiles(db) {
  return Promise.all(Object.entries(databaseSources).map(async ([id, source]) => {
    const summary = await db.collection(id).aggregate([
      ...fileMetadata(source, false),
      { $group: { _id: null, bytes: { $sum: "$bytes" }, fileCount: { $sum: 1 } } },
    ]).next();
    const location = id === gridFsFiles ? `MongoDB GridFS · ${backupBucketName}` : `MongoDB · ${id}`;
    return { id, label: source.label, location, bytes: summary?.bytes ?? 0, fileCount: summary?.fileCount ?? 0, includedIn: "database" };
  }));
}

export async function storageInventory(db, query, databaseBytes, databaseFiles, diskFiles, mongoBackups) {
  const locations = [
    { id: "database", label: "Database", location: "MongoDB · Data and indexes", bytes: databaseBytes },
    ...Object.entries(diskFiles).map(([id, files]) => ({
      id, ...diskLocations[id], bytes: files.reduce((sum, file) => sum + file.bytes, 0), fileCount: files.length,
    })),
    ...databaseFiles.filter(source => source.id !== gridFsFiles || mongoBackups || source.fileCount > 0),
  ];
  const fileLocations = locations.filter(source => source.fileCount !== undefined);
  const selected = fileLocations.find(source => source.id === query.location) ||
    fileLocations.reduce((largest, source) => source.bytes > largest.bytes ? source : largest);
  const { id: location, fileCount: total } = selected;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(query.page, pages);
  const offset = (page - 1) * pageSize;
  let files;
  if (Object.hasOwn(diskFiles, location)) {
    files = diskFiles[location].toSorted((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name, "en", { sensitivity: "variant" }))
      .slice(offset, offset + pageSize).map(({ name, bytes }) => ({ id: name, name, bytes }));
  } else {
    const source = databaseSources[location];
    const records = await db.collection(location).aggregate([
      ...fileMetadata(source, true), { $sort: { bytes: -1, _id: 1 } }, { $skip: offset }, { $limit: pageSize },
    ]).toArray();
    files = records.map(file => ({ id: String(file._id), name: source.name(file), bytes: file.bytes }));
  }
  return { locations, filePage: { location, files, total, page, pages } };
}

export const databaseFileTotals = sources => {
  const embeddedBackupBytes = sources.find(source => source.id === gridFsFiles).bytes;
  const embeddedUploadBytes = sources.reduce((sum, source) => sum + source.bytes, 0) - embeddedBackupBytes;
  return { embeddedUploadBytes, embeddedBackupBytes };
};
