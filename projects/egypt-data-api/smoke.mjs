// Post-deploy smoke test: run it against the deployed worker URL.
//
//   node smoke.mjs https://egypt-data-api.<subdomain>.workers.dev
//
// Exits non-zero if a route is missing or a contract field is absent.

const base = (process.argv[2] || "").replace(/\/+$/, "");
if (!base) {
  console.error("usage: node smoke.mjs https://<worker-url>");
  process.exit(2);
}

const checks = [
  ["/health", (b) => b.status === "ok" && !!b.version],
  ["/holidays?year=2026", (b) => b.confirmed === true && Array.isArray(b.holidays) && b.holidays.length > 0],
  ["/holidays?year=2026&date=2026-05-27", (b) => b.query && b.query.is_holiday === true],
  ["/holidays?year=2027", (b) => b.confirmed === false && b.holidays.length > 0],
  ["/rates", (b) => b.rates && b.source && typeof b.official === "boolean"],
  ["/fuel", (b) => Array.isArray(b.products) && b.products.length > 0 && !!b.effective_date],
  ["/nope", (b, s) => s === 404 && b.error === "not_found"],
];

let failed = 0;
for (const [path, check] of checks) {
  const started = Date.now();
  try {
    const res = await fetch(base + path);
    const body = await res.json();
    const ok = check(body, res.status);
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${path}  ${res.status}  ${Date.now() - started}ms  x-cache=${res.headers.get("x-cache") || "-"}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${path}  threw: ${err && err.message}`);
  }
}

console.log(failed === 0 ? "\nSmoke test passed." : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
