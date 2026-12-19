import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adsFor, cityOf, fetchListing, mapsSearch, metaAdsFor, placeRow, reviewsFor } from './treg.mjs';

const answer = (body, status = 200, headers = {}) => async () => new Response(JSON.stringify(body), { status, headers });

/** Swap fetch for `fn` (gets the URL), with a token set; returns the URLs asked for. */
async function withFetch(fn, run) {
  process.env.TREG_TOKEN = 'x';
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(new URL(url)); return fn(new URL(url), init); };
  try { await run(); } finally { globalThis.fetch = real; }
  return asked;
}

const row = (i) => ({ title: `Biz ${i}`, place_id: `p${i}`, data_cid: `${i}`, address: '12 Main St, Decatur, GA 30030', phone: '(404) 555-0100',
  website: 'https://www.acme.com/', type: 'Pressure washing service', types: ['Pressure washing service', 'Gutter cleaning service'],
  gps_coordinates: { latitude: 33.7, longitude: -84.3 }, rating: 4.8, reviews: 61 });

test('placeRow maps a Litescrape Maps row to the fields pull and prepare use', () => {
  assert.deepEqual(placeRow(row(1)), {
    place_id: 'p1', cid: '1', title: 'Biz 1', category: 'Pressure washing service', categories: ['Pressure washing service', 'Gutter cleaning service'],
    url: 'https://www.acme.com/', domain: 'acme.com', phone: '(404) 555-0100', address: '12 Main St, Decatur, GA 30030', city: 'Decatur',
    latitude: 33.7, longitude: -84.3, rating: 4.8, votes: 61, photos: null, claimed: null,
  });
  assert.equal(placeRow({ title: 'x', unclaimed_listing: true }).claimed, false);
  assert.equal(cityOf('Atlanta, GA'), null);
});

test('mapsSearch pages by 20 until a short page, and adds up the cost', async () => {
  const asked = await withFetch((url) => {
    const start = Number(url.searchParams.get('start') ?? 0);
    const n = start === 0 ? 20 : 7;
    return answer({ local_results: Array.from({ length: n }, (_, i) => row(start + i)), pagination: { next: 'more' } }, 200, { 'x-treg-cost-micro': '150' })();
  }, async () => {
    const r = await mapsSearch('pressure washing', { lat: 33.77, lng: -84.29 });
    assert.equal(r.items.length, 27);
    assert.equal(r.cost, 0.0003);
  });
  assert.equal(asked.length, 2);
  assert.match(asked[0].pathname, /litescrape\.google\.serp\.maps$/);
  assert.equal(asked[0].searchParams.get('ll'), '@33.77,-84.29,12z');
  assert.equal(asked[1].searchParams.get('start'), '20');
});

test('fetchListing reads place_results', async () => {
  await withFetch(answer({ place_results: row(9) }), async () => {
    const l = await fetchListing('p9');
    assert.equal(l.title, 'Biz 9');
    assert.equal(l.url, 'https://www.acme.com/');
  });
  await withFetch(answer({}), async () => { await assert.rejects(fetchListing('nope'), /no Google listing/); });
});

test('reviewsFor asks for the newest, keeps dates and owner replies, and skips a failed place', async () => {
  await withFetch((url) => url.searchParams.get('place_id') === 'bad'
    ? answer({ error: 'x' }, 503)()
    : answer({ reviews: [{ iso_date: '2026-12-01T10:00:00Z', rating: 5, response: { snippet: 'Thanks!' } }, { iso_date: '2026-08-01T10:00:00Z', rating: 4 }],
      place_info: { reviews: 61, rating: 4.8 } }, 200, { 'x-treg-cost-micro': '150' })(), async () => {
    const logs = [];
    const r = await reviewsFor(['a', 'bad'], { log: (m) => logs.push(m) });
    assert.deepEqual(Object.keys(r.byPlace), ['a']);
    assert.deepEqual(r.byPlace.a.items[0], { timestamp: '2026-12-01T10:00:00Z', rating: 5, owner_answer: 'Thanks!' });
    assert.equal(r.byPlace.a.items[1].owner_answer, null);
    assert.equal(r.byPlace.a.reviewsCount, 61);
    assert.equal(r.cost, 0.00015);
    assert.match(logs[0], /bad failed/);
  });
});

test('adsFor counts Google ads in the window and keeps the last date shown', async () => {
  const asked = await withFetch(answer({ ads: [{ lastShown: '2026-11-02T00:00:00.000Z' }, { lastShown: '2026-12-10T08:00:00.000Z' }] }, 200, { 'x-treg-cost-micro': '1880' }), async () => {
    assert.deepEqual(await adsFor('acme.com', new Date('2026-12-19T00:00:00Z')), { count: 2, lastShown: '2026-12-10', cost: 0.00188 });
  });
  assert.equal(asked[0].searchParams.get('start_date'), '2026-09-20');
  assert.equal(asked[0].searchParams.get('region'), 'US');
});

test('metaAdsFor counts output.ads and reads the cost header', async () => {
  await withFetch(answer({ output: { ads: [{}, {}] } }, 200, { 'x-treg-cost-micro': '1200', 'x-treg-served-by': 'crawl4ai' }), async () => {
    assert.deepEqual(await metaAdsFor('example.com'), { count: 2, servedBy: 'crawl4ai', cost: 0.0012 });
  });
  await withFetch(answer({ detail: 'no balance' }, 402), async () => { await assert.rejects(metaAdsFor('example.com'), /HTTP 402/); });
});
