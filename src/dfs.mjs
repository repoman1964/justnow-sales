// The three DataForSEO calls the JUSTNOW prospecting tool makes, on the account the justnow-widget repo's lib.mjs fetchListing already uses (DFS_LOGIN /
// DFS_PASSWORD in .env). Prices checked 2026-12-14: Maps live $0.002 per 100 results, reviews about $0.0015 per 20,
// Ads search about $0.002 per domain. Every call returns DataForSEO's own `cost` so runs can report what they spent.
const API = 'https://api.dataforseo.com/v3';

function auth() {
  const { DFS_LOGIN, DFS_PASSWORD } = process.env;
  if (!DFS_LOGIN || !DFS_PASSWORD) throw new Error('DFS_LOGIN / DFS_PASSWORD not set (.env).');
  return `Basic ${Buffer.from(`${DFS_LOGIN}:${DFS_PASSWORD}`).toString('base64')}`;
}

async function call(path, body) {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: auth(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`DataForSEO ${path}: HTTP ${res.status}`);
  const j = await res.json();
  if (j.status_code !== 20000) throw new Error(`DataForSEO ${path}: ${j.status_message}`);
  return j;
}

const taskOf = (j, path) => {
  const t = j.tasks?.[0];
  if (!t || (t.status_code !== 20000 && t.status_code !== 20100)) throw new Error(`DataForSEO ${path}: ${t?.status_message ?? 'no task'}`);
  return t;
};

/** Google Maps results for a keyword around a point (up to 100). Returns { items, cost }. */
export async function mapsSearch(keyword, { lat, lng }, zoom = 12) {
  const path = '/serp/google/maps/live/advanced';
  const t = taskOf(await call(path, [{ keyword, location_coordinate: `${lat},${lng},${zoom}z`, language_code: 'en', depth: 100 }]), path);
  return { items: (t.result?.[0]?.items ?? []).filter((i) => i.type === 'maps_search'), cost: t.cost ?? 0 };
}

/**
 * The newest `depth` Google reviews for each place_id. Reviews have no live endpoint: post the tasks, then poll until each
 * is ready (normally 1 to 5 minutes). Returns { byPlace: { place_id: { items, reviewsCount, rating } }, cost }.
 */
export async function reviewsFor(placeIds, { depth = 20, pollMs = 15_000, maxWaitMs = 15 * 60_000, log = () => {} } = {}) {
  const ids = {};
  let cost = 0;
  for (let i = 0; i < placeIds.length; i += 100) {
    const batch = placeIds.slice(i, i + 100);
    const j = await call('/business_data/google/reviews/task_post', batch.map((p) => ({ place_id: p, location_code: 2840, language_code: 'en', depth, sort_by: 'newest', tag: p })));
    for (const t of j.tasks ?? []) {
      if (t.status_code === 20100) ids[t.data?.tag] = t.id;
      else log(`reviews task for ${t.data?.tag} refused: ${t.status_message}`);
      cost += t.cost ?? 0;
    }
  }
  const byPlace = {};
  const start = Date.now();
  let open = Object.entries(ids);
  while (open.length && Date.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, pollMs));
    const still = [];
    for (const [place, id] of open) {
      const j = await call(`/business_data/google/reviews/task_get/${id}`);
      const t = j.tasks?.[0];
      if (t?.status_code === 20000) {
        const r = t.result?.[0] ?? {};
        byPlace[place] = { items: r.items ?? [], reviewsCount: r.reviews_count ?? null, rating: r.rating?.value ?? null };
      } else if (t && t.status_code >= 40000 && ![40601, 40602].includes(t.status_code)) { // 40601/40602: still queued
        log(`reviews for ${place} failed: ${t.status_message}`);
      } else {
        still.push([place, id]);
      }
    }
    open = still;
    if (open.length) log(`waiting on reviews for ${open.length} businesses`);
  }
  for (const [place] of open) log(`reviews for ${place} not ready after ${Math.round(maxWaitMs / 60_000)} min; scored without them`);
  return { byPlace, cost };
}

/** Google ads for a domain in the US over the last `days`. Returns { count, lastShown, cost }. */
export async function adsFor(domain, today = new Date(), days = 90) {
  const path = '/serp/google/ads_search/live/advanced';
  const from = new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const t = taskOf(await call(path, [{ target: domain, location_code: 2840, date_from: from, date_to: today.toISOString().slice(0, 10), depth: 40 }]), path);
  const items = t.result?.[0]?.items ?? [];
  const last = items.map((i) => i.last_shown).filter(Boolean).sort().at(-1) ?? null;
  return { count: t.result?.[0]?.items_count ?? items.length, lastShown: last, cost: t.cost ?? 0 };
}
