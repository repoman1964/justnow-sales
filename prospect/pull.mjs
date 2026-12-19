// The JUSTNOW prospecting tool, step 1: pull Google Maps listings for one trade across the metro's cities (data/*-areas.json) into
// work/{trade}-{date}/candidates.json, one entry per place_id. About $0.00075 per city and keyword (5 pages of 20, treg / Litescrape).
// Then run score.mjs on the folder.
//
// Usage: node prospect/pull.mjs --trade pressure-washing [--keyword "soft washing"] [--cities Atlanta,Decatur]
//          [--metro atlanta] [--out work/my-run]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AREA_FACTS, WORK, cliArgs, loadEnv, readJson, writeJson } from '../lib.mjs';
import { hasTreg, mapsSearch } from './treg.mjs';
import { TRADES } from './signals.mjs';

/** The fields scoring needs from a Maps result (treg.mjs placeRow), plus where we found it. */
export function candidate(item, trade, city) {
  return {
    place_id: item.place_id,
    cid: item.cid ?? null,
    name: item.title,
    trade,
    category: item.category ?? null,
    categories: item.categories ?? [item.category].filter(Boolean),
    url: item.url ?? null,
    domain: item.domain ?? null,
    phone: item.phone ?? null,
    address: item.address ?? null,
    city: item.city ?? city,
    lat: item.latitude ?? null,
    lng: item.longitude ?? null,
    rating: item.rating ?? null,
    votes: item.votes ?? 0,
    photos: item.photos ?? null,
    claimed: item.claimed ?? null,
    searchedIn: [city],
  };
}

/** Add `items` to `byPlace`, keeping one entry per place_id and remembering every city it showed up in. */
export function merge(byPlace, items, trade, city) {
  let added = 0;
  for (const it of items) {
    if (!it.place_id) continue;
    const seen = byPlace[it.place_id];
    if (seen) { if (!seen.searchedIn.includes(city)) seen.searchedIn.push(city); continue; }
    byPlace[it.place_id] = candidate(it, trade, city);
    added++;
  }
  return added;
}

async function main() {
  loadEnv();
  if (!hasTreg()) { console.error('TREG_TOKEN not set (.env): the Maps pull goes through treg. See README.'); process.exit(2); }
  const args = cliArgs();
  const trade = args.val('--trade');
  const keywords = args.val('--keyword') ? [args.val('--keyword')] : TRADES[trade];
  if (!trade || !keywords) {
    console.error(`Pass --trade <${Object.keys(TRADES).join('|')}>, or any --trade name with --keyword "<maps search>".`);
    process.exit(2);
  }
  const metro = args.val('--metro') ?? 'atlanta';
  if (!AREA_FACTS[metro]) throw new Error(`no area facts for metro "${metro}" (lib.mjs AREA_FACTS)`);
  const only = args.val('--cities')?.split(',').map((c) => c.trim().toLowerCase());
  const areas = readJson(AREA_FACTS[metro]).areas.filter((a) => !only || only.includes(a.city.toLowerCase()));
  if (!areas.length) throw new Error('no cities matched --cities');

  const out = args.val('--out') ?? join(WORK, `${trade}-${new Date().toISOString().slice(0, 10)}`);
  const file = join(out, 'candidates.json');
  const byPlace = existsSync(file) ? Object.fromEntries(readJson(file).map((c) => [c.place_id, c])) : {};
  let cost = 0;
  for (const area of areas) {
    for (const kw of keywords) {
      const r = await mapsSearch(kw, area);
      cost += r.cost;
      const added = merge(byPlace, r.items, trade, area.city);
      console.log(`${area.city}: "${kw}" ${r.items.length} results, ${added} new`);
    }
  }
  const list = Object.values(byPlace);
  writeJson(file, list);
  console.log(`\n${list.length} candidates -> ${file}  (treg cost $${cost.toFixed(3)})`);
  console.log(`Next: node prospect/score.mjs --in ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });
