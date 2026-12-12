// Builds the landing page into dist/ from templates/ + captured/ + static/.
//
//   node build.mjs
//
// No dependencies: node:fs and node:path only. The {{EX_*}} placeholders in
// the templates are filled with the real responses in captured/, trimmed to a
// readable size; the page then re-fetches every route in the browser and
// replaces the saved example with the live one.

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const at = (...parts) => join(HERE, ...parts);
const read = (path) => readFileSync(at(path), "utf8");
const cap = (name) => JSON.parse(read(`captured/${name}`));

const health = cap("health.json");
const hol = cap("holidays-2026.json");
const rates = cap("rates.json");
const fuel = cap("fuel.json");

// The saved examples are trimmed for readability; the page says so and the
// live fetch replaces them on load.
const exHealth = health;

const exHolidays = {
  country: hol.country,
  year: hol.year,
  confirmed: hol.confirmed,
  updated_at: hol.updated_at,
  source: hol.source,
  count: hol.count,
  holidays: hol.holidays.slice(0, 3),
};

const exRates = {
  country: rates.country,
  base: rates.base,
  official: rates.official,
  updated_at: rates.updated_at,
  source: rates.source,
  rates: { USD: rates.rates.USD, EUR: rates.rates.EUR },
  gold: rates.gold,
  warnings: rates.warnings,
  note: rates.note,
};

const exFuel = {
  country: fuel.country,
  currency: fuel.currency,
  updated_at: fuel.updated_at,
  effective_date: fuel.effective_date,
  age_days: fuel.age_days,
  source: fuel.source,
  review: fuel.review,
  products: fuel.products.slice(0, 2),
  note: fuel.note,
};

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const fill = (template, values) =>
  Object.entries(values).reduce(
    (html, [key, value]) => html.replaceAll(`{{${key}}}`, esc(JSON.stringify(value, null, 2))),
    template,
  );

const values = {
  EX_HEALTH: exHealth,
  EX_HOLIDAYS: exHolidays,
  EX_RATES: exRates,
  EX_FUEL: exFuel,
};

const pages = [
  ["templates/index.ar.html", "dist/index.html"],
  ["templates/index.en.html", "dist/en/index.html"],
];

mkdirSync(at("dist/en"), { recursive: true });

for (const [from, to] of pages) {
  const html = fill(read(from), values);
  const left = html.match(/\{\{[A-Z_]+\}\}/g);
  if (left) throw new Error(`${to}: unfilled placeholders ${left.join(", ")}`);
  writeFileSync(at(to), html);
  console.log(`${to}: ${html.length} bytes`);
}

for (const asset of ["styles.css", "app.js", "favicon.svg", "_headers"]) {
  copyFileSync(at(`static/${asset}`), at(`dist/${asset}`));
}

console.log("dist/ ready");
