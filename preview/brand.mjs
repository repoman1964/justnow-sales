// JUSTNOW sales (copied from the justnow-widget repo's widget/brand.mjs, which the product keeps using): read a business's homepage and write its brand file, so the widget and job pages look
// like part of their site. Loads the page in a headless Chromium (desktop), reads computed styles (never their
// source files), and writes work/{slug}/brand.json plus brand/home.png (a screenshot to eyeball) and brand/logo.*.
// Every field has a neutral default; work/{slug}/brand.override.json (any subset of the fields) wins over what was read.
// Plan: docs/plan.md in the justnow-widget repo.
// Usage: node preview/brand.mjs --slug slug[,slug]      their site_url comes from work/{slug}/widget.json
//        node preview/brand.mjs --url https://theirsite.com --out some/dir     no widget.json or database row needed
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cliArgs, readJson, workDir, writeJson } from '../lib.mjs';

// ---- colour maths (WCAG 2.x), exported for tests ----------------------------------------------------------------

export const hex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export const parseHex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };

export function luminance([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
export function fromHsl([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** Text colour (white or near-black) that reads best on `bg`. */
export const readableOn = (bg) => (contrast([255, 255, 255], bg) >= contrast([17, 24, 39], bg) ? [255, 255, 255] : [17, 24, 39]);

/**
 * `accent` made dark (or light, on a dark page) enough to read as text on `bg`: same hue, lightness moved in 2% steps
 * until the contrast is at least `min`. Returns the colour unchanged when it already passes.
 */
export function readableAccent(accent, bg, min = 4.5) {
  if (contrast(accent, bg) >= min) return accent;
  const [h, s, l] = toHsl(accent);
  const dir = luminance(bg) > 0.4 ? -1 : 1;
  for (let i = 1; i <= 50; i++) {
    const c = fromHsl([h, s, Math.min(1, Math.max(0, l + dir * 0.02 * i))]);
    if (contrast(c, bg) >= min) return c;
  }
  return dir < 0 ? [17, 24, 39] : [255, 255, 255];
}

/** Colourful enough to be a brand accent (not white, grey, or near-black). */
export function isBrandColour(rgb) {
  const [, s, l] = toHsl(rgb);
  return s >= 0.25 && l >= 0.15 && l <= 0.85;
}

// ---- defaults ---------------------------------------------------------------------------------------------------

const SYSTEM_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
export const DEFAULTS = {
  accent: '#1d4ed8', on_accent: '#ffffff', accent_text: '#1d4ed8',
  text: '#1f2937', bg: '#ffffff', radius_px: 8,
  font_body: SYSTEM_SANS, font_heading: SYSTEM_SANS, fonts_google_url: null,
  button_weight: 600, button_uppercase: false,
  logo_url: null, logo_file: null,
};
const BROWSER_LINK_BLUE = '#0000ee'; // an unstyled link: not a brand choice
const GENERIC = /^(serif|sans-serif|monospace|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|arial|helvetica( neue)?|times( new roman)?|georgia|verdana|tahoma|trebuchet ms|segoe ui|roboto|courier( new)?)$/i;

// ---- what runs inside their page --------------------------------------------------------------------------------

/** Runs in the browser. Returns raw facts; the choosing happens in Node, where it can be tested. */
function readPage() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => {
    if (!c) return null;
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = c; // the canvas understands every CSS colour syntax (oklch, color(), named) and gives plain sRGB back
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return d[3] < 10 ? null : [d[0], d[1], d[2], d[3]];
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect(), st = getComputedStyle(el);
    return r.width >= 8 && r.height >= 8 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.1;
  };
  const cs = (el) => getComputedStyle(el);

  // The widget sits below the hero, so read the page the way that part looks: the opaque background covering the most
  // area among wide blocks lower than the first screen. Falls back to what is behind the middle of the first screen.
  const areaByColour = new Map();
  for (const el of [...document.querySelectorAll('section, main, article, footer, div')].slice(0, 600)) {
    const r = el.getBoundingClientRect();
    if (r.width < innerWidth * 0.8 || r.height < 150 || r.top + scrollY < 600 || !visible(el)) continue;
    const c = rgba(cs(el).backgroundColor);
    if (c && c[3] > 200) { const k = c.slice(0, 3).join(','); areaByColour.set(k, (areaByColour.get(k) ?? 0) + r.height); }
  }
  const ranked = [...areaByColour].sort((a, b) => b[1] - a[1]).map(([k, area]) => ({ rgb: k.split(',').map(Number), area }));
  const saturated = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx - mn > 60 && mx > 60; }; // a brand-colour band, not the page
  let bg = ranked.find((c) => !saturated(c.rgb))?.rgb ?? null;
  for (let el = document.elementFromPoint(innerWidth / 2, Math.min(300, innerHeight - 1)); el && !bg; el = el.parentElement) {
    const c = rgba(cs(el).backgroundColor);
    if (c && c[3] > 200) bg = c.slice(0, 3);
  }
  bg ??= (rgba(cs(document.body).backgroundColor) ?? rgba(cs(document.documentElement).backgroundColor) ?? [255, 255, 255]).slice(0, 3);

  const longP = [...document.querySelectorAll('p')].filter((p) => visible(p) && p.textContent.trim().length > 40);
  const para = longP.find((p) => p.getBoundingClientRect().top + scrollY >= 600) ?? longP[0] ?? document.body;
  const heading = [...document.querySelectorAll('h1, h2')].find(visible) ?? para;
  const fam = (el) => cs(el).fontFamily.split(',')[0].replace(/["']/g, '').trim();
  const fontInfo = (family) => {
    const loaded = [...document.fonts].some((f) => f.family.replace(/["']/g, '') === family && f.status === 'loaded');
    const links = [...document.querySelectorAll('link[href*="fonts.googleapis.com/css"]')].map((l) => l.href);
    const google = links.find((h) => h.includes(family.replace(/ /g, '+')) || h.includes(encodeURIComponent(family))) ?? null;
    return { family, loaded, google };
  };

  const buttons = [...document.querySelectorAll('a, button, input[type=submit]')]
    .filter((el) => {
      if (!visible(el)) return false;
      const t = (el.innerText || el.value || '').trim();
      return t.length >= 2 && t.length <= 40 && rgba(cs(el).backgroundColor)?.[3] > 200;
    })
    .slice(0, 80)
    .map((el) => {
      const st = cs(el), r = el.getBoundingClientRect(), text = (el.innerText || el.value).trim();
      return {
        text, bg: rgba(st.backgroundColor).slice(0, 3), color: (rgba(st.color) ?? [255, 255, 255]).slice(0, 3),
        radius: parseFloat(st.borderTopLeftRadius) || 0, weight: Number(st.fontWeight) || 400,
        upper: st.textTransform === 'uppercase', top: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height),
        cta: /quote|estimate|call|contact|book|schedule|free|get started|request|text/i.test(text),
      };
    });

  const link = [...document.querySelectorAll('nav a, header a, main a, a')].find((a) => visible(a) && !buttons.some((b) => b.text === a.innerText?.trim()));
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return null; } };
  const logoImg = [...document.querySelectorAll('header img, nav img, [class*=logo i] img, img[class*=logo i], img[id*=logo i], img[src*=logo i], img[alt*=logo i], a[href="/"] img')]
    .find((img) => visible(img) && img.naturalWidth >= 40 && img.getBoundingClientRect().top < 400);
  const meta = (sel, attr = 'content') => document.querySelector(sel)?.getAttribute(attr) ?? null;
  const icons = [...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon]')]
    .map((l) => ({ href: abs(l.getAttribute('href')), size: parseInt(l.getAttribute('sizes')) || 0, apple: l.rel.includes('apple') }))
    .sort((a, b) => b.apple - a.apple || b.size - a.size);
  return {
    title: document.title,
    bg, bgCandidates: ranked.slice(0, 4), text: (rgba(cs(para).color) ?? [31, 41, 55]).slice(0, 3),
    body: fontInfo(fam(para)), heading: fontInfo(fam(heading)),
    buttons, link: link ? (rgba(cs(link).color) ?? null)?.slice(0, 3) : null,
    themeColor: meta('meta[name=theme-color]'),
    logo: logoImg ? abs(logoImg.currentSrc || logoImg.src) : null,
    iconUrl: icons[0]?.href ?? null, ogImage: abs(meta('meta[property="og:image"]') ?? ''),
  };
}

// ---- choosing ---------------------------------------------------------------------------------------------------

/** The call-to-action button that best shows their brand: colourful, a CTA word, near the top, big. */
export function pickButton(buttons) {
  const scored = buttons.filter((b) => isBrandColour(b.bg)).map((b) => ({
    b, score: (b.cta ? 3 : 0) + (b.top < 900 ? 2 : 0) + (b.w * b.h > 6000 ? 1 : 0) + (b.top < 160 ? 0.5 : 0),
  })).sort((x, y) => y.score - x.score);
  return scored[0]?.b ?? null;
}

const cssFont = (info) => (GENERIC.test(info.family) || !info.family ? null : info);
const stack = (family) => `"${family}", ${SYSTEM_SANS}`;

/** Raw page facts -> the brand fields, with notes on anything that was adjusted or could not be read. */
export function buildBrand(raw) {
  const notes = [];
  const out = { ...DEFAULTS };
  const bg = raw.bg ?? [255, 255, 255];
  out.bg = hex(bg);
  if (raw.bgCandidates?.length > 1) out.bg_candidates = raw.bgCandidates.map((c) => ({ colour: hex(c.rgb), px: Math.round(c.area) }));
  out.text = hex(raw.text);
  if (contrast(raw.text, bg) < 4.5) { out.text = hex(readableOn(bg)); notes.push('their text colour was low contrast on their background, so the widget text uses black or white instead'); }

  const btn = pickButton(raw.buttons);
  let accent = null;
  if (btn) {
    accent = btn.bg;
    out.radius_px = Math.min(32, Math.round(btn.radius));
    out.button_weight = btn.weight;
    out.button_uppercase = btn.upper;
  } else if (raw.link && isBrandColour(raw.link) && hex(raw.link) !== BROWSER_LINK_BLUE) { accent = raw.link; notes.push('no coloured button found; accent taken from a link colour'); }
  else if (raw.themeColor && parseHex(raw.themeColor) && isBrandColour(parseHex(raw.themeColor))) { accent = parseHex(raw.themeColor); notes.push('accent taken from the theme-color tag'); }
  else notes.push('no brand colour found on the page; using the neutral accent');
  if (accent) {
    out.accent = hex(accent);
    out.on_accent = hex(readableOn(accent));
    const asText = readableAccent(accent, bg);
    out.accent_text = hex(asText);
    if (out.accent_text !== out.accent) notes.push(`${out.accent} is too light to read as text on ${out.bg}, so links and small text use ${out.accent_text}`);
  } else {
    out.on_accent = hex(readableOn(parseHex(DEFAULTS.accent)));
  }

  for (const [key, info] of [['font_body', raw.body], ['font_heading', raw.heading]]) {
    const f = cssFont(info);
    if (!f) { if (info.family && !GENERIC.test(info.family)) notes.push(`${key}: no font found`); continue; }
    if (f.google) { out[key] = stack(f.family); out.fonts_google_url = out.fonts_google_url ?? f.google; }
    else notes.push(`${key}: their font "${f.family}" is not a Google font we can load, so the system font is used`);
  }
  if (raw.heading.google && raw.body.google && raw.heading.google !== raw.body.google) {
    // two different Google stylesheets: load the heading's too by joining them in the widget (it reads fonts_google_urls)
    out.fonts_google_urls = [raw.body.google, raw.heading.google];
  }
  return { fields: out, notes };
}

export const BOT_CHECK = /checking your browser|verify you are human|just a moment|security verification|attention required|are you a (robot|human)|captcha|access denied/i;

const googleCache = new Map();
/** A Google Fonts stylesheet URL for `family` when Google has it (a self-hosted copy of a free font is still a free font), else null. */
export async function googleFontUrl(family) {
  if (!family || GENERIC.test(family)) return null;
  if (googleCache.has(family)) return googleCache.get(family);
  const name = encodeURIComponent(family).replace(/%20/g, '+');
  let found = null;
  for (const spec of [`${name}:wght@400;600;700`, name]) {
    const url = `https://fonts.googleapis.com/css2?family=${spec}&display=swap`;
    try { if ((await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(6000) })).ok) { found = url; break; } } catch { /* try the next */ }
  }
  googleCache.set(family, found);
  return found;
}

// ---- running ----------------------------------------------------------------------------------------------------

export function chromePath() {
  if (process.env.PLAYWRIGHT_CHROMIUM) return process.env.PLAYWRIGHT_CHROMIUM;
  const root = join(homedir(), '.cache/ms-playwright');
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
  for (const d of dirs) { const p = join(root, d, 'chrome-linux64/chrome'); if (existsSync(p)) return p; }
  return undefined;
}

async function download(url, dir) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; JustNowBrandCapture)' } });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0];
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' }[type];
    const buf = Buffer.from(await res.arrayBuffer());
    if (!ext || buf.length < 200 || buf.length > 2_000_000) return null;
    const file = `logo.${ext}`;
    writeFileSync(join(dir, file), buf);
    return file;
  } catch { return null; }
}

/** Capture one site. `dir` receives brand.json and brand/. */
export async function captureBrand(siteUrl, dir) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' })).newPage();
    await page.goto(siteUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await page.evaluate(async () => { for (let y = 0; y < 3000; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); });
    await page.waitForTimeout(500);
    const gate = await page.evaluate(() => `${document.title} ${document.body?.innerText?.slice(0, 600) ?? ''}`);
    if (BOT_CHECK.test(gate)) throw new Error('the page is behind a bot check (not bypassed): do this one by hand, or skip it');
    const raw = await page.evaluate(readPage);
    const landed = new URL(page.url()).hostname.replace(/^www\./, ''), asked = new URL(siteUrl).hostname.replace(/^www\./, '');
    const assets = join(dir, 'brand');
    mkdirSync(assets, { recursive: true });
    await page.screenshot({ path: join(assets, 'home.png') });

    for (const info of [raw.body, raw.heading]) info.google ??= await googleFontUrl(info.family);
    const { fields, notes } = buildBrand(raw);
    if (landed !== asked) notes.push(`the address redirected to ${landed}: check that this is still their site before using the brand`);
    for (const url of [raw.logo, raw.ogImage, raw.iconUrl].filter(Boolean)) {
      const file = await download(url, assets);
      if (file) { fields.logo_url = url; fields.logo_file = `brand/${file}`; if (url !== raw.logo) notes.push(`no logo image in the header; using ${url === raw.ogImage ? 'the social share image' : 'the site icon'}`); break; }
    }
    if (!fields.logo_file) notes.push('no logo image found (it may be inline SVG or a background image): add one by hand as brand/logo.png');
    return { site_url: siteUrl, page_title: raw.title, captured_at: new Date().toISOString(), ...fields, notes };
  } finally {
    await browser.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = cliArgs();
  const jobs = args.val('--url')
    ? [{ url: args.val('--url'), dir: args.val('--out') ?? process.cwd() }]
    : args.slugs.map((slug) => ({ slug, url: readJson(join(workDir(slug), 'widget.json')).site_url, dir: workDir(slug) }));
  if (!jobs.length) { console.error('Pass --slug <slug>[,slug] (needs work/{slug}/widget.json) or --url <site> --out <dir>.'); process.exit(2); }
  let failed = 0;
  for (const { slug, url, dir } of jobs) {
    try {
      const brand = await captureBrand(url, dir);
      const overrideFile = join(dir, 'brand.override.json');
      const final = existsSync(overrideFile) ? { ...brand, ...readJson(overrideFile), overridden: Object.keys(readJson(overrideFile)) } : brand;
      writeJson(join(dir, 'brand.json'), final);
      console.log(`BRAND ${slug ?? url}  accent ${final.accent} on ${final.on_accent}, text-accent ${final.accent_text}, radius ${final.radius_px}px, font ${final.font_body.split(',')[0]}, logo ${final.logo_file ?? 'none'}`);
      for (const n of final.notes) console.log(`  note: ${n}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${slug ?? url}  ${e.message.split('\n')[0]}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}
