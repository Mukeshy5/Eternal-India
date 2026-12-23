import { randomUUID } from "node:crypto";
import { DEFAULT_PACKAGE_TERMS } from "../../shared/programTerms.js";

const sectionKeys = ["inclusions", "exclusions", "cancellation"];

export function defaultPackageTerms() {
  return structuredClone(DEFAULT_PACKAGE_TERMS.sections);
}

function cleanRichHtml(value) {
  if (typeof value !== "string") return "";
  const preserved = [];
  return value
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(?:p|div)\b[^>]*>/gi, "<br>")
    .replace(/<br\s*\/?>/gi, "<br>")
    .replace(/<span\b([^>]*)>/gi, (_, attributes) => {
      const color = attributes.match(/\bdata-color\s*=\s*["'](#[\da-f]{6})["']/i)?.[1]?.toLowerCase();
      return color ? `<span data-color="${color}">` : "";
    })
    .replace(/<\/span\s*>/gi, "</span>")
    .replace(/<(\/?)\s*(b|strong|i|em|u)\b[^>]*>/gi, (_, closing, tag) => `<${closing}${tag.toLowerCase()}>`)
    .replace(/<\/?(?:b|strong|i|em|u)\s*>|<span data-color="#[\da-f]{6}">|<\/span>|<br>/gi, (tag) => {
      const index = preserved.push(tag) - 1;
      return `\uE000${index}\uE001`;
    })
    .replace(/<[^>]*>/g, "")
    .replace(/\uE000(\d+)\uE001/g, (_, index) => preserved[Number(index)] || "")
    .slice(0, 1600);
}

function hasText(html) {
  return html
    .replace(/<br>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .trim().length > 0;
}

export function normalizePackageTerms(value) {
  if (!value || !Array.isArray(value.sections) || value.sections.length !== sectionKeys.length) {
    throw Object.assign(new Error("Package terms must include inclusions, exclusions and a cancellation policy."), { status: 400 });
  }
  const ids = new Set();
  const sections = value.sections.map((section, index) => {
    if (!section || section.key !== sectionKeys[index] || !Array.isArray(section.items) || section.items.length > 100) {
      throw Object.assign(new Error("Each package terms section must retain its position and can contain up to 100 points."), { status: 400 });
    }
    const title = typeof section.title === "string" ? section.title.trim().replace(/[\x00-\x1f\x7f]/g, "").slice(0, 100) : "";
    if (!title) throw Object.assign(new Error("Each package terms section needs a heading."), { status: 400 });
    const items = section.items.map((item) => {
      const rawId = typeof item?.id === "string" ? item.id : "";
      const id = /^[a-zA-Z0-9_-]{1,80}$/.test(rawId) && !ids.has(rawId) ? rawId : randomUUID();
      ids.add(id);
      const html = cleanRichHtml(item?.html);
      if (!hasText(html)) throw Object.assign(new Error("Package terms points cannot be empty."), { status: 400 });
      return { id, html };
    });
    return { key: sectionKeys[index], title, items };
  });
  return sections;
}
