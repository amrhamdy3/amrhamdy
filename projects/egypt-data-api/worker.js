// ============================================================================
//  Egypt Data API  -  single-file Cloudflare Worker (no dependencies)
//  Endpoints:  /health   /holidays   /rates   /fuel
//  Tests:      node test.mjs
//  Deploy:     npx wrangler deploy        (Cloudflare free plan is enough)
//  No secrets, no API keys, no bindings.
// ============================================================================

const VERSION = "1.0.0";
const TZ = "Africa/Cairo";
const OZ_TO_GRAM = 31.1034768;
const RATES_TTL_SECONDS = 1800;

// A plain browser user agent: the CBE site does not answer obvious bots.
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CBE_URL =
  "https://www.cbe.org.eg/en/economic-research/statistics/exchange-rates";
const GOLD_URL = "https://api.gold-api.com/price/XAU";
const FX_FALLBACK_URL = "https://open.er-api.com/v6/latest/USD";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET, OPTIONS",
};

// ---------------------------------------------------------------- responses
function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...CORS,
      ...extraHeaders,
    },
  });
}

function round(n, digits = 2) {
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

// ------------------------------------------------------------------ calendar
// Today's date in Cairo, as YYYY-MM-DD, computed without trusting the runtime
// clock's timezone.
export function cairoToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function daysBetween(fromDate, toDate) {
  const a = Date.parse(fromDate + "T00:00:00Z");
  const b = Date.parse(toDate + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// ------------------------------------------------------------------ holidays
// 2026 is the official list published by the Presidency. 2027 has not been
// announced yet, so its lunar dates are estimates and each entry says so.
const HOLIDAYS = {
  2026: {
    confirmed: true,
    updated_at: "2026-12-11T12:00:00+02:00",
    source: {
      name: "رئاسة الجمهورية - العطلات الرسمية لعام ٢٠٢٦",
      name_en: "Presidency of Egypt - official holidays for 2026",
      url: "https://www.presidency.eg/ar/%D9%85%D8%B5%D8%B1/%D8%A7%D9%84%D8%B9%D8%B7%D9%84%D8%A7%D8%AA-%D8%A7%D9%84%D8%B1%D8%B3%D9%85%D9%8A%D8%A9/",
      official: true,
      verified_at: "2026-12-11",
    },
    entries: [
      { date: "2026-01-07", name_ar: "عيد الميلاد المجيد", name_en: "Coptic Christmas", type: "religious" },
      { date: "2026-01-29", name_ar: "ثورة ٢٥ يناير وعيد الشرطة", name_en: "25 January Revolution and Police Day", type: "national" },
      { date: "2026-03-19", end_date: "2026-03-23", name_ar: "عيد الفطر المبارك", name_en: "Eid al-Fitr", lunar: true, type: "religious" },
      { date: "2026-04-13", name_ar: "عيد شم النسيم", name_en: "Sham El-Nessim", type: "national" },
      { date: "2026-04-25", name_ar: "عيد تحرير سيناء", name_en: "Sinai Liberation Day", type: "national" },
      { date: "2026-05-07", name_ar: "عيد العمال", name_en: "Labour Day", type: "national" },
      { date: "2026-05-26", name_ar: "وقفة عيد الأضحى المبارك", name_en: "Arafat Day (Eid al-Adha eve)", lunar: true, type: "religious" },
      { date: "2026-05-27", end_date: "2026-05-31", name_ar: "عيد الأضحى المبارك", name_en: "Eid al-Adha", lunar: true, type: "religious" },
      { date: "2026-06-18", name_ar: "رأس السنة الهجرية", name_en: "Islamic New Year", lunar: true, type: "religious" },
      { date: "2026-07-02", name_ar: "ثورة ٣٠ يونيو", name_en: "June 30 Revolution", type: "national" },
      { date: "2026-07-23", name_ar: "ثورة ٢٣ يوليو", name_en: "23 July Revolution", type: "national" },
      { date: "2026-08-27", name_ar: "المولد النبوي الشريف", name_en: "Prophet's Birthday (Mawlid)", lunar: true, type: "religious" },
      { date: "2026-10-06", name_ar: "عيد القوات المسلحة", name_en: "Armed Forces Day", type: "national" },
    ],
  },
  2027: {
    confirmed: false,
    updated_at: "2026-12-11T12:00:00+02:00",
    source: {
      name: "تقدير - لم يعلن مجلس الوزراء عطلات ٢٠٢٧ بعد",
      name_en: "Estimated - the 2027 list has not been announced yet",
      url: "https://www.presidency.eg/ar/%D9%85%D8%B5%D8%B1/%D8%A7%D9%84%D8%B9%D8%B7%D9%84%D8%A7%D8%AA-%D8%A7%D9%84%D8%B1%D8%B3%D9%85%D9%8A%D8%A9/",
      official: false,
      method:
        "Fixed national dates from the holidays law; lunar dates converted from the Hijri calendar (Umm al-Qura) via api.aladhan.com on 2026-12-11; Sham El-Nessim is Coptic Easter + 1 day (Easter 2027 falls on 2 May).",
      verified_at: "2026-12-11",
    },
    entries: [
      { date: "2027-01-07", name_ar: "عيد الميلاد المجيد", name_en: "Coptic Christmas", type: "religious", status: "fixed" },
      { date: "2027-01-25", name_ar: "ثورة ٢٥ يناير وعيد الشرطة", name_en: "25 January Revolution and Police Day", type: "national", status: "fixed" },
      { date: "2027-03-09", end_date: "2027-03-11", name_ar: "عيد الفطر المبارك", name_en: "Eid al-Fitr", lunar: true, type: "religious", status: "estimated" },
      { date: "2027-04-25", name_ar: "عيد تحرير سيناء", name_en: "Sinai Liberation Day", type: "national", status: "fixed" },
      { date: "2027-05-01", name_ar: "عيد العمال", name_en: "Labour Day", type: "national", status: "fixed" },
      { date: "2027-05-03", name_ar: "عيد شم النسيم", name_en: "Sham El-Nessim", type: "national", status: "fixed" },
      { date: "2027-05-15", name_ar: "وقفة عيد الأضحى المبارك", name_en: "Arafat Day (Eid al-Adha eve)", lunar: true, type: "religious", status: "estimated" },
      { date: "2027-05-16", end_date: "2027-05-19", name_ar: "عيد الأضحى المبارك", name_en: "Eid al-Adha", lunar: true, type: "religious", status: "estimated" },
      { date: "2027-06-06", name_ar: "رأس السنة الهجرية", name_en: "Islamic New Year", lunar: true, type: "religious", status: "estimated" },
      { date: "2027-06-30", name_ar: "ثورة ٣٠ يونيو", name_en: "June 30 Revolution", type: "national", status: "fixed" },
      { date: "2027-07-23", name_ar: "ثورة ٢٣ يوليو", name_en: "23 July Revolution", type: "national", status: "fixed" },
      { date: "2027-08-14", name_ar: "المولد النبوي الشريف", name_en: "Prophet's Birthday (Mawlid)", lunar: true, type: "religious", status: "estimated" },
      { date: "2027-10-06", name_ar: "عيد القوات المسلحة", name_en: "Armed Forces Day", type: "national", status: "fixed" },
    ],
  },
};

export const AVAILABLE_YEARS = Object.keys(HOLIDAYS).map(Number).sort();

function normalizeHoliday(entry, yearSet) {
  const out = {
    date: entry.date,
    name_ar: entry.name_ar,
    name_en: entry.name_en,
    type: entry.type,
    status: entry.status || (yearSet.confirmed ? "confirmed" : "estimated"),
  };
  if (entry.lunar) out.lunar = true;
  if (entry.end_date) {
    out.end_date = entry.end_date;
    out.days = daysBetween(entry.date, entry.end_date) + 1;
  } else {
    out.days = 1;
  }
  return out;
}

export function holidaysForYear(year) {
  const set = HOLIDAYS[year];
  if (!set) return null;
  const holidays = set.entries
    .map((e) => normalizeHoliday(e, set))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    country: "EG",
    year,
    confirmed: set.confirmed,
    updated_at: set.updated_at,
    source: set.source,
    count: holidays.length,
    holidays,
  };
}

export function holidayOn(year, isoDate) {
  const set = HOLIDAYS[year];
  if (!set) return null;
  const hit = set.entries.find((e) => {
    const end = e.end_date || e.date;
    return isoDate >= e.date && isoDate <= end;
  });
  return hit ? normalizeHoliday(hit, set) : null;
}

export function nextHolidayAfter(isoDate) {
  const year = Number(isoDate.slice(0, 4));
  for (const y of [year, year + 1]) {
    const set = HOLIDAYS[y];
    if (!set) continue;
    const upcoming = set.entries
      .filter((e) => (e.end_date || e.date) >= isoDate)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (upcoming) {
      const h = normalizeHoliday(upcoming, set);
      h.days_away = daysBetween(isoDate, upcoming.date);
      return h;
    }
  }
  return null;
}

// --------------------------------------------------------------------- fuel
// No official machine-readable feed exists for Egyptian fuel prices: the
// automatic pricing committee publishes a decision in the Official Gazette and
// the numbers are carried by the press. This is a curated snapshot of the
// decision that took effect at midnight on 9 December 2026.
const FUEL = {
  effective_date: "2026-12-09",
  updated_at: "2026-12-11T12:00:00+02:00",
  source: {
    name: "لجنة التسعير التلقائي للمنتجات البترولية - قرارات منشورة في الجريدة الرسمية",
    name_en: "Automatic Fuel Pricing Committee - decisions published in the Official Gazette",
    official: true,
    gazette_decrees: ["2595/2026", "2597/2026", "2598/2026", "3945/2026", "3946/2026"],
    url: "https://www.youm7.com/story/2026/12/10/%D8%A7%D9%84%D8%AC%D8%B1%D9%8A%D8%AF%D8%A9-%D8%A7%D9%84%D8%B1%D8%B3%D9%85%D9%8A%D8%A9-%D8%AA%D9%86%D8%B4%D8%B1-%D9%82%D8%B1%D8%A7%D8%B1-%D9%84%D8%AC%D9%86%D8%A9-%D8%A7%D9%84%D8%AA%D8%B3%D8%B9%D9%8A%D8%B1-%D8%A7%D9%84%D8%AA%D9%84%D9%82%D8%A7%D8%A6%D9%89-%D9%84%D9%84%D9%85%D9%86%D8%AA%D8%AC%D8%A7%D8%AA-%D8%A7%D9%84%D8%A8%D8%AA%D8%B1%D9%88%D9%84%D9%8A%D8%A9/7650164",
    corroborating_url:
      "https://www.almasryalyoum.com/news/details/4434928",
    verified_at: "2026-12-11",
  },
  currency: "EGP",
  review: "quarterly - the committee meets at the end of each fiscal quarter",
  products: [
    { id: "gasoline_95", name_ar: "بنزين ٩٥", name_en: "Gasoline 95", price: 26.5, unit: "EGP/litre" },
    { id: "gasoline_92", name_ar: "بنزين ٩٢", name_en: "Gasoline 92", price: 24.5, unit: "EGP/litre" },
    { id: "gasoline_80", name_ar: "بنزين ٨٠", name_en: "Gasoline 80", price: 22.75, unit: "EGP/litre" },
    { id: "diesel", name_ar: "السولار", name_en: "Diesel", price: 22.5, unit: "EGP/litre" },
    { id: "lpg_12_5kg", name_ar: "أسطوانة بوتاجاز ١٢.٥ كجم", name_en: "LPG cylinder 12.5 kg", price: 300, unit: "EGP/cylinder" },
    { id: "lpg_25kg", name_ar: "أسطوانة بوتاجاز ٢٥ كجم", name_en: "LPG cylinder 25 kg", price: 600, unit: "EGP/cylinder" },
    { id: "cng", name_ar: "غاز تموين السيارات", name_en: "Compressed natural gas (CNG)", price: 15.5, unit: "EGP/m3" },
  ],
};

// --------------------------------------------------------------------- CBE
const CBE_CURRENCIES = {
  "us dollar": { code: "USD", unit: 1 },
  euro: { code: "EUR", unit: 1 },
  "pound sterling": { code: "GBP", unit: 1 },
  "swiss franc": { code: "CHF", unit: 1 },
  "japanese yen 100": { code: "JPY", unit: 100 },
  "saudi riyal": { code: "SAR", unit: 1 },
  "kuwaiti dinar": { code: "KWD", unit: 1 },
  "uae dirham": { code: "AED", unit: 1 },
  "chinese yuan": { code: "CNY", unit: 1 },
};

function stripTags(html) {
  return String(html)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

// Reads the "Currency | Buy | Sell" table out of the CBE page. The page is
// server-rendered, so plain HTML parsing is enough.
export function parseCbeHtml(html) {
  const text = String(html || "");
  const lower = text.toLowerCase();
  const start = lower.indexOf("<table");
  if (start === -1) throw new Error("cbe_table_not_found");
  const end = lower.indexOf("</table>", start);
  const table = text.slice(start, end === -1 ? text.length : end);

  const rates = {};
  for (const row of table.split(/<tr[\s>]/i).slice(1)) {
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      stripTags(m[1])
    );
    if (cells.length < 3) continue;
    const meta = CBE_CURRENCIES[cells[0].toLowerCase()];
    if (!meta) continue;
    const buy = Number(cells[1]);
    const sell = Number(cells[2]);
    if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy <= 0 || sell <= 0) continue;
    rates[meta.code] = {
      buy: round(buy / meta.unit, 4),
      sell: round(sell / meta.unit, 4),
      mid: round((buy + sell) / 2 / meta.unit, 4),
    };
  }
  if (Object.keys(rates).length === 0) throw new Error("cbe_no_rates_parsed");

  const plain = stripTags(text);
  const dateMatch =
    plain.match(/Average Market Rate in EGP\s*([0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4})/i) ||
    plain.match(/last updated\s*([0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4})/i);

  return { rates, pageDate: dateMatch ? dateMatch[1].replace(/\s+/g, " ") : null };
}

export function goldPerGram(usdPerOunce, usdEgpMid) {
  const egpPerGram24 = (usdPerOunce / OZ_TO_GRAM) * usdEgpMid;
  const out = {};
  for (const karat of [24, 22, 21, 18]) {
    out["k" + karat] = round(egpPerGram24 * (karat / 24), 2);
  }
  return out;
}

// ------------------------------------------------------------------- rates
async function buildRates() {
  const warnings = [];
  let fx = null;
  let fxSource = null;

  try {
    const res = await fetch(CBE_URL, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    if (!res.ok) throw new Error("cbe_http_" + res.status);
    const parsed = parseCbeHtml(await res.text());
    fx = parsed.rates;
    fxSource = {
      name: "Central Bank of Egypt - Exchange Rates",
      name_ar: "البنك المركزي المصري - أسعار الصرف",
      url: CBE_URL,
      official: true,
      page_updated: parsed.pageDate,
    };
  } catch (err) {
    warnings.push(
      "CBE feed unavailable (" +
        (err && err.message ? err.message : "unknown error") +
        "); served market rates from open.er-api.com instead."
    );
    try {
      const res = await fetch(FX_FALLBACK_URL, {
        headers: { "user-agent": USER_AGENT, accept: "application/json" },
      });
      if (!res.ok) throw new Error("er_api_http_" + res.status);
      const data = await res.json();
      const table = (data && data.rates) || {};
      const egpPerUsd = table.EGP;
      if (typeof egpPerUsd !== "number" || egpPerUsd <= 0) {
        throw new Error("er_api_no_egp");
      }
      const picked = {};
      for (const code of ["USD", "EUR", "GBP", "CHF", "SAR", "AED", "KWD", "CNY"]) {
        if (typeof table[code] === "number" && table[code] > 0) {
          // table is USD -> X, so EGP per one unit of X is EGP/USD divided by X/USD
          const per = egpPerUsd / table[code];
          picked[code] = { buy: null, sell: null, mid: round(per, 4) };
        }
      }
      if (Object.keys(picked).length === 0) throw new Error("er_api_no_rates");
      fx = picked;
      fxSource = {
        name: "open.er-api.com (exchangerate-api.com) - market rates",
        url: FX_FALLBACK_URL,
        official: false,
        page_updated: (data && data.time_last_update_utc) || null,
      };
    } catch (err2) {
      warnings.push(
        "FX fallback also failed (" +
          (err2 && err2.message ? err2.message : "unknown error") +
          "); no rates returned."
      );
    }
  }

  let gold = null;
  if (fx && fx.USD) {
    try {
      const res = await fetch(GOLD_URL, {
        headers: { "user-agent": USER_AGENT, accept: "application/json" },
      });
      if (!res.ok) throw new Error("gold_http_" + res.status);
      const g = await res.json();
      const usdPerOunce = Number(g && g.price);
      if (!Number.isFinite(usdPerOunce) || usdPerOunce <= 0) {
        throw new Error("gold_bad_payload");
      }
      gold = {
        source: {
          name: "gold-api.com - international spot price (USD/oz)",
          url: GOLD_URL,
          official: false,
          updated_at: (g && g.updatedAt) || null,
        },
        usd_per_ounce: round(usdPerOunce, 2),
        usd_egp_mid_used: fx.USD.mid,
        egp_per_gram: goldPerGram(usdPerOunce, fx.USD.mid),
        note:
          "Indicative only: international spot converted at the CBE mid rate. " +
          "Not a Cairo gold-market quote and it carries no making charge.",
      };
    } catch (err) {
      warnings.push(
        "gold feed unavailable (" +
          (err && err.message ? err.message : "unknown error") +
          "); /rates returned FX only."
      );
    }
  }

  return {
    country: "EG",
    base: "EGP",
    official: Boolean(fxSource && fxSource.official),
    updated_at: new Date().toISOString(),
    source: fxSource || {
      name: "unavailable",
      url: null,
      official: false,
    },
    rates: fx || {},
    gold,
    warnings,
    note:
      "CBE buy/sell are average market rates in EGP, published on working days. " +
      "The CBE page date is in source.page_updated.",
  };
}

async function handleRates() {
  const cache =
    typeof caches !== "undefined" && caches && caches.default ? caches.default : null;
  const cacheKey = new Request("https://egypt-data-api.internal/rates", {
    method: "GET",
  });

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const body = await hit.text();
        return new Response(body, {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": `public, max-age=${RATES_TTL_SECONDS}`,
            "x-cache": "hit",
            ...CORS,
          },
        });
      }
    } catch (err) {
      // fall through and build fresh
    }
  }

  const payload = await buildRates();
  const body = JSON.stringify(payload);

  if (cache) {
    try {
      await cache.put(
        cacheKey,
        new Response(body, {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": `public, max-age=${RATES_TTL_SECONDS}`,
          },
        })
      );
    } catch (err) {
      // caching is best effort
    }
  }

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${RATES_TTL_SECONDS}`,
      "x-cache": "miss",
      ...CORS,
    },
  });
}

// ---------------------------------------------------------------- handlers
function handleHolidays(url) {
  const params = url.searchParams;
  const today = cairoToday();
  const rawYear = params.get("year");
  const year = rawYear ? Number(rawYear) : Number(today.slice(0, 4));

  if (!Number.isInteger(year)) {
    return json(
      { error: "bad_year", message: "year must be a four digit number, e.g. /holidays?year=2026" },
      400
    );
  }

  const payload = holidaysForYear(year);
  if (!payload) {
    return json(
      {
        error: "year_not_available",
        message:
          "This year is not in the dataset yet. Only announced or estimated years are served.",
        requested_year: year,
        available_years: AVAILABLE_YEARS,
      },
      404
    );
  }

  const isoDate = params.get("date");
  if (isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      return json(
        { error: "bad_date", message: "date must look like 2026-05-27" },
        400
      );
    }
    payload.query = {
      date: isoDate,
      is_holiday: Boolean(holidayOn(year, isoDate)),
      holiday: holidayOn(year, isoDate),
      next_holiday: nextHolidayAfter(isoDate),
    };
  }

  return json(payload);
}

function handleFuel() {
  const today = cairoToday();
  const ageDays = daysBetween(FUEL.effective_date, today);
  return json({
    country: "EG",
    currency: FUEL.currency,
    updated_at: FUEL.updated_at,
    effective_date: FUEL.effective_date,
    age_days: ageDays,
    source: FUEL.source,
    review: FUEL.review,
    products: FUEL.products,
    note:
      "Curated snapshot of the committee's published decision. There is no " +
      "machine-readable official feed, so the numbers are updated by hand when " +
      "a new decision is gazetted; age_days tells you how old they are.",
  });
}

function health() {
  return {
    status: "ok",
    service: "egypt-data-api",
    version: VERSION,
    country: "EG",
    generated_at: new Date().toISOString(),
    endpoints: ["/holidays?year=YYYY", "/holidays?year=YYYY&date=YYYY-MM-DD", "/rates", "/fuel"],
    data: {
      holidays: {
        available_years: AVAILABLE_YEARS,
        confirmed_years: AVAILABLE_YEARS.filter((y) => HOLIDAYS[y].confirmed),
        source: "Presidency of Egypt (2026), estimated for later years",
      },
      rates: {
        primary: "Central Bank of Egypt (official, scraped server-side)",
        fallback: "open.er-api.com (market, used only if CBE fails)",
        gold: "gold-api.com international spot (indicative)",
        cache_seconds: RATES_TTL_SECONDS,
      },
      fuel: {
        mode: "curated snapshot",
        effective_date: FUEL.effective_date,
      },
    },
  };
}

// ------------------------------------------------------------------ router
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json(
        { error: "method_not_allowed", message: "Only GET is supported." },
        405,
        { allow: "GET, OPTIONS" }
      );
    }

    switch (path) {
      case "/":
      case "/health":
        return json(health());
      case "/holidays":
        return handleHolidays(url);
      case "/rates":
        return handleRates();
      case "/fuel":
        return handleFuel();
      default:
        return json(
          {
            error: "not_found",
            message: "Unknown path. Use /health, /holidays, /rates or /fuel.",
            path,
          },
          404
        );
    }
  },
};

// Exported for the test file only.
export const __data = { HOLIDAYS, FUEL };
