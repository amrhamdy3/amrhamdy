# Egypt Data API

Live: <https://egypt-data-api.amr-hamdy-ah93.workers.dev>

Three things an agent keeps needing about Egypt, in one Cloudflare Worker with
no dependencies, no secrets and no bindings:

| Route | What it answers | Price on FluxA |
| --- | --- | --- |
| `/health` | Service health and the list of routes, free | free |
| `/holidays` | Official Egyptian public holidays for a year, plus "is this date a holiday" | $0.005 |
| `/rates` | Central Bank of Egypt buy/sell rates, and indicative gold per gram | $0.01 |
| `/fuel` | Current petrol, diesel, LPG and CNG prices | $0.005 |

Every response carries `updated_at` and `source` (with the upstream URL), so a
caller can judge how fresh and how official the numbers are.

## Run it

```bash
node test.mjs          # 16 unit tests, no network
node verify-live.mjs   # runs the worker in-process against the real upstreams
npx wrangler deploy    # free plan is enough; then: node smoke.mjs <worker-url>
```

`wrangler.toml` needs nothing added: no KV, no D1, no secret. The deployed URL
looks like `https://egypt-data-api.<your-subdomain>.workers.dev`.

## Landing page

A public page for the API lives at <https://egypt-data-api.pages.dev/>, with the
English version at `/en/`. It is its own Cloudflare Pages project (`egypt-data-api`,
direct upload, no Git connection), and the four example responses on it are
fetched live from the worker when the page loads.

Source, layout and rebuild steps: [`site/`](site/). To rebuild:

```bash
cd site && node build.mjs   # writes site/dist, then upload that to the Pages project
```

## Routes

### `GET /holidays?year=2026[&date=2026-05-27]`

```json
{
  "country": "EG",
  "year": 2026,
  "confirmed": true,
  "updated_at": "2026-12-11T12:00:00+02:00",
  "source": {
    "name": "رئاسة الجمهورية - العطلات الرسمية لعام ٢٠٢٦",
    "name_en": "Presidency of Egypt - official holidays for 2026",
    "url": "https://www.presidency.eg/ar/...",
    "official": true,
    "verified_at": "2026-12-11"
  },
  "count": 13,
  "holidays": [
    { "date": "2026-03-19", "end_date": "2026-03-23", "days": 5,
      "name_ar": "عيد الفطر المبارك", "name_en": "Eid al-Fitr",
      "type": "religious", "lunar": true, "status": "confirmed" }
  ]
}
```

With `&date=YYYY-MM-DD` the response also carries
`query: { date, is_holiday, holiday, next_holiday }`, so one call answers
"is 27 May 2026 a working day, and what is the next holiday".

Years available today: **2026 (confirmed, official list)** and **2027
(estimated)**. 2027 has not been announced yet, so its fixed national dates are
marked `status: "fixed"` and its lunar dates `status: "estimated"`, with
`source.method` explaining how they were derived. An unknown year returns 404
with `available_years`, never an empty list.

### `GET /rates`

```json
{
  "country": "EG",
  "base": "EGP",
  "official": true,
  "updated_at": "2026-12-11T14:03:09.000Z",
  "source": {
    "name": "Central Bank of Egypt - Exchange Rates",
    "url": "https://www.cbe.org.eg/en/economic-research/statistics/exchange-rates",
    "official": true,
    "page_updated": "10 Dec 2026"
  },
  "rates": {
    "USD": { "buy": 54.1996, "sell": 54.2996, "mid": 54.2496 },
    "EUR": { "buy": 58.7849, "sell": 59.1703, "mid": 58.9776 }
  },
  "gold": {
    "source": { "name": "gold-api.com - international spot price (USD/oz)", "official": false,
                "updated_at": "2026-12-11T14:00:24Z" },
    "usd_per_ounce": 3720.37,
    "usd_egp_mid_used": 54.2496,
    "egp_per_gram": { "k24": 6488.94, "k22": 5948.19, "k21": 5677.82, "k18": 4866.7 },
    "note": "Indicative only: international spot converted at the CBE mid rate..."
  },
  "warnings": []
}
```

Currencies: USD, EUR, GBP, CHF, JPY (per yen, CBE quotes per 100), SAR, AED,
KWD, CNY. The CBE page is server-rendered, so the worker parses the table
directly. Results are cached for 30 minutes in the edge cache (`x-cache` tells
you hit or miss).

If the CBE page fails, the worker falls back to `open.er-api.com` market rates,
sets `official: false`, empties buy/sell (that source has no spread) and puts
the reason in `warnings`. Gold is skipped rather than guessed when no USD rate
is available. The endpoint never 500s because an upstream is down: it returns
what it has, plus the warning.

Gold is **derived**, not a Cairo market quote: international spot × CBE mid
rate, no making charge. Treat it as indicative and say so if you resell it.

### `GET /fuel`

```json
{
  "country": "EG",
  "currency": "EGP",
  "updated_at": "2026-12-11T12:00:00+02:00",
  "effective_date": "2026-12-09",
  "age_days": 2,
  "source": {
    "name": "لجنة التسعير التلقائي للمنتجات البترولية - قرارات منشورة في الجريدة الرسمية",
    "official": true,
    "gazette_decrees": ["2595/2026", "2597/2026", "2598/2026", "3945/2026", "3946/2026"],
    "url": "https://www.youm7.com/story/2026/12/10/...",
    "corroborating_url": "https://www.almasryalyoum.com/news/details/4434928"
  },
  "review": "quarterly - the committee meets at the end of each fiscal quarter",
  "products": [
    { "id": "gasoline_95", "name_ar": "بنزين ٩٥", "name_en": "Gasoline 95", "price": 26.5, "unit": "EGP/litre" }
  ]
}
```

Seven products: 95, 92, 80, diesel, LPG 12.5 kg, LPG 25 kg, CNG. This one is a
**curated snapshot**, because no official machine-readable feed exists for
Egyptian fuel prices. `age_days` is how long ago the price took effect, so a
caller can see staleness instead of trusting a silent number. To update it,
edit `FUEL` in `worker.js` from the new gazetted decision, bump
`effective_date` and `updated_at`, run `node test.mjs`, redeploy. Takes about
ten minutes per quarter.

## What was checked, and what was dropped

Every source below was fetched on 2026-12-11 before being wired in. Details and
raw evidence: [SOURCES.md](SOURCES.md).

| Source | Result | Used? |
| --- | --- | --- |
| presidency.eg official holidays | 200, 13 holidays, matches the law | **yes**, 2026 holidays |
| CBE exchange rates page | 200, table present in the raw server HTML | **yes**, primary FX |
| api.gold-api.com `/price/XAU` | 200, updated minutes before the call | **yes**, indicative gold |
| open.er-api.com | 200, EGP 54.2508 | **fallback only**, market rate, flagged |
| data-asg.goldprice.org | 200 but its payload was dated 1 Dec, 10 days stale | **dropped** |
| date.nager.at EG holidays | 200 but wrong for Egypt: 2026 missing Eid al-Fitr, Mawlid on 26 Aug instead of the official 27 Aug, 2027 missing both Eids | **dropped** |
| api.frankfurter.dev | timed out; also ECB currencies only, no EGP | **dropped** |
| Official Gazette fuel decrees | read through the 10 Dec press reports of decrees 2595/2597/2598 and 3945/3946 of 2026 | **yes**, curated fuel snapshot |

## Known limits

- Holidays cover 2026 and 2027 only. 2027 is an estimate until the Cabinet
  publishes it; refresh `HOLIDAYS[2027]` and set `confirmed: true` when it does.
- `sham el-nessim`, Eid dates and Mawlid move with the moon and with the Coptic
  calendar. The 2026 numbers are the announced ones; 2027 is converted, not
  announced.
- CBE publishes on working days, so on a Friday or a holiday `page_updated` is
  the last working day. That is the official behaviour, not a bug.
- The worker sends a browser user agent to CBE. If CBE ever blocks Cloudflare
  IPs, `/rates` degrades to the flagged market fallback instead of failing.
- No rate limiting in the worker: FluxA's router sits in front of it, and the
  free plan's 100k requests/day is the real ceiling.

## Layout

```
worker.js               the whole API (single file, no dependencies)
test.mjs                16 tests, upstreams stubbed
verify-live.mjs         runs the worker against the real sources, no deploy
smoke.mjs               post-deploy check against a live URL
fixtures/               trimmed copy of the CBE page used by the tests
examples/live-responses.json   real responses captured 2026-12-11
fluxa-listing.json      publish body for the FluxA router
docs/runbook-ar.md      Arabic runbook: deploy, publish, refresh
site/                   landing page: templates, captured responses, build, dist
SOURCES.md              source verification log
```
