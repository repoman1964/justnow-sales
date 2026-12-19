// The screenshot opener. A headless browser loads the prospect's public homepage, the widget is
// added to that local copy only, and one tall DESKTOP shot (1366 wide) is taken from the top of their homepage down through the
// widget. Their real site is never touched and no copy of it is hosted. Desktop only; no mobile mockups (decided 2026-12-04).
//
// Real photos only: the cards use the niche's example jobs (niches/{niche}/example/jobs.json and images/), each with
// a "Sample" label. A niche with no example job photos is refused, never filled with grey boxes. Pages behind a bot check are
// refused too (nothing is bypassed): do those by hand.
//
// Steps: load and scroll the page so lazy content loads -> hide floating things (chat bubbles, cookie bars, sticky quote
// bars) -> find the hero -> if they already have a gallery, JUSTNOW takes its place: a gallery section on the homepage
// (method "gallery"), else the gallery page their menu links to (method "gallery-page") -> otherwise put the widget right
// after the hero, picked by where things sit on screen, not their order in the code -> shoot from the top down through the widget. When the widget lands wrong (Wix and other grid layouts: not full width), cut
// their page below the hero and splice a separately shot widget image in (method "stitched").
//
// Then it writes a preview page next to the shot, work/{slug}/preview/index.html + preview.jpg (noindex), with the shot,
// a "See the JUSTNOW demo" button (one shared demo, JUSTNOW_DEMO_URL) and the buy button (STRIPE_WIDGET_LINK). Nothing is
// uploaded: send the shot, or host the folder, by hand. No customer record is made in the product. Look at every shot before it is sent: roughly 1 in 4
// needs a tweak, usually the cut point (--cut <px> forces it).
//
// Needs work/{slug}/widget.json (preview/prepare.mjs) and brand.json (preview/brand.mjs). The widget's look comes from
// vendor/widget-client.js, a copy of the product's browser code (see vendor/README.md).
// Usage: node preview/mockup.mjs --slug <slug> [--cut <px>] [--stitch] [--no-gallery]
//   --no-gallery  ignore any gallery they have and put the widget after the hero
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { cliArgs, loadEnv, niche, readJson, widgetPaymentLink, workDir, writeJson } from '../lib.mjs';
import { widgetScript } from '../vendor/widget-client.js';
import { BOT_CHECK, chromePath } from './brand.mjs';
import { buildConfig } from './config.mjs';

export const WIDTH = 1366;
const FAKE = 'https://mockup.justnow.invalid';
// What a gallery is called: a heading on the homepage, or a menu link to its own page. The same words as the prospect
// scorer's gallery check (prospects/site.mjs GALLERY); keep the two in step.
export const GALLERY_WORDS = /gallery|portfolio|our[- ]work|recent[- ](work|jobs|projects)|projects|before[- ]?(and|&|-)?[- ]?after|case[- ]stud/i;
// A gallery replaced further down than this is shot from just above it, not from the top of the page.
const MAX_SHOT = 5000;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

/** The niche's example jobs as sample jobs for this customer: their areas, dated a few days back so the badges show. */
export function sampleJobs(example, widget, today = new Date()) {
  const ago = [2, 5, 9, 13];
  return example.filter((j) => j.photos?.length).slice(0, 4).map((j, i) => {
    const { place, source, ...rest } = j;
    const area = widget.areas[i % widget.areas.length];
    return {
      ...rest,
      area: area.slug,
      date: new Date(today.getTime() - ago[i] * 86_400_000).toISOString().slice(0, 10),
      photos: j.photos.map((p) => ({ ...p, src: `jobs/${basename(p.src).replace(/\.\w+$/, '')}.jpg` })),
      source: 'owner',
    };
  });
}

// ---- in the page ------------------------------------------------------------------------------------------------------

/** Hide what floats over the page: fixed or sticky things that are not a top bar, and chat launchers. Returns how many. */
function hideFloaters(width) {
  let n = 0;
  const kill = (e) => { e.style.setProperty('display', 'none', 'important'); n++; };
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    const r = e.getBoundingClientRect();
    const topBar = r.top <= 10 && r.width >= width * 0.8 && r.height <= 160;
    if (!topBar) kill(e);
  }
  for (const e of document.querySelectorAll('iframe[src*="chat"], iframe[title*="chat" i], [id*="hubspot-messages"], [id*="intercom"], [class*="intercom"], [id*="tawk"], [id*="drift"], [id*="wixchat" i], [class*="chat-widget" i], [id*="cookie" i], [class*="cookie-banner" i], [class*="wsite-chat" i], [class*="godaddy-chat" i]')) { if (e.style.display !== 'none') kill(e); }
  return n;
}

/** Where the hero ends and what its parent is: the section list of the page, then the first tall section that reaches below the fold. */
function findHero() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.height > 40 && r.width > 0 && getComputedStyle(e).display !== 'none'; };
  const real = (e) => !/^(SCRIPT|STYLE|LINK|NOSCRIPT|TEMPLATE)$/.test(e.tagName) && vis(e);
  const abs = (e) => { const r = e.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, height: r.height }; };
  // Walk down: a wrapper holding the whole page (one tall child, or one that fills most of it) is not the hero, its first section is.
  let c = document.body, hero = null;
  for (let i = 0; i < 10; i++) {
    const kids = [...c.children].filter(real);
    if (!kids.length) break;
    const cand = kids.find((e) => { const a = abs(e); return a.height >= 250 && a.bottom > 450; }) ?? kids[0];
    const inner = [...cand.children].filter(real);
    hero = cand;
    if (abs(cand).height > 1100 && inner.length >= 1) { c = cand; continue; }
    break;
  }
  if (!hero) return null;
  hero.setAttribute('data-jn-hero', '1');
  return { bottom: Math.round(abs(hero).bottom), tag: hero.tagName.toLowerCase() };
}

/** Put the mount point right after the hero, and say whether the widget would sit full width below it. */
function mountAfterHero() {
  const hero = document.querySelector('[data-jn-hero]');
  const d = document.createElement('div');
  d.id = 'justnow';
  hero.after(d);
  return true;
}

/**
 * An existing gallery section on this page: a heading (or id/class) that says gallery, portfolio, our work, projects ...,
 * whose section holds at least 3 photos. On a gallery page of its own (`grid`), the block with the most photos instead.
 * Marks it data-jn-gallery and returns where it is, or null. `below`: only below this (the hero's bottom on the homepage).
 */
function findGallery({ words, width, below = 0, grid = false }) {
  const re = new RegExp(words, 'i');
  const abs = (e) => { const r = e.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, width: r.width, height: r.height }; };
  // Every photo on the page, once: an <img>, or a box with a background image and no <img> in it, at least 80x60.
  const big = (e) => { const r = e.getBoundingClientRect(); return r.width >= 80 && r.height >= 60 && getComputedStyle(e).visibility !== 'hidden'; };
  const photos = [...document.querySelectorAll('img')].filter(big);
  for (const e of document.querySelectorAll('body *')) {
    if (e.tagName !== 'IMG' && !e.querySelector('img') && /url\(/.test(getComputedStyle(e).backgroundImage) && big(e)) photos.push(e);
  }
  const pics = (e) => photos.filter((p) => e.contains(p)).length;
  const ok = (e) => { const a = abs(e); return a.top >= below - 5 && a.width >= width * 0.55 && a.height < 4000 && e !== document.body && !e.querySelector('[data-jn-hero]'); };
  let found = null;
  if (!grid) {
    const marks = [...document.querySelectorAll('h1, h2, h3, h4, [id], [class]')]
      .filter((e) => (/^H\d$/.test(e.tagName) ? e.textContent.trim().length < 80 && re.test(e.textContent) : re.test(`${e.id} ${typeof e.className === 'string' ? e.className : ''}`)))
      .filter((e) => !e.closest('header, nav, footer'));
    for (const m of marks) {
      let c = m;
      for (let i = 0; i < 8 && c && c !== document.body; i++, c = c.parentElement) {
        if (abs(c).height > 4000 || c.querySelector('[data-jn-hero]')) break;
        if (pics(c) >= 3 && ok(c)) { found = c; break; }
      }
      if (found) break;
    }
  } else {
    // The block with the most photos; of blocks with the same count, the outermost one that is still not the whole page.
    let best = null, bestN = 3;
    for (const e of document.querySelectorAll('main *, body > *, section, article, div')) {
      if (e.closest('header, nav, footer') || !ok(e)) continue;
      const n = pics(e);
      if (n > bestN || (n === bestN && best && e.contains(best))) { best = e; bestN = n; }
    }
    found = best;
  }
  if (!found) return null;
  found.setAttribute('data-jn-gallery', '1');
  const a = abs(found);
  return { top: Math.round(a.top), bottom: Math.round(a.bottom), width: Math.round(a.width), photos: pics(found) };
}

/** Put the mount point where the gallery was, and hide the gallery. */
function mountInGallery() {
  const g = document.querySelector('[data-jn-gallery]');
  const d = document.createElement('div');
  d.id = 'justnow';
  g.before(d);
  g.style.setProperty('display', 'none', 'important');
  return true;
}

/** Undo mountInGallery, so the page is as it was (the after-hero insert then runs on it). */
function unmountGallery() {
  document.getElementById('justnow')?.remove();
  const g = document.querySelector('[data-jn-gallery]');
  if (g) { g.style.removeProperty('display'); g.removeAttribute('data-jn-gallery'); }
}

/** Every link on the page: [{ href, text, nav }] (nav: in the header or menu). */
function pageLinks() {
  return [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: a.textContent.trim().slice(0, 80), nav: Boolean(a.closest('header, nav, [role="navigation"], [class*="menu" i]')) }));
}

function widgetRect() {
  const h = document.getElementById('justnow');
  const sec = h?.shadowRoot?.querySelector('.w');
  if (!sec) return null;
  const r = sec.getBoundingClientRect();
  return { left: r.left, width: r.width, top: r.top + scrollY, bottom: r.bottom + scrollY };
}

// ---- running ----------------------------------------------------------------------------------------------------------

/**
 * The link to their gallery page, from the homepage's links: same site, not the homepage itself, words from GALLERY_WORDS in
 * its text or path. Menu links first. Null when there is none.
 */
export function galleryLink(links, homeUrl) {
  const home = new URL(homeUrl);
  const strip = (u) => `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  const hits = [];
  for (const l of links) {
    let u;
    try { u = new URL(l.href, home); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, '') !== home.hostname.replace(/^www\./, '')) continue;
    if (strip(u) === strip(home)) continue; // an anchor on the homepage itself: that gallery is found on the homepage
    if (!GALLERY_WORDS.test(l.text) && !GALLERY_WORDS.test(decodeURIComponent(u.pathname))) continue;
    u.hash = '';
    hits.push({ url: u.href, nav: Boolean(l.nav) });
  }
  return (hits.find((h) => h.nav) ?? hits[0])?.url ?? null;
}

/** Load a page like a visitor: wait for it, refuse a bot check, scroll so lazy content loads, hide what floats over it. */
async function openPage(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  const gate = await page.evaluate(() => `${document.title} ${document.body?.innerText?.slice(0, 600) ?? ''}`);
  if (BOT_CHECK.test(gate)) throw new Error('the page is behind a bot check (not bypassed): do this one by hand, or skip it');
  await page.evaluate(async () => { const h = Math.min(document.documentElement.scrollHeight, 6000); for (let y = 0; y < h; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 100)); } scrollTo(0, 0); });
  await page.waitForTimeout(600);
  await page.evaluate(hideFloaters, WIDTH);
}

/**
 * Put the widget where the gallery on this page is and shoot it. Null (and the page as it was) when there is no gallery, or
 * the widget would sit too narrow there.
 */
async function shootInGallery(page, config, file, { below = 0, grid = false } = {}) {
  const g = await page.evaluate(findGallery, { words: GALLERY_WORDS.source, width: WIDTH, below, grid });
  if (!g) return null;
  await page.evaluate(mountInGallery);
  await page.evaluate(widgetScript(config));
  await widgetLoaded(page);
  await page.waitForTimeout(400);
  const rect = await page.evaluate(widgetRect);
  if (!rect || rect.width < WIDTH * 0.55) {
    await page.evaluate(unmountGallery);
    return null;
  }
  const bottom = Math.round(rect.bottom);
  const top = bottom <= MAX_SHOT ? 0 : Math.max(0, Math.round(rect.top) - 700);
  // Open the window to the whole shot first: a full-page shot resizes it, the widget redraws its cards for the new size, and
  // their photos would still be loading in the picture.
  await page.setViewportSize({ width: WIDTH, height: bottom });
  await page.waitForFunction(() => [...document.getElementById('justnow').shadowRoot.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const buf = await page.screenshot({ clip: { x: 0, y: top, width: WIDTH, height: bottom - top } });
  await sharp(buf).jpeg({ quality: 88 }).toFile(file);
  return { gallery: g, widget_rect: rect, shot_top: top, widget_bottom: bottom };
}

/** Route the widget's data and photos so the page needs no network for them. */
async function serveSamples(context, jobs, imageDir) {
  await context.route(`${FAKE}/**`, (route) => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*' };
    if (u.pathname.endsWith('/jobs.json')) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(jobs) });
    const name = basename(u.pathname).replace(/-640\.jpg$/, '').replace(/\.jpg$/, '');
    const file = join(imageDir, `${name}.webp`);
    if (!existsSync(file)) return route.fulfill({ status: 404, headers: cors, body: '' });
    return route.fulfill({ status: 200, contentType: 'image/webp', headers: cors, body: readFileSync(file) });
  });
}

/** Wait for the widget's cards, then load every photo now: lazy images below the fold would otherwise never load for a screenshot. */
async function widgetLoaded(page) {
  await page.waitForFunction(() => document.getElementById('justnow')?.shadowRoot?.querySelectorAll('img').length > 0, null, { timeout: 15000 });
  await page.evaluate(() => document.getElementById('justnow').shadowRoot.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; }));
  // Far down the page (a gallery's place), lazy photos only start once they are near the screen: bring the widget into view.
  await page.evaluate(() => document.getElementById('justnow').scrollIntoView({ block: 'center' }));
  await page.waitForFunction(() => [...document.getElementById('justnow').shadowRoot.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  await page.evaluate(() => scrollTo(0, 0));
}

async function shootWidgetAlone(browser, config, jobs, imageDir, bg) {
  const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 900 }, bypassCSP: true });
  await serveSamples(ctx, jobs, imageDir);
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><html><body style="margin:0;background:${bg}"></body></html>`);
  await page.evaluate(widgetScript(config));
  await widgetLoaded(page);
  await page.waitForTimeout(300);
  const buf = await page.locator('#justnow').screenshot();
  await ctx.close();
  return buf;
}

/** Make the mockup for one customer. Returns { file, method, heroBottom, widgetBottom, ... }. */
export async function makeMockup(slug, { cut, forceStitch = false, noGallery = false } = {}) {
  const dir = workDir(slug);
  const widget = readJson(join(dir, 'widget.json'));
  if (!existsSync(join(dir, 'brand.json'))) throw new Error(`No work/${slug}/brand.json: run preview/brand.mjs --slug ${slug} first.`);
  const brand = readJson(join(dir, 'brand.json'));
  const n = niche(widget.niche);
  const example = existsSync(n.example) ? readJson(n.example) : [];
  const imageDir = n.images;
  const jobs = sampleJobs(example, widget);
  if (!jobs.length || !jobs.every((j) => j.photos.every((p) => existsSync(join(imageDir, `${basename(p.src, '.jpg')}.webp`))))) {
    throw new Error(`The ${n.name} niche has no example job photos (niches/${n.name}/example/jobs.json + images/). No mockup without real photos: add a set first.`);
  }
  const config = { ...buildConfig(widget, brand), slug, base: FAKE, sample: true };
  const out = join(dir, 'mockup');
  mkdirSync(out, { recursive: true });
  const file = join(out, 'desktop.jpg');
  const done = (meta) => {
    const m = { ...meta, site_url: widget.site_url, made_at: new Date().toISOString() };
    writeJson(join(out, 'meta.json'), m);
    return { file, ...m };
  };

  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 900 }, userAgent: UA, bypassCSP: true });
    await serveSamples(ctx, jobs, imageDir);
    const page = await ctx.newPage();
    await openPage(page, widget.site_url);
    const hero = await page.evaluate(findHero);
    if (!hero) throw new Error('could not find the hero section on this page');

    // They already have a gallery: JUSTNOW takes its place. First one on the homepage, then the gallery page their menu links to.
    if (!noGallery && !forceStitch && cut == null) {
      const home = await shootInGallery(page, config, file, { below: hero.bottom });
      if (home) return done({ method: 'gallery', hero_bottom: hero.bottom, hero_tag: hero.tag, ...home });
      const link = galleryLink(await page.evaluate(pageLinks), page.url());
      if (link) {
        const gp = await ctx.newPage();
        try {
          await openPage(gp, link);
          const shot = await shootInGallery(gp, config, file, { grid: true });
          if (shot) return done({ method: 'gallery-page', gallery_url: link, hero_bottom: hero.bottom, hero_tag: hero.tag, ...shot });
        } catch (e) {
          console.warn(`gallery page ${link}: ${e.message}; putting the widget after the hero instead`);
        } finally {
          await gp.close();
        }
      }
    }
    const heroBottom = cut ?? hero.bottom;

    // Their page down to the hero, as it is, for the stitched version.
    const topShot = await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: WIDTH, height: heroBottom } });

    await page.evaluate(mountAfterHero);
    await page.evaluate(widgetScript(config));
    await widgetLoaded(page);
    await page.waitForTimeout(400);
    const rect = await page.evaluate(widgetRect);
    const fits = rect && rect.width >= WIDTH * 0.85 && rect.left <= WIDTH * 0.08 && rect.top >= hero.bottom - 8 && rect.top <= hero.bottom + 40;

    let method, widgetBottom;
    if (fits && !forceStitch && cut == null) {
      method = 'inserted';
      widgetBottom = Math.round(rect.bottom);
      const buf = await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: WIDTH, height: widgetBottom } });
      await sharp(buf).jpeg({ quality: 88 }).toFile(file);
    } else {
      method = 'stitched';
      const wbuf = await shootWidgetAlone(browser, config, jobs, imageDir, brand.bg ?? '#ffffff');
      const wm = await sharp(wbuf).metadata();
      await sharp({ create: { width: WIDTH, height: heroBottom + wm.height, channels: 3, background: brand.bg ?? '#ffffff' } })
        .composite([{ input: topShot, top: 0, left: 0 }, { input: wbuf, top: heroBottom, left: Math.round((WIDTH - wm.width) / 2) }])
        .jpeg({ quality: 88 }).toFile(file);
      widgetBottom = heroBottom + wm.height;
    }
    return done({ method, hero_bottom: heroBottom, hero_tag: hero.tag, widget_bottom: widgetBottom, widget_rect: rect });
  } finally {
    await browser.close();
  }
}

// ---- the private preview page -----------------------------------------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The preview page: the shot, the shared demo link and the buy button. noindex. */
export function previewPage({ business, siteUrl, demoUrl, buyUrl, method = 'inserted' }) {
  const where = method === 'gallery' ? 'in place of the gallery on their homepage' : method === 'gallery-page' ? 'in place of the gallery on their gallery page' : 'added below the top banner';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>JUSTNOW for ${esc(business)}</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2937;background:#f6f7f9;line-height:1.5}
.w{max-width:1100px;margin:0 auto;padding:28px 16px 56px}
h1{font-size:1.75rem;margin:0 0 8px}p{margin:0 0 14px}
.shot{border:1px solid #d6d9de;border-radius:10px;overflow:hidden;background:#fff;margin:18px 0}
.shot img{display:block;width:100%;height:auto}
.cap{font-size:14px;color:#556}
.btns{display:flex;flex-wrap:wrap;gap:12px;margin-top:20px}
.b{display:inline-block;padding:13px 22px;border-radius:8px;font-weight:700;text-decoration:none;border:2px solid #1d4ed8}
.p{background:#1d4ed8;color:#fff}.s{color:#1d4ed8;background:#fff}
</style></head><body><div class="w">
<h1>Fresh jobs on ${esc(business)}'s website</h1>
<p>This is what JUSTNOW would look like on <a href="${esc(siteUrl)}">${esc(siteUrl.replace(/^https?:\/\//, ''))}</a>. Your owner snaps photos after a job; the section updates itself, in your colors.</p>
<div class="shot"><img src="preview.jpg" alt="${esc(business)}'s ${method === 'gallery-page' ? 'gallery page' : 'homepage'} with a JUSTNOW section ${where}"></div>
<p class="cap">A mockup: your real site is untouched. The jobs shown are samples; yours will show your own work as you post it.</p>
<div class="btns">${demoUrl ? `<a class="b p" href="${esc(demoUrl)}">See the JUSTNOW demo</a>` : ''}${buyUrl ? `<a class="b s" href="${esc(buyUrl)}">Add it to my site</a>` : ''}</div>
</div></body></html>`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  const args = cliArgs();
  const [slug] = args.slugs;
  if (!slug) { console.error('Pass --slug <slug>.'); process.exit(2); }
  if (!existsSync(join(workDir(slug), 'widget.json'))) { console.error(`No work/${slug}/widget.json: run preview/prepare.mjs --place <place_id> first.`); process.exit(1); }
  let res;
  try {
    res = await makeMockup(slug, { cut: args.val('--cut') ? Number(args.val('--cut')) : undefined, forceStitch: args.has('--stitch'), noGallery: args.has('--no-gallery') });
  } catch (e) { console.error(`MOCKUP FAILED ${slug}: ${e.message}`); process.exit(1); }
  const how = res.method.startsWith('gallery')
    ? `in place of their gallery (${res.gallery.photos} photos)${res.gallery_url ? ` on ${res.gallery_url}` : ' on the homepage'}`
    : `hero ends at ${res.hero_bottom}px (${res.hero_tag})`;
  console.log(`MOCKUP ${slug}  ${res.method}, ${how}, ${WIDTH}x${res.widget_bottom}\n  ${res.file}\n  Look at it before it goes out. ${res.method.startsWith('gallery') ? 'Wrong section taken for a gallery? --no-gallery.' : 'Cut point wrong? --cut <px>; widget misplaced? --stitch.'}`);
  const widget = readJson(join(workDir(slug), 'widget.json'));
  const demoUrl = process.env.JUSTNOW_DEMO_URL || null;
  if (!widgetPaymentLink(slug)) console.warn('STRIPE_WIDGET_LINK is not set in .env: the preview page has no buy button.');
  if (!demoUrl) console.warn('JUSTNOW_DEMO_URL is not set in .env: the preview page has no demo button.');
  const dir = join(workDir(slug), 'preview');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), previewPage({ business: widget.business, siteUrl: widget.site_url, demoUrl, buyUrl: widgetPaymentLink(slug), method: res.method }));
  await sharp(res.file).toFile(join(dir, 'preview.jpg'));
  console.log(`PREVIEW ${join(dir, 'index.html')}  (open it to check; send the shot or host the folder by hand)`);
}
