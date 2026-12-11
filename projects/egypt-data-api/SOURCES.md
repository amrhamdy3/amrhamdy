# Source verification log

All checks were run on **2026-12-11** from this machine, before the source was
wired into `worker.js`. Anything that did not resolve cleanly was dropped and
is listed at the bottom with the reason.

## Used

### 1. Presidency of Egypt - official holidays 2026

- URL: `https://www.presidency.eg/ar/مصر/العطلات-الرسمية/` (percent-encoded in code)
- Result: 200, full page, 13 holiday entries with Arabic dates and names.
- Entries: 7 Jan, 29 Jan, 19-23 Mar (Eid al-Fitr), 13 Apr, 25 Apr, 7 May,
  26 May (Arafat), 27-31 May (Eid al-Adha), 18 Jun, 2 Jul, 23 Jul, 27 Aug,
  6 Oct.
- Two details that differ from most third-party lists and were taken from this
  page: Labour Day is **7 May** in 2026 (not 1 May), and Mawlid is **27
  August** (not 26 August).
- Wired as the 2026 dataset, `confirmed: true`, `official: true`.

### 2. Central Bank of Egypt - exchange rates (primary FX)

- URL: `https://www.cbe.org.eg/en/economic-research/statistics/exchange-rates`
- Result: 200, page dated 10 Dec 2026, nine currencies with Buy and Sell.
- Key check beyond "it loads": the table is **server-rendered**. A raw
  `fetch()` of the URL (no JavaScript execution) returned 120,795 characters of
  HTML containing `<table class="table-comp layout-auto">` and the USD row at
  byte 90,489. So a Worker can parse it without a headless browser.
- Also verified in-process: `node verify-live.mjs` fetched it from this machine
  with the worker's own code path and produced `official=true`,
  `page_updated="10 Dec 2026"`, USD buy 54.1996 / sell 54.2996.
- Wired as primary. Cached 30 minutes at the edge.

### 3. gold-api.com - international spot (indicative gold)

- URL: `https://api.gold-api.com/price/XAU`
- Result: 200, `price` 3720.58 USD/oz, `updatedAt` 2026-12-11T14:00:24Z, i.e.
  minutes old at the time of the call.
- Wired as indicative gold only: spot is converted to EGP per gram at the CBE
  mid rate for karats 24/22/21/18, and the response says it is not a local
  market quote.

### 4. open.er-api.com - market FX (fallback only)

- URL: `https://open.er-api.com/v6/latest/USD`
- Result: 200, base USD, EGP 54.250799, updated 2026-12-11 00:02 UTC.
- Not used as a primary: it is a commercial aggregator, not the central bank.
  Wired only as the fallback when CBE fails, and then `official: false` plus a
  warning is returned so a buyer can tell the difference.

### 5. Official Gazette fuel decision

- The automatic pricing committee's decision took effect at midnight on
  **9 December 2026**. It was published in the Official Gazette as decrees
  2595/2026, 2597/2026, 2598/2026 (petroleum products) and 3945/2026,
  3946/2026 (LPG cylinders), and reported the next day:
  - `https://www.youm7.com/story/2026/12/10/.../7650164` (10 Dec 2026, lists
    every product and the effective time)
  - `https://www.almasryalyoum.com/news/details/4434928` (11 Dec 2026,
    independent confirmation of the four fuel prices)
- Prices recorded: 95 = 26.50, 92 = 24.50, 80 = 22.75, diesel = 22.50 EGP/litre;
  LPG 12.5 kg = 300, LPG 25 kg = 600 EGP/cylinder; CNG = 15.50 EGP/m3.
- There is no machine-readable official feed, so this is a curated snapshot
  with `effective_date`, `age_days` and the gazette references in `source`.

### 6. api.aladhan.com - Hijri conversion (for the 2027 estimates)

- URLs: `https://api.aladhan.com/v1/hToG/01-10-1448` etc.
- Result: 200 for all four conversions used. Gave 1 Shawwal 1448 = 9 Mar 2027,
  10 Dhu al-Hijjah 1448 = 16 May 2027, 1 Muharram 1449 = 6 Jun 2027,
  12 Rabi al-Awwal 1449 = 14 Aug 2027.
- Used only to place the 2027 lunar holidays, each marked `status: "estimated"`.

## Dropped

### data-asg.goldprice.org/dbXRates/EGP

Returns 200 with a well-formed payload, but the payload was dated
**1 December 2026** on 11 December 2026: ten days stale while presenting itself
as a live quote. A gold number that silently lags ten days is worse than no
gold number, so it was not wired.

### date.nager.at/api/v3/PublicHolidays/{year}/EG

Returns 200 and looks authoritative, but its Egyptian data is wrong:

- 2026 is missing **Eid al-Fitr** entirely (official: 19-23 March).
- 2026 puts the Prophet's birthday on 26 August; the official list says 27.
- 2027 is missing both Eid al-Fitr and Eid al-Adha.

Using it would have meant shipping a holidays API that misses Eid. Dropped; the
2026 dataset comes from the Presidency instead.

### api.frankfurter.dev

Timed out on fetch, and it serves ECB reference currencies only, which do not
include EGP. Dropped.

## How to re-verify

```bash
node verify-live.mjs    # hits the real sources through the worker code
```

Re-run it before a deploy, and after any change to a source. If a source starts
failing, the endpoint degrades with a `warnings` entry rather than returning
wrong numbers silently.
