// Tests for the Egypt Data API worker.
//   node test.mjs
// No network access needed: upstream calls are stubbed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import worker, {
  parseCbeHtml,
  goldPerGram,
  holidaysForYear,
  holidayOn,
  nextHolidayAfter,
  cairoToday,
  daysBetween,
  AVAILABLE_YEARS,
  __data,
} from "./worker.js";

const here = dirname(fileURLToPath(import.meta.url));
const CBE_FIXTURE = readFileSync(
  join(here, "fixtures", "cbe-exchange-rates.html"),
  "utf8"
);

const GOLD_FIXTURE = {
  currency: "USD",
  price: 3720.58,
  symbol: "XAU",
  updatedAt: "2026-12-11T14:00:24Z",
};

const FX_FALLBACK_FIXTURE = {
  result: "success",
  base_code: "USD",
  time_last_update_utc: "Fri, 11 Dec 2026 00:02:31 +0000",
  rates: { USD: 1, EGP: 54.250799, EUR: 0.925379, GBP: 0.770878 },
};

// --------------------------------------------------------------- helpers
function stubFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push(url);
    return handler(url, init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

const respond = (body, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "text/html" },
  });

async function call(path, init = {}) {
  const req = new Request("https://egypt-data-api.example" + path, init);
  const res = await worker.fetch(req);
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (err) {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

// ------------------------------------------------------------ CBE parsing
test("CBE page parses into buy/sell/mid for every published currency", () => {
  const { rates, pageDate } = parseCbeHtml(CBE_FIXTURE);
  assert.equal(Object.keys(rates).length, 9, "nine currencies on the page");
  assert.equal(rates.USD.buy, 54.1996);
  assert.equal(rates.USD.sell, 54.2996);
  assert.equal(rates.USD.mid, 54.2496);
  assert.equal(pageDate, "10 Dec 2026");
  // "Japanese Yen 100" is quoted per 100 yen, so the per-yen rate is /100.
  assert.equal(rates.JPY.sell, 0.3378);
  assert.ok(rates.EUR.mid > rates.USD.mid, "euro is worth more than a dollar");
});

test("CBE parser refuses a page without the table instead of inventing rates", () => {
  assert.throws(() => parseCbeHtml("<html><body>maintenance</body></html>"), /cbe_table_not_found/);
  assert.throws(() => parseCbeHtml("<table><tr><th>Currency</th></tr></table>"), /cbe_no_rates_parsed/);
});

test("gold conversion follows the karat ratio", () => {
  const g = goldPerGram(GOLD_FIXTURE.price, 54.2496);
  assert.deepEqual(Object.keys(g), ["k24", "k22", "k21", "k18"]);
  assert.equal(g.k24, Math.round(((3720.58 / 31.1034768) * 54.2496) * 100) / 100);
  assert.ok(Math.abs(g.k21 - g.k24 * (21 / 24)) < 0.02, "21k is 21/24 of 24k");
  assert.ok(g.k24 > g.k22 && g.k22 > g.k21 && g.k21 > g.k18);
});

// ---------------------------------------------------------------- holidays
test("2026 holidays match the official Presidency list", () => {
  const y = holidaysForYear(2026);
  assert.equal(y.confirmed, true);
  assert.equal(y.source.official, true);
  assert.equal(y.count, 13);
  assert.equal(y.holidays[0].date, "2026-01-07");
  const eidFitr = y.holidays.find((h) => h.name_en === "Eid al-Fitr");
  assert.equal(eidFitr.date, "2026-03-19");
  assert.equal(eidFitr.end_date, "2026-03-23");
  assert.equal(eidFitr.days, 5);
  const eidAdha = y.holidays.find((h) => h.name_en === "Eid al-Adha");
  assert.equal(eidAdha.days, 5);
  for (const h of y.holidays) {
    assert.match(h.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(h.status, "confirmed");
    assert.ok(h.name_ar && h.name_en, "both languages on every entry");
  }
});

test("2027 is served as an estimate and says so", () => {
  const y = holidaysForYear(2027);
  assert.equal(y.confirmed, false);
  assert.equal(y.source.official, false);
  assert.ok(y.source.method.length > 20);
  const lunar = y.holidays.filter((h) => h.lunar);
  assert.ok(lunar.length >= 4);
  assert.ok(lunar.every((h) => h.status === "estimated"));
  const fixed = y.holidays.filter((h) => !h.lunar);
  assert.ok(fixed.length >= 6);
  assert.ok(fixed.every((h) => h.status === "fixed"));
});

test("single-date lookup answers inside a multi-day holiday", () => {
  assert.equal(holidayOn(2026, "2026-05-27").name_en, "Eid al-Adha");
  assert.equal(holidayOn(2026, "2026-05-31").name_en, "Eid al-Adha");
  assert.equal(holidayOn(2026, "2026-06-01"), null);
  assert.equal(holidayOn(2026, "2026-03-01"), null);
  assert.equal(holidayOn(2026, "2026-05-26").name_en, "Arafat Day (Eid al-Adha eve)");
});

test("next holiday rolls over into the following year", () => {
  const next = nextHolidayAfter("2026-12-20");
  assert.equal(next.date, "2027-01-07");
  assert.equal(next.days_away, 18);
});

test("calendar helpers use Cairo dates", () => {
  assert.match(cairoToday(new Date("2026-12-11T22:30:00Z")), /^2026-12-12$/);
  assert.equal(daysBetween("2026-12-09", "2026-12-11"), 2);
  assert.equal(daysBetween("nonsense", "2026-12-11"), null);
});

// -------------------------------------------------------------------- fuel
test("/fuel returns the gazetted snapshot with its age", async () => {
  const r = await call("/fuel");
  assert.equal(r.status, 200);
  assert.equal(r.body.country, "EG");
  assert.equal(r.body.currency, "EGP");
  assert.equal(r.body.effective_date, "2026-12-09");
  assert.equal(r.body.products.length, 7);
  assert.ok(r.body.source.url.startsWith("https://"));
  assert.ok(r.body.source.gazette_decrees.length >= 3);
  assert.equal(typeof r.body.age_days, "number");
  assert.ok(r.body.updated_at);
  const diesel = r.body.products.find((p) => p.id === "diesel");
  assert.equal(diesel.price, 22.5);
  assert.equal(diesel.unit, "EGP/litre");
});

// ------------------------------------------------------------------- rates
test("/rates serves the official CBE table plus indicative gold", async () => {
  const stub = stubFetch((url) => {
    if (url.includes("cbe.org.eg")) return respond(CBE_FIXTURE);
    if (url.includes("gold-api.com")) return respond(GOLD_FIXTURE);
    throw new Error("unexpected upstream " + url);
  });
  try {
    const r = await call("/rates");
    assert.equal(r.status, 200);
    assert.equal(r.body.official, true);
    assert.equal(r.body.base, "EGP");
    assert.equal(r.body.source.official, true);
    assert.equal(r.body.source.page_updated, "10 Dec 2026");
    assert.equal(r.body.rates.USD.buy, 54.1996);
    assert.equal(r.body.rates.USD.mid, 54.2496);
    assert.equal(r.body.gold.usd_per_ounce, 3720.58);
    assert.equal(r.body.gold.usd_egp_mid_used, 54.2496);
    assert.ok(r.body.gold.egp_per_gram.k21 > 0);
    assert.equal(r.body.gold.source.official, false);
    assert.deepEqual(r.body.warnings, []);
    assert.ok(r.body.updated_at);
    assert.equal(stub.calls.length, 2);
  } finally {
    stub.restore();
  }
});

test("/rates falls back to market rates and flags that it is not official", async () => {
  const stub = stubFetch((url) => {
    if (url.includes("cbe.org.eg")) return respond("blocked", 503);
    if (url.includes("open.er-api.com")) return respond(FX_FALLBACK_FIXTURE);
    if (url.includes("gold-api.com")) return respond(GOLD_FIXTURE);
    throw new Error("unexpected upstream " + url);
  });
  try {
    const r = await call("/rates");
    assert.equal(r.status, 200);
    assert.equal(r.body.official, false);
    assert.equal(r.body.source.official, false);
    assert.equal(r.body.rates.USD.mid, 54.2508);
    assert.ok(r.body.rates.EUR.mid > 58 && r.body.rates.EUR.mid < 59, "EUR in EGP, not USD");
    assert.equal(r.body.warnings.length, 1);
    assert.match(r.body.warnings[0], /CBE feed unavailable/);
  } finally {
    stub.restore();
  }
});

test("/rates degrades to a warning instead of failing when every feed is down", async () => {
  const stub = stubFetch(() => respond("down", 500));
  try {
    const r = await call("/rates");
    assert.equal(r.status, 200);
    assert.equal(r.body.official, false);
    assert.deepEqual(r.body.rates, {});
    assert.equal(r.body.gold, null);
    assert.equal(r.body.warnings.length, 2);
    assert.ok(r.body.updated_at, "still carries a timestamp");
    assert.ok(r.body.source, "still carries a source field");
  } finally {
    stub.restore();
  }
});

// ----------------------------------------------------------------- routing
test("routes, methods and errors", async () => {
  const health = await call("/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.status, "ok");
  assert.equal(health.body.version, "1.0.0");
  assert.deepEqual(health.body.data.holidays.confirmed_years, [2026]);

  const root = await call("/");
  assert.equal(root.status, 200);

  const trailing = await call("/fuel/");
  assert.equal(trailing.status, 200);

  const missing = await call("/nope");
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, "not_found");

  const post = await call("/fuel", { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.body.error, "method_not_allowed");

  const options = await call("/rates", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-origin"), "*");

  const badYear = await call("/holidays?year=abc");
  assert.equal(badYear.status, 400);
  assert.equal(badYear.body.error, "bad_year");

  const futureYear = await call("/holidays?year=2031");
  assert.equal(futureYear.status, 404);
  assert.equal(futureYear.body.error, "year_not_available");
  assert.deepEqual(futureYear.body.available_years, AVAILABLE_YEARS);

  const badDate = await call("/holidays?year=2026&date=27-05-2026");
  assert.equal(badDate.status, 400);
  assert.equal(badDate.body.error, "bad_date");
});

test("/holidays answers a date question in one call", async () => {
  const r = await call("/holidays?year=2026&date=2026-05-27");
  assert.equal(r.status, 200);
  assert.equal(r.body.query.is_holiday, true);
  assert.equal(r.body.query.holiday.name_en, "Eid al-Adha");
  assert.equal(r.body.query.next_holiday.date, "2026-05-27");

  const no = await call("/holidays?year=2026&date=2026-12-25");
  assert.equal(no.body.query.is_holiday, false);
  assert.equal(no.body.query.holiday, null);
  assert.equal(no.body.query.next_holiday.date, "2027-01-07");
});

// -------------------------------------------------------------- contracts
test("every endpoint returns updated_at and source", async () => {
  const stub = stubFetch((url) => {
    if (url.includes("cbe.org.eg")) return respond(CBE_FIXTURE);
    if (url.includes("gold-api.com")) return respond(GOLD_FIXTURE);
    throw new Error("unexpected upstream " + url);
  });
  try {
    for (const path of ["/holidays?year=2026", "/holidays?year=2027", "/rates", "/fuel"]) {
      const r = await call(path);
      assert.equal(r.status, 200, path);
      assert.ok(r.body.updated_at, path + " has updated_at");
      assert.ok(r.body.source && r.body.source.name, path + " has source.name");
      assert.equal(r.headers.get("content-type"), "application/json; charset=utf-8");
    }
  } finally {
    stub.restore();
  }
});

test("the dataset is complete enough to launch", () => {
  assert.deepEqual(AVAILABLE_YEARS, [2026, 2027]);
  for (const year of AVAILABLE_YEARS) {
    const set = __data.HOLIDAYS[year];
    assert.ok(set.entries.length >= 10, year + " has at least ten holidays");
    for (const e of set.entries) {
      assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(e.name_ar && e.name_en);
    }
  }
  assert.equal(__data.FUEL.products.length, 7);
});
