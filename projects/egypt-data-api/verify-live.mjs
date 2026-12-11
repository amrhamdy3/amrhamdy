// Runs the worker in-process against the real upstream sources, with no deploy.
// This is the check that proves the data actually resolves before you ship.
//
//   node verify-live.mjs
//
// Exits non-zero if any endpoint fails its contract.

import worker from "./worker.js";

const REQUIRED = {
  "/health": (b) => b.status === "ok" && b.version,
  "/holidays?year=2026": (b) => b.confirmed === true && b.holidays.length >= 10,
  "/holidays?year=2027": (b) => b.confirmed === false && b.holidays.length >= 10,
  "/rates": (b) => b.source && b.rates && typeof b.official === "boolean",
  "/fuel": (b) => b.products.length >= 5 && b.effective_date,
};

const call = async (path) => {
  const res = await worker.fetch(new Request("https://local.test" + path));
  return { status: res.status, body: await res.json() };
};

let failed = 0;

for (const [path, check] of Object.entries(REQUIRED)) {
  const started = Date.now();
  let line = "";
  try {
    const r = await call(path);
    const ok = r.status === 200 && check(r.body);
    const ms = Date.now() - started;
    if (!ok) failed++;
    line = `${ok ? "PASS" : "FAIL"}  ${path}  ${r.status}  ${ms}ms`;
    if (path === "/rates") {
      line += `\n        official=${r.body.official} source="${r.body.source.name}" page_updated=${r.body.source.page_updated}`;
      line += `\n        USD buy/sell = ${JSON.stringify(r.body.rates.USD || null)}`;
      line += `\n        gold = ${r.body.gold ? JSON.stringify(r.body.gold.egp_per_gram) + " EGP/g (" + r.body.gold.usd_per_ounce + " USD/oz)" : "null"}`;
      if (r.body.warnings && r.body.warnings.length) line += `\n        warnings: ${r.body.warnings.join(" | ")}`;
    }
    if (path === "/fuel") {
      line += `\n        effective ${r.body.effective_date}, ${r.body.age_days} days old, ${r.body.products.length} products`;
    }
    if (path.startsWith("/holidays")) {
      line += `\n        ${r.body.count} holidays, confirmed=${r.body.confirmed}, source="${r.body.source.name_en}"`;
    }
  } catch (err) {
    failed++;
    line = `FAIL  ${path}  threw: ${err && err.message}`;
  }
  console.log(line);
}

console.log(failed === 0 ? "\nAll live checks passed." : `\n${failed} live check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
