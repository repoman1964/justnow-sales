# JUSTNOW sales

Everything that happens before a sale, kept apart from the product (`repoman1964/justnow-widget`) on purpose (Jose, 2026-12-14):

- **The JUSTNOW prospecting tool** (`prospect/`) finds who gets a preview. We want a local service business that is busy and spending money, with a good website that doesn't show its recent, local work.
- **The preview** (`preview/`) shows that business its own homepage with JUSTNOW on it: a desktop screenshot plus a small page with a demo button and a buy button.

Nothing here writes to the product: no customer record, no upload. The product repo takes over after a sale.

## Run

```
npm install
cp .env.example .env        # TREG_TOKEN (treg team token); ANTHROPIC_API_KEY or `ant auth login` for the photo check
npm test                    # no network

npx playwright-core install chromium   # once, for the preview (or set PLAYWRIGHT_CHROMIUM)

node prospect/pull.mjs --trade pressure-washing                 # Google Maps listings across metro Atlanta -> work/<trade>-<date>/candidates.json
node prospect/score.mjs --limit 100 [--exclude sent.csv]        # -> work/<trade>-<date>/prospects.csv, best first

node preview/prepare.mjs --place <place_id>                     # from a row's `preview` column -> work/<slug>/widget.json
node preview/brand.mjs --slug <slug>                            # their colors and fonts -> work/<slug>/brand.json
node preview/mockup.mjs --slug <slug>                           # -> work/<slug>/mockup/desktop.jpg and work/<slug>/preview/
```

Look at every mockup before it goes out. Roughly 1 in 4 needs a tweak: `--cut <px>` moves the cut point, `--stitch` shoots the widget separately, and `--no-gallery` ignores a gallery it took by mistake.

For a first try, keep it small: `--cities Decatur` on `pull`, then `--limit 20` on `score`.

### `pull` flags
- `--trade`: one of the trades in `prospect/signals.mjs` (pressure-washing, painting, cabinet-refinishing, roofing, fencing, landscaping, hardscaping, concrete, remodeling), or any name together with `--keyword "<maps search>"`.
- `--cities Atlanta,Decatur`: search only these cities (default: all 39 in `data/atlanta-areas.json`).

Hardscaping (patios, pavers, retaining walls, walkways, fire pits, outdoor kitchens) runs five Maps searches per city and keeps only listings whose name or Google categories show stone, paver or wall work; lawn-care-only outfits are ruled out (`TRADE_FIT` in `prospect/signals.mjs`).

### `score` flags
- `--exclude <file>`: skip any place_id or domain in that file (for example, a CSV of previews already sent).
- `--limit N`: score only the N busiest businesses.
- `--no-reviews`, `--no-ads`, `--no-meta`: skip those lookups.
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

**Points (100):** ad spend matters most, and an unclear gallery never holds back a business that's spending on ads.
- **Ad spend: 50.** Google ads in the last 90 days and active Facebook or Instagram ads count the same: either one gets 35, and both get 50.
- **Gallery: 25.** It only adds points.
  - No gallery at all gets 25.
  - A weak, stale, stock, undated or unread gallery, or one that names no local towns, gets 15.
  - A gallery that clearly shows recent real work gets 0: dated in the last 90 days, local and not stock, or Claude's photo check says so.
- **Other good signs: 25.** A Jobber or Housecall booking button on a site they own gets 12, Facebook or Instagram links 8, and 5 or more Google reviews in the last 60 days 5.
- Site age and design aren't scored.

**Tiers:** A is 60 or more, B is 40 or more, and everything else is C. A business running Google and Facebook ads (50) reaches A with any gallery that isn't clearly current, a booking button, or social links plus strong reviews.

**How the gallery's freshness is judged.** The tool takes the newest of these dates:
- Dates written on the gallery page.
- Each photo's own date (`prospect/photos.mjs`), checked in this order:
  1. The WordPress upload folder in the photo's address (`/uploads/2021/05/`).
  2. The camera date stored in the file.
  3. The Wayback Machine's first capture of the photo. This only runs when a site has no WordPress dates, at about one lookup a second.

A photo with no date counts as unknown, not stale.

**Claude photo check** (`prospect/vision.mjs`, Sonnet 5.5): Claude looks at up to 6 photos from each top prospect's gallery.
- If it says the gallery already shows recent real work, the gallery gets 0.
- If it says the photos look old or stock, a recently dated gallery still gets 15.

**Data provider:** every paid lookup goes through [treg](https://treg.to) (`prospect/treg.mjs`), on one prepaid balance and one `TREG_TOKEN`. Maps listings, the preview's place lookup and Google reviews come from Litescrape, Google ads from ScrapeCreators (Ads Transparency Center), Facebook/Instagram ads from treg's routed Ad Library tool. Litescrape's Maps rows have no Google photo count, so photos aren't scored.

**Facebook and Instagram ads:** Meta's own API doesn't cover US commercial ads, so `score` counts each business's active ads through treg's Ad Library tool (`treg.meta-ads.library.advertiser`, by website domain) into the `meta_ads_active` column. They count the same as Google ads.

**Facebook and Instagram pages:** the `facebook_url` and `instagram_url` columns hold the business's own page, taken from the links on its homepage (share buttons and single posts are skipped), for outreach by DM. They're empty when the site doesn't link one.

**Checked by hand while you build the preview:**
- Meta ads, when `meta_ads_active` is empty (the `meta_ads_check` link).
- A reverse image search, using the Google Lens link in each row.

## Cost and time

These are estimates and haven't been measured yet. For every 100 businesses that pass the free checks:
- treg costs about $0.33: reviews $0.015, Google ads $0.19 (charged even when there are none), Facebook ads $0.12. The Maps pull is about $0.00075 per city and keyword.
- The Claude check on the top 20 costs about $0.40.
- A full run takes about 10 minutes, mostly the Wayback Machine.

Lookups are cached in `work/cache/` for 14 days, so a rerun after a tweak is free.

## The preview

1. **`preview/prepare.mjs --place <place_id>`** takes the prospect's row from the newest scored run, so it costs nothing. It writes `work/<slug>/widget.json` with the business, trade, site, phone, the trade's services, and the 6 nearest areas.
2. **`preview/brand.mjs`** reads their homepage's colors, fonts and button shape. This is a copy of the product's `widget/brand.mjs`, which the product keeps using too.
3. **`preview/mockup.mjs`** opens their homepage in a headless browser and adds the widget to that local copy only, then takes one tall desktop shot.
   - If they already have a gallery, JUSTNOW takes its place. Otherwise it goes right below the hero.
   - The cards are the trade's sample jobs from `niches/<trade>/example/`, each labelled "Sample".
   - The widget is drawn with `vendor/widget-client.js`, a copy of the product's browser code. See `vendor/README.md`.
4. It writes `work/<slug>/preview/index.html` and `preview.jpg`.
   - The page is noindex, and has a "See the JUSTNOW demo" button (`JUSTNOW_DEMO_URL`, one shared demo) and an "Add it to my site" button (`STRIPE_WIDGET_LINK`).
   - Nothing is uploaded. Send the shot, or host the folder, by hand.

Which trades can get a preview: a trade needs a folder in `niches/` with `starter-pack.json` (its services) and `example/jobs.json` plus real photos in `images/`. As of 2026-12-19 that's only pressure-washing. Hardscaping has its services and an empty photo slot (`niches/hardscaping/example/README.md` lists the 4 jobs it needs). House cleaning was dropped as a trade on 2026-12-14 (low ticket, not visual). Each prospect row's `preview` column gives the command, or says what's missing.

## Files

| Path | What |
|---|---|
| `prospect/pull.mjs` | Google Maps listings per trade across the metro (treg / Litescrape) |
| `prospect/score.mjs` | Pass/fail checks, lookups, scoring, CSV |
| `prospect/site.mjs` | Reads a homepage and a gallery page |
| `prospect/photos.mjs` | Photo dates: WordPress path, camera date, Wayback first capture |
| `prospect/vision.mjs` | Claude's photo check |
| `prospect/treg.mjs` | Every paid lookup through treg: Maps, place lookup, reviews, Google ads, Facebook ads |
| `prospect/signals.mjs` | The lists: trades, franchises, competitor tools, builders, field software, JUSTNOW niches |
| `data/atlanta-areas.json` | Metro Atlanta cities and neighborhoods (copied from the widget repo) |
| `preview/prepare.mjs` | A prospect's widget.json, from its scored row |
| `preview/brand.mjs` | Their brand: colors, fonts, radius, logo |
| `preview/mockup.mjs` | The screenshot and the preview page |
| `preview/config.mjs` | widget.json + brand.json -> the widget's config |
| `vendor/widget-client.js` | The product's widget code, copied |
| `niches/` | Per trade: services, sample jobs and photos |
