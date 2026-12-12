# Landing page

The public page for the API in `../worker.js`.

- Arabic: <https://egypt-data-api.pages.dev/>
- English: <https://egypt-data-api.pages.dev/en/>

Deployed as its own Cloudflare Pages project (`egypt-data-api`, direct upload,
no Git connection). The deployed files are exactly what `dist/` holds.

## Rebuild

```bash
node build.mjs   # fills the templates, writes dist/
```

Then upload `dist/` to the `egypt-data-api` Pages project. No dependencies, no
package manager, no build tooling: `build.mjs` uses `node:fs` and `node:path`
only.

## Layout

| Path | What it is |
| --- | --- |
| `templates/` | The two pages with `{{EX_*}}` placeholders for the example responses |
| `captured/` | Real responses captured on 2026-12-12, the source of those examples |
| `static/` | `styles.css`, `app.js`, `favicon.svg`, `_headers` |
| `dist/` | The built site, and what gets deployed |
| `build.mjs` | Templates + captured + static to `dist/` |

## How the page stays honest

- Every endpoint card re-fetches its own route from the visitor's browser on
  page load and replaces the saved example in place, so the JSON on the page is
  the live response, with its own `updated_at`. If the fetch fails the card
  keeps the saved example and says it is the saved one.
- The header status pill and the live panel make the same real calls; nothing
  on the page reports a state it did not observe.
- The sources table and the limits section restate `../SOURCES.md` and the
  "Known limits" section of `../README.md`. Change them there first.
- No prices on the page while the FluxA listing is a draft.

When a response shape changes, recapture `captured/*.json` from the live
worker, rebuild, and redeploy.

## Security headers

`static/_headers` is uploaded with `dist/` and sets a content security policy,
`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and the cache
rules for `styles.css`, `app.js` and the static files. `build.mjs` copies it into
`dist/` with the other assets, so a rebuild does not drop it. The live page
serves those headers: check with `curl -sI https://egypt-data-api.pages.dev/`.
