// Every paid data call the JUSTNOW tools make, through treg (https://treg.to): one prepaid balance, one TREG_TOKEN (a treg team
// token) in .env. treg holds the provider accounts and bills each call to the balance; X-Treg-Cost-Micro says what it cost.
// Tools and list prices (treg catalog, 2026-12-19):
//   Google Maps search and place lookup  litescrape.google.serp.maps          $0.00015 a successful page of 20
//   Google reviews                       litescrape.google.maps.reviews       $0.00015 a successful call (up to 100 reviews)
//   Google ads (Ads Transparency)        scrapecreators.v1-google-company-ads $0.00188 a call, found or not
//   Facebook/Instagram ads (Ad Library)  treg.meta-ads.library.advertiser     $0.0012 a successful call (routed over 4 providers)
// Litescrape answers in SerpApi's shape (local_results, place_results, reviews).
const BASE = 'https://treg.to/call';

export const hasTreg = () => Boolean(process.env.TREG_TOKEN);

/** One treg catalog call. `query` goes on the URL, `body` makes it a JSON POST. Returns { json, cost, servedBy } (cost in USD). */
export async function tregCall(id, { query, body, timeoutMs = 90_000 } = {}) {
  if (!hasTreg()) throw new Error('TREG_TOKEN not set (.env): a treg team token, see README.');
  const url = new URL(`${BASE}/${id}`);
  for (const [k, v] of Object.entries(query ?? {})) if (v != null) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Treg-Token': process.env.TREG_TOKEN, ...(body && { 'Content-Type': 'application/json' }) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const cost = Number(res.headers.get('x-treg-cost-micro') ?? 0) / 1e6;
  if (!res.ok) throw new Error(`treg ${id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return { json: await res.json(), cost, servedBy: res.headers.get('x-treg-served-by') ?? null };
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; } };

/** "1101 Springdale Rd, Austin, TX 78721" -> "Austin". */
export function cityOf(address) {
  const parts = String(address ?? '').split(',').map((s) => s.trim());
  return parts.length >= 3 ? parts.at(-2) : null;
}

/** A Litescrape Maps row (local_results[] or place_results) in the fields the tools use. */
export function placeRow(r) {
  const types = (r.types ?? [r.type]).filter(Boolean);
  return {
    place_id: r.place_id ?? null,
    cid: r.data_cid ?? null,
    title: r.title ?? null,
    category: r.type ?? types[0] ?? null,
    categories: types,
    url: r.website ?? null,
    domain: hostOf(r.website),
    phone: r.phone ?? null,
    address: r.address ?? null,
    city: cityOf(r.address),
    latitude: r.gps_coordinates?.latitude ?? null,
    longitude: r.gps_coordinates?.longitude ?? null,
    rating: r.rating ?? null,
    votes: r.reviews ?? 0,
    photos: r.photos_count ?? r.total_photos ?? null,
    claimed: r.unclaimed_listing === true ? false : null,
  };
}

/**
 * Google Maps results for a keyword around a point, up to `depth` (20 a page, so 100 is 5 calls, about $0.00075).
 * Returns { items: placeRow[], cost }.
 */
export async function mapsSearch(keyword, { lat, lng }, zoom = 12, depth = 100) {
  const items = [];
  let cost = 0;
  for (let start = 0; start < depth; start += 20) {
    const r = await tregCall('litescrape.google.serp.maps', { query: { q: keyword, type: 'search', ll: `@${lat},${lng},${zoom}z`, hl: 'en', gl: 'us', start: start || undefined } });
    cost += r.cost;
    const page = r.json.local_results ?? [];
    items.push(...page.filter((p) => p.place_id).map(placeRow));
    if (page.length < 20 || !r.json.pagination?.next) break;
  }
  return { items, cost };
}

/** One Google Business listing by place_id (when the prospect is not in a scored run). Returns a placeRow plus cost. */
export async function fetchListing(placeId) {
  const r = await tregCall('litescrape.google.serp.maps', { query: { place_id: placeId, hl: 'en', gl: 'us' } });
  const p = r.json.place_results;
  if (!p) throw new Error(`no Google listing for ${placeId}`);
  return { ...placeRow({ place_id: placeId, ...p }), cost: r.cost };
}

/** Litescrape review rows -> the { timestamp, owner_answer } that score.mjs reviewStats reads. */
export const reviewItem = (r) => ({ timestamp: r.iso_date ?? null, rating: r.rating ?? null, owner_answer: r.response?.snippet ?? r.response?.text ?? null });

/**
 * The newest `depth` Google reviews for each place_id, live (a few seconds each, `concurrency` at a time).
 * Returns { byPlace: { place_id: { items, reviewsCount, rating } }, cost }, the same shape the DataForSEO version returned.
 */
export async function reviewsFor(placeIds, { depth = 20, concurrency = 6, log = () => {} } = {}) {
  const byPlace = {};
  let cost = 0;
  const queue = [...placeIds];
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const place = queue.shift();
      try {
        const r = await tregCall('litescrape.google.maps.reviews', { query: { place_id: place, sort_by: 'newestFirst', num: depth, hl: 'en', gl: 'us' } });
        cost += r.cost;
        byPlace[place] = { items: (r.json.reviews ?? []).map(reviewItem), reviewsCount: r.json.place_info?.reviews ?? null, rating: r.json.place_info?.rating ?? null };
      } catch (e) { log(`reviews for ${place} failed: ${e.message}; scored without them`); }
    }
  }));
  return { byPlace, cost };
}

/** Google ads for a domain in the US over the last `days` (Ads Transparency Center). Returns { count, lastShown, cost }. */
export async function adsFor(domain, today = new Date(), days = 90) {
  const from = new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const r = await tregCall('scrapecreators.v1-google-company-ads', { query: { domain, region: 'US', start_date: from, end_date: today.toISOString().slice(0, 10) } });
  const ads = r.json.ads ?? [];
  const last = ads.map((a) => a.lastShown).filter(Boolean).sort().at(-1) ?? null;
  return { count: ads.length, lastShown: last ? last.slice(0, 10) : null, cost: r.cost };
}

/** Active Meta ads for a business, by its website domain. Returns { count, servedBy, cost }. */
export async function metaAdsFor(domain) {
  const r = await tregCall('treg.meta-ads.library.advertiser', { body: { company_domain: domain }, timeoutMs: 60_000 });
  const ads = r.json.output?.ads;
  if (!Array.isArray(ads)) throw new Error('treg Meta ads: no output.ads in the answer');
  return { count: ads.length, servedBy: r.servedBy, cost: r.cost };
}
