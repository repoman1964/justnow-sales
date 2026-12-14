// Shared paths and helpers for the JUSTNOW prospecting tool (the few it needs, copied from the justnow-widget repo's lib.mjs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
export const WORK = join(ROOT, 'work'); // runs (work/{trade}-{date}/) and the lookup cache (work/cache/); not committed

// Area fact sheets per metro: the cities searched, and the town names a gallery is checked for.
export const AREA_FACTS = { atlanta: join(ROOT, 'data/atlanta-areas.json') };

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

/** CLI flags: --name value, plus any bare --flag. */
export function cliArgs() {
  const a = process.argv.slice(2);
  return { has: (k) => a.includes(k), val: (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined) };
}
