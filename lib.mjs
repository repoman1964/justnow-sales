// Shared paths and helpers for JUSTNOW sales: the prospecting tool (prospect/) and the preview (preview/).
// Several are copies of the justnow-widget repo's lib.mjs; sales and product are separate repos on purpose (Jose 2026-12-14).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
export const WORK = join(ROOT, 'work'); // prospect runs (work/{trade}-{date}/), lookup cache (work/cache/), previews (work/{slug}/); not committed
export const workDir = (slug) => join(WORK, slug);

// Area fact sheets per metro: the cities searched, the town names a gallery is checked for, a preview's areas.
export const AREA_FACTS = { atlanta: join(ROOT, 'data/atlanta-areas.json') };

// One folder per trade under niches/: starter-pack.json (the service lineup the preview shows) and example/jobs.json +
// images/ (real sample photos; the mockup refuses a niche without them).
export const NICHES_DIR = join(ROOT, 'niches');
export const NICHES = Object.fromEntries(
  readdirSync(NICHES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const dir = join(NICHES_DIR, d.name);
    return [d.name, { name: d.name, dir, pack: join(dir, 'starter-pack.json'), images: join(dir, 'images'), example: join(dir, 'example/jobs.json') }];
  }),
);
export function niche(name) {
  if (!NICHES[name]) throw new Error(`unknown niche "${name}". Niches (folders in niches/): ${Object.keys(NICHES).join(', ')}`);
  return NICHES[name];
}

export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const writeJson = (p, v) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};

/** KEY=VALUE from .env; real environment wins. */
export function loadEnv() {
  const f = join(ROOT, '.env');
  if (!existsSync(f)) return;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

/** CLI flags: --slug a,b, --name value, plus any bare --flag. */
export function cliArgs() {
  const a = process.argv.slice(2);
  const val = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  return {
    slugs: val('--slug')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [],
    force: a.includes('--force'),
    has: (k) => a.includes(k),
    val,
  };
}

/** The $497 Stripe Payment Link with the slug as client_reference_id; null when STRIPE_WIDGET_LINK is not set. */
export function widgetPaymentLink(slug) {
  const base = process.env.STRIPE_WIDGET_LINK;
  if (!base) return null;
  const url = new URL(base);
  url.searchParams.set('client_reference_id', slug);
  return url.toString();
}

/** "404-555-0100" -> "+14045550100"; null when it is not a 10-digit US number. */
export function e164(raw) {
  const d = String(raw ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null;
}

/** One Google Business listing from DataForSEO by place_id (when the prospect is not in a scored run). */
export async function fetchListing(placeId) {
  const { DFS_LOGIN, DFS_PASSWORD } = process.env;
  if (!DFS_LOGIN || !DFS_PASSWORD) throw new Error('DFS_LOGIN / DFS_PASSWORD not set (.env).');
  const res = await fetch('https://api.dataforseo.com/v3/business_data/google/my_business_info/live', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${DFS_LOGIN}:${DFS_PASSWORD}`).toString('base64')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ keyword: `place_id:${placeId}`, language_code: 'en' }]),
  });
  if (!res.ok) throw new Error(`DataForSEO HTTP ${res.status}`);
  const j = await res.json();
  const item = j.tasks?.[0]?.result?.[0]?.items?.[0];
  if (!item) throw new Error(`DataForSEO returned no listing for ${placeId}: ${j.tasks?.[0]?.status_message ?? 'no detail'}`);
  return item;
}

/** "Telly’s Tidying Team, LLC" -> "tellys-tidying-team" (DNS-label safe, <= 40 chars). */
export function slugify(name) {
  const s = name
    .normalize('NFKD').replace(/[\u0300-\u036f\u200b]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/(-(llc|inc|co|corp|ltd|l-l-c))+$/, '');
  if (s.length <= 40) return s || 'business';
  return s.slice(0, 41).replace(/-[^-]*$/, '');
}
