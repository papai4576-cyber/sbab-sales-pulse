# SBAB Sales Pulse — project notes for Claude Code

## What this is
A single-page dashboard that tracks monthly D2C sales for Baidyanath (SBAB) and
its sub-brand Goodcare. It shows revenue/units/orders/AOV trends, month-to-month
comparisons, product seasonality, portfolio concentration, and FY targets.

Revenue figures are **taxable value (ex-tax), net of returns**. Brand and
category come from a built-in FG brand master; SKUs not in the master are
labelled "Unmapped/Other".

## How it works (important)
- `dashboard-template.html` is the dashboard source. It began as an interactive
  Claude artifact that read/wrote months to Claude's artifact database.
- `data/months/*.json` holds the real data — one file per month
  (`YYYY-MM.json`), currently Sep 2025 → Sep 2026 (13 months).
- `build.py` bakes every month in `data/months/` into the template and writes
  **`index.html`** — a fully standalone page with no Claude runtime, no login,
  and no database. That's the file you deploy or open.
- The brand master (SKU → name/brand/division map) lives inside the template as
  the `MASTER` object.

So the data lives in `data/months/`, NOT in the HTML. Edit the JSON, rebuild.

## Common tasks
- **Rebuild the dashboard:** `python3 build.py`
- **Preview locally:** `python3 -m http.server 8000` then open
  http://localhost:8000/index.html
- **Add a month:** create `data/months/2026-10.json` with the same shape as the
  others, then `python3 build.py`.
- **Deploy:** on Vercel (the AI endpoints in `api/` need it). `index.html` alone
  also works on any static host, minus the AI features.

## Month JSON shape
```json
{
  "label": "September 2026",
  "revenue": 1234567.89,       // NET revenue: taxable value, net of returns, before GST
  "grossRevenue": 1358024.68,  // GROSS revenue: total invoice value (incl. GST), net of returns.
                                // Optional -- null/absent for months saved before this field
                                // existed (everything before Sep 2026 at the time it was added).
  "units": 4321,
  "orders": 1800,
  "aov": 685.87,
  "note": null,            // optional free-text note for the month
  "products": [
    {"code": 1011312304500020, "name": "ABHAYARISTHA 450 ML (PET)",
     "brand": "Baidyanath", "division": "ASAV ARISHTA",
     "units": 19, "revenue": 3211.34, "grossRevenue": 3532.47}
  ]
}
```

**Gross vs net revenue:** the Shopify export's "Sale format"/"Return format" sheets have
both a "Taxable Value" column (ex-GST) and a "Total Invoice Value" column (incl. GST).
`revenue` (and each product's `revenue`) is Taxable Value, net of returns -- this is the
dashboard's primary, long-standing figure. `grossRevenue` is Total Invoice Value, net of
returns -- what customers actually paid including GST. `parseWorkbook()` in
`dashboard-template.html` computes both from the same rows, so any month uploaded through
the dashboard gets `grossRevenue` automatically. All 13 months currently in `data/months/`
(Sep 2025 - Sep 2026) have it, backfilled from the original Shopify export workbooks. If a
future month is ever added without a `grossRevenue` (e.g. entered by hand), the UI falls
back to a note instead of a number for that month rather than guessing.

## Not yet built (ask if you want it)
- A Python parser that turns a raw Shopify export workbook (the one with
  "Sale format" / "Return Format" sheets) into a `data/months/YYYY-MM.json`
  file, so new months can be added without the browser. The parsing logic
  currently lives in `parseWorkbook()` inside `dashboard-template.html`.
- The "Marketing" tab is a placeholder (no Meta/Google Ads data wired in yet).

## Privacy note
`index.html` contains internal SKU-level revenue. If you host it publicly
(Netlify/GitHub Pages free tiers are public), anyone with the link can read it.

## Saved months (database)
- Months uploaded in the dashboard are saved to a **private Vercel Blob store**
  (`sbab-months`, files `months/YYYY-MM.json`) via `POST /api/months`, and load for
  everyone on page open (`GET /api/months`). `data/months/*.json` is the committed
  seed; a saved month with the same key overrides the seed.
- Saving needs the `UPLOAD_PASSWORD` env var in Vercel; the dashboard prompts for it
  (kept in sessionStorage). With it unset, saving is disabled (fails closed).
- `BLOB_READ_WRITE_TOKEN` is set by the Blob integration. Local dev: `vercel env pull`
  writes `.env.local` (git-ignored).
- To make an uploaded month permanent in git too, copy it into `data/months/`.

## AI endpoints (api/)
- `/api/chat` takes `{question}`, `/api/insights` takes `{monthKey}`. Month data is
  read server-side (seed files + saved Blob months), so the browser sends no data.
- Per-IP in-memory rate limit (`api/_lib/ratelimit.js`, best-effort). For a hard
  limit add a Vercel Firewall rate-limit rule.
- OpenRouter fallback chain has a 45s total budget (`api/_lib/openrouter.js`);
  upstream errors are logged server-side, not returned to the browser.
- Needs `OPENROUTER_API_KEY` in Vercel env vars.
