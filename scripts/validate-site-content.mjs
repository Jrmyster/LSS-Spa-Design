import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const siteRoot = fileURLToPath(new URL("../artifacts/lss-spa/", import.meta.url));
export function readContent(name, root = siteRoot) {
  return JSON.parse(fs.readFileSync(path.join(root, "src/content", `${name}.json`), "utf8"));
}

export function validateContent(root = siteRoot) {
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); };
  const text = (value) => typeof value === "string" && value.trim().length > 0;
  const business = readContent("business", root);
  check(/^\+1\d{10}$/.test(business.phone), "Contact: use a US phone number such as +18339245620.");
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(business.email), "Contact: enter a valid email address.");
  check(/^https:\/\//.test(business.bookingUrl), "Booking link must use HTTPS.");
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  check(Array.isArray(business.hours) && business.hours.length === 7, "Hours must include all seven days.");
  for (const day of days) {
    const entries = business.hours.filter((row) => row.day === day);
    check(entries.length === 1, `Hours: ${day} must appear once.`);
    for (const row of entries) {
      check(typeof row.closed === "boolean", `Hours: set whether ${day} is closed.`);
      if (!row.closed) {
        check(/^([01]\d|2[0-3]):[0-5]\d$/.test(row.opens) && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.closes), `Hours: ${day} needs opening and closing times in HH:MM format.`);
        check(row.opens < row.closes, `Hours: ${day} must close after it opens.`);
      }
    }
  }

  const promotions = readContent("promotions", root);
  check(text(promotions.heading), "Promotions: enter a heading.");
  check(Array.isArray(promotions.items), "Promotions must be a list.");
  const ids = new Set();
  for (const item of promotions.items) {
    check(text(item.id) && !ids.has(item.id), "Each promotion needs a unique short name.");
    ids.add(item.id);
    check(text(item.title) && text(item.alt), `Promotion ${item.id}: enter a title and image description.`);
    check(typeof item.enabled === "boolean", `Promotion ${item.id}: set Show on website.`);
    const safeImage = typeof item.image === "string" && /^\/images\/promotions\/[a-zA-Z0-9_./-]+\.(jpe?g|png|webp)$/i.test(item.image) && !item.image.includes("..");
    check(safeImage, `Promotion ${item.id}: choose a JPG, PNG or WebP from Promotion pictures.`);
    if (safeImage) {
      const imagePath = path.join(root, "public", item.image);
      check(fs.existsSync(imagePath), `Promotion ${item.id}: its image is missing.`);
      if (fs.existsSync(imagePath)) check(fs.statSync(imagePath).size < 25 * 1024 * 1024, `Promotion ${item.id}: image must be smaller than 25 MB.`);
    }
  }

  for (const name of ["services", "packages", "menu"]) {
    for (const [group, items] of Object.entries(readContent(name, root))) {
      check(Array.isArray(items) && items.length > 0, `${name}/${group}: keep at least one entry.`);
      const seen = new Set();
      for (const item of items) {
        check(text(item.id) && !seen.has(item.id), `${name}/${group}: every entry needs a unique ID.`);
        seen.add(item.id);
        check(text(item.name ?? item.service ?? item.label), `${name}/${group}: a name is required.`);
        for (const field of ["price", "total", "savings"]) {
          if (item[field] !== undefined && item[field] !== null) check(/^\$[\d,]+(?:\.\d{2})?$/.test(item[field]), `${name}/${group}/${item.id}: ${field} must look like $80 or $80.00.`);
        }
        if (item.href) check(/^#[a-z0-9-]+$/.test(item.href), `${name}/${group}: internal section links must start with #.`);
      }
    }
  }
  const services = readContent("services", root);
  for (const id of ["facials-4", "facials-6", "facials-7"]) check(services.facials.some(item => item.id === id), `Keep linked service ${id}.`);
  check(services.addons.some(item => item.id === "addons-7"), "Keep the linked RF facial upgrade.");
  const packages = readContent("packages", root);
  for (const id of ["cryo-1", "cryo-2", "rf-1", "rf-2", "rf-3", "rf-4"]) check([...packages.cryo, ...packages.rf].some(item => item.id === id), `Keep linked package ${id}.`);
  if (errors.length) throw new Error(`Website content needs attention:\n- ${errors.join("\n- ")}`);
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validateContent();
  console.log("Website content is valid.");
}
