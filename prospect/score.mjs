// The JUSTNOW prospecting tool, step 2: rule out the wrong businesses, enrich the rest (homepage, gallery page, newest Google reviews,
// Google ads) and score them out of 100, so each morning's ~16 previews go to the best fits. We want a business that is
// clearly busy and spending, whose website does not show its recent, local work. Weights set by Jose 2026-12-19: ad spend
// matters most, and an unclear gallery never holds back a business that is spending on ads.
//
// Pass/fail (no score): own website, 15+ Google reviews, rating 4.3+, review velocity (2+ reviews in the last 60 days),
// not a franchise or chain location, no tool already showing jobs (Nearby Now etc.), not built on Jobber, Housecall Pro or
// another builder that blocks custom code, site loads without a bot check.
// Points (100): ad spend 50 (Google ads in the last 90 days or active Facebook/Instagram ads 35, both 50) · gallery 25 (no gallery
// 25; a weak, stale, stock, non-local, undated or unread gallery 15; one that clearly shows recent real work 0) · other
// good signs 25 (Jobber/Housecall-style booking embed on a site they own 12, Facebook/Instagram links 8, 5+ Google
// reviews in the last 60 days 5). Site age and design are not scored. Tier A >= 60, B >= 40, else C.
// Meta ads: Meta's own API has no US commercial ads, so each business's active Facebook/Instagram ads are counted through
// treg's Ad Library tool (treg.mjs, about $0.0012 each) into meta_ads_active. Each row also carries an Ad Library link.
// Every paid lookup (reviews, Google ads, Meta ads) goes through treg (treg.mjs) and needs TREG_TOKEN in .env.
//
// Gallery freshness comes from dates written on the gallery page and the photos' own dates (photos.mjs: WordPress upload
// paths, camera dates, Wayback first capture), then Claude looks at the top prospects' photos (vision.mjs). Each row also
// carries a Google Lens link on the first gallery photo, for a by-hand reverse image search before a preview goes out.
//
// Writes {in}/prospects.csv (open in Google Sheets; best first) and {in}/scored.json. Lookups are cached for 14 days in
// work/cache/, so a rerun after a tweak costs nothing. Per 100 businesses that pass the free checks: about $0.33 treg
// (reviews $0.015, Google ads $0.19, Meta ads $0.12) plus about $0.40 Claude (top 20), and about 10 minutes, mostly the
// Wayback Machine.
//
// Usage: node prospect/score.mjs [--in work/pressure-washing-2026-12-14] [--limit 200] [--exclude sent.csv]
//          [--no-reviews] [--no-ads] [--no-meta] [--no-wayback] [--vision 20]
//   --no-meta     skip the Meta ads count
//   --no-wayback  skip Wayback Machine photo dates (the slowest step, about 1 s a photo)
//   --vision N    Claude checks the gallery photos of the top N (default 20, 0 = off; about $0.02 each)
//   --exclude  a file with place_ids or domains already contacted (any text: CSV, one per line); those are skipped
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AREA_FACTS, NICHES, WORK, cliArgs, loadEnv, readJson, writeJson } from '../lib.mjs';
import { adsFor, hasTreg, metaAdsFor, reviewsFor } from './treg.mjs';
import { FRANCHISES, NOT_OWN_SITE, TRADE_FIT } from './signals.mjs';
import { photoDates } from './photos.mjs';
import { analyzeGallery, analyzeSite, fetchSite } from './site.mjs';
import { checkPhotos } from './vision.mjs';

const DAY = 86_400_000;
export const MIN_REVIEWS = 15;
export const MIN_RATING = 4.3;
/** Review velocity is pass/fail: at least this many Google reviews in the last 60 days. */
export const MIN_REVIEWS_60D = 2;
/** Google reviews in the last 60 days that count as strong recent reviews (+5). */
export const STRONG_REVIEWS_60D = 5;

/** "www.Acme.com" -> "acme.com"; null when the listing has no site or it is not the business's own (Facebook, Yelp...). */
export function ownDomain(c) {
  let host = c.domain;
  if (!host && c.url) { try { host = new URL(c.url).hostname; } catch { return null; } }
  if (!host) return null;
  host = host.toLowerCase().replace(/^www\./, '');
  return NOT_OWN_SITE.test(`.${host}`) ? null : host;
}

const FRANCHISE_RES = FRANCHISES.map((f) => new RegExp(`(^|[^a-z])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i'));
export const isFranchise = (name) => FRANCHISE_RES.some((re) => re.test(name ?? ''));

/**
 * The rule-outs we can apply before spending anything: returns a reason or null. `sharedDomains` counts listings per domain
 * in the run; three or more listings on one domain is a chain, and a listing that points at a sub-page (/locations/x) is a
 * location page on a brand site.
 */
export function cheapRuleOut(c, sharedDomains = {}) {
  const domain = ownDomain(c);
  if (!domain) return 'no website of its own';
  if ((c.votes ?? 0) < MIN_REVIEWS) return `only ${c.votes ?? 0} Google reviews`;
  if (c.rating != null && c.rating < MIN_RATING) return `rating ${c.rating} (under ${MIN_RATING})`;
  if (isFranchise(c.name)) return 'franchise';
  const fit = TRADE_FIT[c.trade];
  if (fit) {
    const cats = c.categories?.length ? c.categories : [c.category].filter(Boolean);
    if (!fit.keep.test(c.name ?? '') && !cats.some((x) => fit.keep.test(x))) {
      return cats.length && cats.every((x) => fit.lawnOnly.test(x.trim())) ? 'lawn care only' : `not ${c.trade} (${cats.join(', ') || 'no category'})`;
    }
  }
  if ((sharedDomains[domain] ?? 0) >= 3) return `chain (${sharedDomains[domain]} listings share ${domain})`;
  try {
    const path = new URL(c.url).pathname.replace(/\/+$/, '');
    if (/\/(locations?|areas?|service-areas?|branches|offices?)\//i.test(`${path}/`) && path.split('/').length > 2) return 'location page on a brand site';
  } catch { /* no url: domain only */ }
  return null;
}

/** From the newest reviews: how many in the last 60 days, days since the newest, share with an owner reply. */
export function reviewStats(items, today = new Date()) {
  const dated = (items ?? []).map((r) => ({ t: Date.parse(String(r.timestamp ?? '').replace(' +00:00', 'Z').replace(' ', 'T')), reply: Boolean(r.owner_answer) }))
    .filter((r) => !Number.isNaN(r.t));
  if (!dated.length) return { last60: 0, newestDays: null, replyShare: 0, sample: 0 };
  return {
    last60: dated.filter((r) => today.getTime() - r.t <= 60 * DAY).length,
    newestDays: Math.floor((today.getTime() - Math.max(...dated.map((r) => r.t))) / DAY),
    replyShare: dated.filter((r) => r.reply).length / dated.length,
    sample: dated.length,
  };
}

/**
 * Score one enriched prospect. `site` from analyzeSite, `rev` from reviewStats (null when not fetched), `ads` from adsFor
 * (null when not fetched), `gallery` from analyzeGallery on the gallery page plus `photoNewest`/`photoSource` from photos.mjs
 * (null when there is none or it did not load), `vision` from vision.mjs checkPhotos (null when not run). `c.meta` is
 * metaAdsFor's answer (null or absent when not fetched).
 * Returns { ruledOut } or { score, tier, parts, why }.
 */
export function scoreProspect(c, site, rev, ads, gallery = null, vision = null, today = new Date()) {
  const gate = ruleOutAfterLookup(site, rev);
  if (gate) return { ruledOut: gate };

  const parts = {};
  const why = [];

  // Ad spend (50): Google ads in the last 90 days or active Facebook/Instagram ads (c.meta from metaAdsFor) count the
  // same, 35 for either; both 50.
  const google = ads?.count > 0;
  const meta = c.meta?.count > 0;
  parts.ads = google && meta ? 50 : google || meta ? 35 : 0;
  if (google) why.push('running Google ads');
  else if (!ads) why.push('Google ads not checked');
  if (meta) why.push('running Facebook/Instagram ads');
  else if (!c.meta) why.push('Facebook ads not checked');

  // The gallery (25): only adds. 0 only when it clearly shows recent, local, real work.
  if (!site.gallery) {
    parts.gallery = 25;
    why.push(site.stockPhotos ? 'no gallery, stock photos' : 'no gallery');
  } else if (!gallery) {
    parts.gallery = 15;
    why.push('has a gallery (not read: check it)');
  } else {
    // Freshness: the newest of a date written on the page and the photos' own dates (upload path, camera, first archived).
    const fresh = newer(gallery.newestDate, gallery.photoNewest);
    const stale = fresh && today.getTime() - Date.parse(fresh) > 90 * DAY;
    const stock = gallery.stockPhotos > 0 || vision?.looksStock;
    const recent = vision?.showsRecentRealWork || (fresh && !stale && !stock && gallery.localMentions > 0 && !vision?.looksOld);
    parts.gallery = recent ? 0 : 15;
    const bits = [];
    if (stale) bits.push(`newest ${fresh.slice(0, 7)}${gallery.photoNewest === fresh && gallery.photoSource ? ` (${gallery.photoSource} date)` : ''}`);
    if (!fresh) bits.push('no dates found');
    if (stock) bits.push('stock photos');
    if (!gallery.localMentions) bits.push('no towns named');
    why.push(recent ? 'gallery shows recent real work' : `gallery: ${bits.join(', ') || 'weak'}`);
  }
  if (vision) why.push(`photo check: ${vision.note}`);

  // Other good signs (25): pays for software (a booking embed on a site they own; Jobber/Housecall-built sites were ruled
  // out above) 12, social links 8, strong recent reviews 5.
  parts.software = site.fieldSoftware.length ? 12 : 0;
  if (parts.software) why.push(`${site.fieldSoftware.join(', ')} booking embed`);
  parts.social = site.facebook || site.instagram ? 8 : 0;
  if (parts.social) why.push([site.facebook && 'Facebook', site.instagram && 'Instagram'].filter(Boolean).join(' and ') + ' linked');
  parts.reviews = (rev?.last60 ?? 0) >= STRONG_REVIEWS_60D ? 5 : 0;
  if (rev) why.push(`${rev.last60} reviews in 60 days`);
  else why.push('reviews not checked');
  if (site.customCode === 'check') why.push(`check ${site.builder} plan allows custom code`);

  const score = Math.min(100, Object.values(parts).reduce((x, y) => x + y, 0));
  return { score, tier: score >= 60 ? 'A' : score >= 40 ? 'B' : 'C', parts, why: why.join('; ') };
}

const newer = (a, b) => (!a ? b ?? null : !b ? a : a > b ? a : b);

/** The pass/fail checks that need the homepage and reviews: a reason, or null. */
export function ruleOutAfterLookup(site, rev) {
  if (!site) return 'site did not load';
  if (site.blocked) return 'site is behind a bot check (do by hand)';
  if (site.competitors.length) return `already uses ${site.competitors.join(', ')}`;
  if (site.customCode === 'no') return `built on ${site.builder} (no custom code)`;
  if (rev && rev.newestDays != null && rev.newestDays > 180) return `no Google review in ${rev.newestDays} days`;
  if (rev && rev.last60 < MIN_REVIEWS_60D) return `${rev.last60} reviews in 60 days (needs ${MIN_REVIEWS_60D})`;
  return null;
}

// ---- output -------------------------------------------------------------------------------------------------------------

export const COLUMNS = ['tier', 'score', 'name', 'trade', 'city', 'why', 'website', 'phone', 'rating', 'reviews', 'reviews_60d',
  'google_ads_90d', 'meta_ads_active', 'facebook_url', 'instagram_url', 'builder', 'copyright', 'gallery', 'gallery_newest', 'photo_check', 'gallery_url', 'reverse_search', 'maps', 'google_ads_check', 'meta_ads_check', 'place_id', 'preview', 'ruled_out'];

/**
 * The next step for a tier A/B prospect: the preview command, when niches/{trade} has its example photos (the mockup
 * refuses a niche without them); otherwise what is missing.
 */
export function previewCommand(p, niches = NICHES) {
  const n = niches[p.trade];
  if (!n) return `no preview niche for "${p.trade}" yet`;
  if (!existsSync(n.example)) return `niches/${p.trade} needs example photos first`;
  return `node preview/prepare.mjs --place ${p.place_id}`;
}

/** One CSV row's values for a scored prospect. */
export function row(p) {
  const d = ownDomain(p);
  const enc = encodeURIComponent;
  return {
    tier: p.result.tier ?? '', score: p.result.score ?? '', name: p.name, trade: p.trade, city: p.city ?? '', why: p.result.why ?? '',
    website: p.url ?? (d ? `https://${d}` : ''), phone: p.phone ?? '', rating: p.rating ?? '', reviews: p.votes ?? '',
    reviews_60d: p.rev?.last60 ?? '', google_ads_90d: p.ads ? p.ads.count : '', meta_ads_active: p.meta ? p.meta.count : '',
    facebook_url: p.site?.facebookUrl ?? '', instagram_url: p.site?.instagramUrl ?? '', builder: p.site?.builder ?? '',
    copyright: p.site?.copyrightYear ?? '', gallery: p.site ? (p.site.gallery ? 'yes' : 'no') : '',
    gallery_newest: [p.gallery?.newestDate, p.gallery?.photoNewest].filter(Boolean).sort().at(-1) ?? '',
    photo_check: p.vision ? p.vision.note : '', gallery_url: p.site?.galleryUrl ?? '',
    // Reverse image search is a by-hand confirm before sending: Google Lens on the gallery's first photo.
    reverse_search: p.gallery?.photoUrls?.[0] ? `https://lens.google.com/uploadbyurl?url=${enc(p.gallery.photoUrls[0])}` : '',
    maps: `https://www.google.com/maps/place/?q=place_id:${p.place_id}`,
    google_ads_check: d ? `https://adstransparency.google.com/?region=US&domain=${enc(d)}` : '',
    meta_ads_check: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&search_type=keyword_unordered&q=${enc(p.name)}`,
    place_id: p.place_id, preview: p.result.tier ? previewCommand(p) : '', ruled_out: p.result.ruledOut ?? '',
  };
}

const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** Scored prospects first (best first), then the ruled-out ones with their reason. */
export function toCsv(prospects) {
  const sorted = [...prospects].sort((a, b) => (b.result.score ?? -1) - (a.result.score ?? -1) || (b.votes ?? 0) - (a.votes ?? 0));
  return [COLUMNS.join(','), ...sorted.map((p) => { const r = row(p); return COLUMNS.map((k) => cell(r[k])).join(','); })].join('\n') + '\n';
}

// ---- run ----------------------------------------------------------------------------------------------------------------

const CACHE = join(WORK, 'cache');
function cached(kind, key) {
  const f = join(CACHE, kind, `${key.replace(/[^\w.-]/g, '_')}.json`);
  return existsSync(f) && Date.now() - statSync(f).mtimeMs < 14 * DAY ? readJson(f) : undefined;
}
const save = (kind, key, v) => writeJson(join(CACHE, kind, `${key.replace(/[^\w.-]/g, '_')}.json`), v);

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

function latestRun() {
  const dir = WORK;
  const runs = existsSync(dir) ? readdirSync(dir).filter((d) => existsSync(join(dir, d, 'candidates.json'))) : [];
  return runs.map((d) => join(dir, d)).sort((a, b) => statSync(join(b, 'candidates.json')).mtimeMs - statSync(join(a, 'candidates.json')).mtimeMs)[0];
}

async function main() {
  loadEnv();
  const args = cliArgs();
  if (!hasTreg() && !(args.has('--no-reviews') && args.has('--no-ads') && args.has('--no-meta'))) {
    console.error('TREG_TOKEN not set (.env): reviews, Google ads and Meta ads go through treg. See README.'); process.exit(2);
  }
  const dir = args.val('--in') ?? latestRun();
  if (!dir || !existsSync(join(dir, 'candidates.json'))) { console.error('No candidates.json: run prospect/pull.mjs first, or pass --in <folder>.'); process.exit(2); }
  const today = new Date();
  const limit = Number(args.val('--limit') ?? Infinity);
  const exclude = args.val('--exclude') ? readFileSync(args.val('--exclude'), 'utf8').toLowerCase() : '';
  const all = readJson(join(dir, 'candidates.json'));
  const shared = {};
  for (const c of all) { const d = ownDomain(c); if (d) shared[d] = (shared[d] ?? 0) + 1; }

  const prospects = [];
  const live = [];
  for (const c of all) {
    const d = ownDomain(c);
    if (exclude && (exclude.includes(c.place_id.toLowerCase()) || (d && exclude.includes(d)))) continue;
    const out = cheapRuleOut(c, shared);
    const p = { ...c, result: out ? { ruledOut: out } : {} };
    prospects.push(p);
    if (!out) live.push(p);
  }
  live.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0)); // with --limit, enrich the busiest first
  const enrich = live.slice(0, limit);
  for (const p of live.slice(enrich.length)) p.result = { ruledOut: `not enriched (--limit ${limit})` };
  console.log(`${all.length} candidates, ${prospects.length - live.length} ruled out up front, enriching ${enrich.length}`);

  // Homepages (free).
  await pool(enrich, 6, async (p) => {
    const d = ownDomain(p);
    let s = cached('site', d);
    if (s === undefined || (s && !('facebookUrl' in s))) { // older cache entries have no profile links: read again (free)
      const r = await fetchSite(p.url ?? `https://${d}`);
      s = r.ok && r.html ? analyzeSite(r.html, r.url, today) : null;
      save('site', d, s);
    }
    p.site = s;
  });
  let cost = 0;
  let open = enrich.filter((p) => !ruleOutAfterLookup(p.site, null));

  // Reviews (live, 6 at a time): velocity is pass/fail, so this runs before the paid ads lookups.
  if (!args.has('--no-reviews')) {
    const need = open.filter((p) => (p.rev = cached('reviews', p.place_id)) === undefined).map((p) => p.place_id);
    if (need.length) {
      console.log(`fetching newest reviews for ${need.length} businesses`);
      const r = await reviewsFor(need, { log: (m) => console.log(`  ${m}`) });
      cost += r.cost;
      for (const [place, v] of Object.entries(r.byPlace)) save('reviews', place, reviewStats(v.items, today));
      for (const p of open) if (p.rev === undefined) p.rev = cached('reviews', p.place_id) ?? null;
    }
    open = open.filter((p) => !ruleOutAfterLookup(p.site, p.rev ?? null));
  }

  // Gallery pages (free): stale, stock, or no towns named.
  const places = Object.values(AREA_FACTS).flatMap((f) => readJson(f).areas.flatMap((a) => [a.city, ...(a.places ?? [])]));
  await pool(open.filter((p) => p.site.galleryUrl), 6, async (p) => {
    let g = cached('gallery', p.site.galleryUrl);
    if (g === undefined) {
      const r = await fetchSite(p.site.galleryUrl);
      g = r.ok && r.html ? analyzeGallery(r.html, today, places, r.url) : null;
      save('gallery', p.site.galleryUrl, g);
    }
    p.gallery = g;
  });

  // Photo dates: WordPress upload paths, camera dates, then Wayback first capture (slow: about 1 s a photo, only when
  // there are no WordPress dates; --no-wayback skips it).
  const withPhotos = open.filter((p) => p.gallery?.photoUrls?.length);
  if (withPhotos.length) console.log(`dating photos in ${withPhotos.length} galleries`);
  await pool(withPhotos, 4, async (p) => {
    let d = cached('photo-dates', p.site.galleryUrl);
    if (d === undefined) {
      d = await photoDates(p.gallery.photoUrls, { today, wayback: !args.has('--no-wayback') });
      save('photo-dates', p.site.galleryUrl, d);
    }
    p.gallery.photoNewest = d.newest;
    p.gallery.photoSource = d.source;
  });

  // Google ads.
  if (!args.has('--no-ads')) {
    await pool(open, 3, async (p) => {
      const d = ownDomain(p);
      let a = cached('ads', d);
      if (a === undefined) {
        try { a = await adsFor(d, today); cost += a.cost; save('ads', d, a); } catch (e) { console.log(`  ads for ${d}: ${e.message}`); a = null; }
      }
      p.ads = a;
    });
  }

  // Meta ads (treg): count the same as Google ads in the score.
  if (!args.has('--no-meta')) {
    await pool(open, 3, async (p) => {
      const d = ownDomain(p);
      let m = cached('meta-ads', d);
      if (m === undefined) {
        try { m = await metaAdsFor(d); cost += m.cost; save('meta-ads', d, m); } catch (e) { console.log(`  Meta ads for ${d}: ${e.message}`); m = null; }
      }
      p.meta = m;
    });
  }

  const score = (p) => { p.result = scoreProspect(p, p.site, p.rev ?? null, p.ads ?? null, p.gallery ?? null, p.vision ?? null, today); };
  enrich.forEach(score);

  // Claude looks at the photos of the top prospects with a gallery (--vision N, default 20; 0 turns it off). ~$0.02 each.
  const visionN = Number(args.val('--vision') ?? 20);
  if (visionN > 0) {
    const top = enrich.filter((p) => p.result.tier && p.gallery?.photoUrls?.length).sort((a, b) => b.result.score - a.result.score).slice(0, visionN);
    if (top.length) console.log(`Claude is checking the gallery photos of the top ${top.length}`);
    await pool(top, 3, async (p) => {
      let v = cached('vision', p.site.galleryUrl);
      if (v === undefined) {
        try { v = await checkPhotos(p.name, p.trade, p.gallery.photoUrls); if (v) cost += v.cost; } catch (e) { console.log(`  photo check for ${p.name}: ${e.message}`); v = null; }
        save('vision', p.site.galleryUrl, v);
      }
      p.vision = v;
      score(p);
    });
  }
  writeJson(join(dir, 'scored.json'), prospects);
  writeFileSync(join(dir, 'prospects.csv'), toCsv(prospects));

  const tiers = { A: 0, B: 0, C: 0 };
  for (const p of prospects) if (p.result.tier) tiers[p.result.tier]++;
  console.log(`\nTier A ${tiers.A} · B ${tiers.B} · C ${tiers.C} · ruled out ${prospects.length - tiers.A - tiers.B - tiers.C}  (treg + Claude cost $${cost.toFixed(3)})`);
  for (const p of prospects.filter((x) => x.result.tier).sort((a, b) => b.result.score - a.result.score).slice(0, 16)) {
    console.log(`  ${p.result.tier} ${String(p.result.score).padStart(3)}  ${p.name} (${p.city}): ${p.result.why}`);
  }
  console.log(`\n-> ${join(dir, 'prospects.csv')}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });
