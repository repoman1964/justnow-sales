// JUSTNOW sales, preview step 1: get a prospect ready for a preview. Writes work/{slug}/widget.json (business, niche,
// site, phone, services, nearby areas) from the prospect's row in a scored run (prospect/score.mjs), so no extra lookup is
// paid; a place_id that is in no run is looked up on Google Maps through treg. No customer record is made: the product repo
// (justnow-widget) does that only after a sale. Then run preview/brand.mjs and preview/mockup.mjs.
// Usage: node preview/prepare.mjs --place <place_id> [--niche pressure-washing] [--url https://theirsite.com]
//          [--services "Patios,Outdoor Kitchens"] [--phone 404-555-0100] [--run work/hardscaping-2026-12-19] [--dry-run]
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AREA_FACTS, WORK, cliArgs, e164, loadEnv, niche, readJson, slugify, workDir, writeJson } from '../lib.mjs';
import { fetchListing } from '../prospect/treg.mjs';

/** Great-circle distance in km. */
export function km(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** "https://www.Example.com/contact?x=1" -> "https://www.example.com"; throws on anything that is not http(s). */
export function siteOrigin(raw) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error(`"${raw}" is not a web address`); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error(`"${raw}" is not a web address`);
  return u.origin;
}

/** The six areas nearest the business, its own city first when the fact sheet has it (the same rule site builds use). */
export function pickAreas(listing, areas) {
  const here = { lat: listing.latitude ?? listing.lat, lng: listing.longitude ?? listing.lng };
  const city = (listing.address_info?.city ?? listing.city ?? '').toLowerCase();
  const byDist = here.lat == null ? [...areas] : [...areas].sort((a, b) => km(here, a) - km(here, b));
  const own = areas.find((a) => a.city.toLowerCase() === city) ?? byDist[0];
  return [own, ...byDist.filter((a) => a !== own).slice(0, 5)].map((a) => ({ slug: `${slugify(a.city)}-ga`, name: a.city }));
}

/** The niche's starter services, trimmed to `only` (names or slugs) when given. */
export function pickServices(pack, only) {
  const all = pack.categories.flatMap((c) => c.services.map((s) => ({ slug: s.slug, name: s.name })));
  if (!only?.length) return all;
  const want = only.map((s) => s.trim().toLowerCase());
  const kept = all.filter((s) => want.includes(s.slug) || want.includes(s.name.toLowerCase()));
  const unknown = want.filter((w) => !kept.some((s) => s.slug === w || s.name.toLowerCase() === w));
  if (unknown.length) throw new Error(`not in the ${pack.trade} lineup: ${unknown.join(', ')}. Options: ${all.map((s) => s.name).join('; ')}`);
  return kept;
}

/** The display phone, "(404) 555-0100". */
const pretty = (e) => `(${e.slice(2, 5)}) ${e.slice(5, 8)}-${e.slice(8)}`;

/** The prospect with this place_id from a scored run: the given folder, else the newest run that has it. */
export function findProspect(placeId, runDir) {
  const runs = runDir ? [runDir] : existsSync(WORK) ? readdirSync(WORK).map((d) => join(WORK, d)).filter((d) => existsSync(join(d, 'scored.json'))).sort().reverse() : [];
  for (const d of runs) {
    const hit = readJson(join(d, 'scored.json')).find((p) => p.place_id === placeId);
    if (hit) return hit;
  }
  return null;
}

/** widget.json for a prospect (a scored-run row, or a treg Maps listing). */
export function widgetFor(p, { nicheName, url, services, phone, areas }) {
  const name = (p.name ?? p.title ?? '').trim();
  return {
    slug: slugify(name),
    business: name,
    niche: nicheName,
    site_url: siteOrigin(url ?? p.url),
    phone: pretty(phone),
    phone_e164: phone,
    address: p.address ?? null,
    city: p.city ?? p.address_info?.city ?? null,
    metro: 'atlanta',
    place_id: p.place_id,
    services,
    areas: pickAreas(p, areas),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  const args = cliArgs();
  const place = args.val('--place');
  if (!place) { console.error('Pass --place <Google place_id> (from prospects.csv).'); process.exit(2); }
  const found = findProspect(place, args.val('--run'));
  const p = found ?? { ...(await fetchListing(place)), place_id: place };
  const nicheName = args.val('--niche') ?? found?.trade ?? 'pressure-washing';
  const n = niche(nicheName);
  const services = pickServices(readJson(n.pack), args.val('--services')?.split(',').filter(Boolean));
  const phone = e164(args.val('--phone') ?? p.phone);
  if (!phone) throw new Error(`no usable US phone number (got ${args.val('--phone') ?? p.phone ?? 'none'}). Pass --phone.`);
  if (!(args.val('--url') ?? p.url)) throw new Error('no website on the listing: pass --url.');
  const widget = widgetFor(p, { nicheName: n.name, url: args.val('--url'), services, phone, areas: readJson(AREA_FACTS.atlanta).areas });
  if (args.has('--dry-run')) { console.log(JSON.stringify(widget, null, 2)); process.exit(0); }
  const file = join(workDir(widget.slug), 'widget.json');
  const kept = existsSync(file) ? readJson(file) : {};
  writeJson(file, { ...widget, ...(kept.brand_captured_at && { brand_captured_at: kept.brand_captured_at }) });
  console.log(`READY ${widget.business}  slug ${widget.slug}  ${services.length} services, ${widget.areas.length} areas${found ? '' : ' (looked up on Google Maps through treg)'}\n  ${file}\nNext: node preview/brand.mjs --slug ${widget.slug} && node preview/mockup.mjs --slug ${widget.slug}`);
}
