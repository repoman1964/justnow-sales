# JUSTNOW prospecting tool

This tool picks who gets a JUSTNOW preview. We want a local service business that is busy and spending money, with a good website that doesn't show its recent, local work.

It was split out of the `justnow-widget` repo on 2026-12-14. The widget repo still makes the previews, and this repo hands each prospect over to it (see [Hand-off](#hand-off-into-justnow) below).

## Run

```
npm install
cp .env.example .env        # DataForSEO login; ANTHROPIC_API_KEY or `ant auth login` for the photo check
npm test                    # no network

node src/pull.mjs --trade pressure-washing                 # Google Maps listings across metro Atlanta -> work/<trade>-<date>/candidates.json
node src/score.mjs --limit 100 [--exclude sent.csv]        # -> work/<trade>-<date>/prospects.csv, best first
```

For a first try, keep it small: `--cities Decatur` on `pull`, then `--limit 20` on `score`.

### `pull` flags
- `--trade`: one of the trades in `src/signals.mjs` (pressure-washing, painting, cabinet-refinishing, roofing, fencing, landscaping, hardscaping, concrete, remodeling), or any name together with `--keyword "<maps search>"`.
- `--cities Atlanta,Decatur`: search only these cities (default: all 39 in `data/atlanta-areas.json`).

Hardscaping (patios, pavers, retaining walls, walkways, fire pits, outdoor kitchens) runs five Maps searches per city and keeps only listings whose name or Google categories show stone, paver or wall work; lawn-care-only outfits are ruled out (`TRADE_FIT` in `src/signals.mjs`).

### `score` flags
- `--exclude <file>`: skip any place_id or domain in that file (for example, a CSV of previews already sent).
- `--limit N`: score only the N busiest businesses.
- `--no-reviews`, `--no-ads`: skip those lookups.
- `--no-wayback`: skip the Wayback Machine photo dates, which are the slowest step.
- `--vision N`: Claude checks the gallery photos of the top N (default 20, `0` turns it off).

## Scoring

**Pass/fail.** A business is ruled out if any of these fail:
- It has its own website.
- It has 15 or more Google reviews, with a rating of 4.3 or higher.
- It got 2 or more reviews in the last 60 days, and at least one in the last 6 months.
- It isn't a franchise or chain location.
- Its site doesn't already use Nearby Now, Jobsite Pins, DataPins or RealWork.
- Its site isn't built on Jobber, Housecall Pro or another builder that blocks custom code.
- Its site loads without a bot check.

**Points (100):**
- **Gallery: 50.**
  - A stale gallery (nothing dated in the last 90 days) gets 30.
  - It gets 10 more for stock photos, and 10 more if it names no local towns.
  - No gallery at all gets 25.
  - A fresh, local gallery gets 0.
- **Google ads in the last 90 days: 30.**
- **Site and reach: 20.** A modern site gets 8, an old copyright year 4, Facebook or Instagram links 4, and 20 or more Google photos 4.
- **Bonus: 5** for a Jobber or Housecall booking button on a site they own ("pays for software").

**Tiers:** A is 70 or more, B is 50 or more, and everything else is C.

**How the gallery's freshness is judged.** The tool takes the newest of these dates:
- Dates written on the gallery page.
- Each photo's own date (`src/photos.mjs`), checked in this order:
  1. The WordPress upload folder in the photo's address (`/uploads/2021/05/`).
  2. The camera date stored in the file.
  3. The Wayback Machine's first capture of the photo. This only runs when a site has no WordPress dates, at about one lookup a second.

A photo with no date counts as unknown, not stale.

**Claude photo check** (`src/vision.mjs`, Sonnet 5.5): Claude looks at up to 6 photos from each top prospect's gallery.
- If it says the photos look like stock, the gallery gets 10 more points.
- If it says the gallery already shows recent real work, the gallery is capped at 10 points.

**Checked by hand while you build the preview:**
- Meta ads (Meta's API doesn't cover US commercial ads).
- A reverse image search, using the Google Lens link in each row.

## Cost and time

These are estimates and haven't been measured yet. For every 100 businesses that pass the free checks:
- DataForSEO costs about $0.35 (reviews and Google ads), plus about $0.002 per city for the Maps pull.
- The Claude check on the top 20 costs about $0.40.
- A full run takes about 15 to 20 minutes, mostly waiting on Google reviews and the Wayback Machine.

Lookups are cached in `work/cache/` for 14 days, so a rerun after a tweak is free.

## Hand-off into JUSTNOW

Each tier A/B row in `prospects.csv` has a `justnow_setup` column with the command that starts that prospect's preview in the `justnow-widget` repo:

```
node widget/setup.mjs --place <place_id> --url <their site> --niche <trade>
```

Then run `brand.mjs`, `publish.mjs`, `ops/owner-link.mjs` and `mockup.mjs` there, as its README says.

The trades the widget repo has a niche for are listed in `JUSTNOW_NICHES` in `src/signals.mjs`. As of 2026-12-14 that's only pressure-washing. House cleaning was dropped as a trade on 2026-12-14 (low ticket, not visual). Other trades can be pulled and scored, but they can't get a preview until the widget repo has a niche for them.

## Files

| Path | What |
|---|---|
| `src/pull.mjs` | Google Maps listings per trade across the metro (DataForSEO) |
| `src/score.mjs` | Pass/fail checks, lookups, scoring, CSV |
| `src/site.mjs` | Reads a homepage and a gallery page |
| `src/photos.mjs` | Photo dates: WordPress path, camera date, Wayback first capture |
| `src/vision.mjs` | Claude's photo check |
| `src/dfs.mjs` | DataForSEO calls (Maps, reviews, Google ads) |
| `src/signals.mjs` | The lists: trades, franchises, competitor tools, builders, field software, JUSTNOW niches |
| `data/atlanta-areas.json` | Metro Atlanta cities and neighborhoods (copied from the widget repo) |
