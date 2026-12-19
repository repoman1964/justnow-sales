// The JUSTNOW prospecting tool: reads a prospect's homepage HTML for the "good site, but static" signals. analyzeSite is pure (tested); fetchSite does
// one plain GET (no browser, nothing bypassed: a bot-check page comes back as blocked).
import { galleryImages } from './photos.mjs';
import { BOT_CHECK, BUILDERS, COMPETITORS, FIELD_SOFTWARE } from './signals.mjs';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** Visible text: scripts, styles and tags out, entities that matter decoded, whitespace collapsed. */
export function visibleText(html) {
  return html
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&copy;|&#169;|&#xa9;/gi, '©')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The latest year in a copyright line ("© 2019-2023 Acme" -> 2023), or null when there is none. */
export function copyrightYear(text) {
  let best = null;
  for (const m of text.matchAll(/(?:©|copyright)\s*(?:©\s*)?((?:19|20)\d{2})(?:\s*[-–—]\s*((?:19|20)\d{2}))?/gi)) {
    const y = Math.max(Number(m[1]), Number(m[2] ?? 0));
    if (best == null || y > best) best = y;
  }
  return best;
}

/** The newest date written on the page that is not in the future ("Posted Nov 3, 2026", "11/03/2026", "2026-11-03"). */
export function newestDate(text, today = new Date()) {
  const found = [];
  const add = (y, m, d = 1) => {
    const t = Date.UTC(y, m, d);
    if (!Number.isNaN(t) && y >= 2000 && t <= today.getTime()) found.push(t);
  };
  for (const m of text.matchAll(new RegExp(`\\b(${MONTHS})\\.?\\s+(?:(\\d{1,2})(?:st|nd|rd|th)?,?\\s+)?((?:19|20)\\d{2})\\b`, 'gi'))) {
    add(Number(m[3]), MONTH_INDEX[m[1].slice(0, 3).toLowerCase()], m[2] ? Number(m[2]) : 1);
  }
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/((?:19|20)\d{2})\b/g)) add(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
  for (const m of text.matchAll(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/g)) add(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return found.length ? new Date(Math.max(...found)) : null;
}

const hrefs = (html) => [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], text: visibleText(m[2]) }));
/** Words that mark a gallery link or section. preview/mockup.mjs keeps its own copy (GALLERY_WORDS, used inside the page): change both. */
export const GALLERY = /gallery|portfolio|our[- ]work|recent[- ](work|jobs|projects)|projects|before[- ]?(and|&|-)?[- ]?after|case[- ]stud/i;
const STOCK = /unsplash|shutterstock|istockphoto|gettyimages|pexels\.com|stock\.adobe|adobestock|depositphotos|dreamstime|123rf|pixabay|bigstock|(^|[\/_-])stock[-_]?(photo|image)/i;

// Facebook/Instagram links that are not the business's own page: share buttons, plugins, pixels, single posts.
const NOT_PROFILE = /^\/(sharer|share|dialog|plugins|tr|login|policies|privacy|help|hashtag|watch|events|groups|p|reel|reels|stories|explore|accounts)(\/|\.php|$)/i;

/** The business's own Facebook or Instagram page from the homepage links ("https://www.facebook.com/acmewash"), or null. */
export function profileUrl(links, host) {
  for (const l of links) {
    let u;
    try { u = new URL(l.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !(u.hostname === host || u.hostname.endsWith(`.${host}`))) continue;
    if (u.pathname === '/' || NOT_PROFILE.test(u.pathname)) continue;
    if (u.pathname === '/profile.php') return u.searchParams.get('id') ? `https://www.${host}/profile.php?id=${u.searchParams.get('id')}` : null;
    return `https://www.${host}${u.pathname.replace(/\/+$/, '')}`;
  }
  return null;
}

/** Every signal we read from one homepage. `html` is the page source, `url` where it ended up after redirects. */
export function analyzeSite(html, url, today = new Date()) {
  const text = visibleText(html);
  const links = hrefs(html);
  const imgs = [...html.matchAll(/<img\b[^>]*?\s(?:data-)?src\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const builder = BUILDERS.find((b) => b.re.test(html));
  const pick = (map) => Object.entries(map).filter(([, re]) => re.test(html)).map(([name]) => name);
  const galleryLink = links.find((l) => GALLERY.test(l.href) || GALLERY.test(l.text));
  let galleryUrl = null;
  try { if (galleryLink && !/^(#|mailto:|tel:|javascript:)/i.test(galleryLink.href)) galleryUrl = new URL(galleryLink.href, url).href; } catch { /* bad href */ }
  const year = copyrightYear(text);
  const newest = newestDate(text, today);
  return {
    blocked: BOT_CHECK.test(text.slice(0, 3000)) && text.length < 3000,
    https: /^https:/i.test(url),
    mobile: /<meta[^>]+name\s*=\s*["']viewport["']/i.test(html),
    builder: builder?.name ?? 'Custom/unknown',
    customCode: builder?.customCode ?? 'yes',
    copyrightYear: year,
    copyrightStale: year != null && year < today.getUTCFullYear() - 1,
    gallery: Boolean(galleryLink),
    galleryUrl,
    newestDate: newest?.toISOString().slice(0, 10) ?? null,
    recentDated: newest != null && today.getTime() - newest.getTime() <= 90 * 86_400_000,
    stockPhotos: imgs.filter((s) => STOCK.test(s)).length,
    facebook: links.some((l) => /facebook\.com\//i.test(l.href)),
    instagram: links.some((l) => /instagram\.com\//i.test(l.href)),
    facebookUrl: profileUrl(links, 'facebook.com'),
    instagramUrl: profileUrl(links, 'instagram.com'),
    competitors: pick(COMPETITORS),
    fieldSoftware: pick(FIELD_SOFTWARE),
    words: text.split(' ').length,
  };
}

/**
 * The gallery page: is it stale (nothing dated in the last 90 days), stock, and does it say where the work was done? The
 * photos' own dates (photos.mjs) are added by score.mjs as `photoNewest`.
 * `places` are the metro's city and neighborhood names (data/*-areas.json). A gallery on the homepage itself is read the same way.
 */
export function analyzeGallery(html, today = new Date(), places = [], baseUrl = 'https://example.invalid/') {
  const text = visibleText(html);
  const imgs = [...html.matchAll(/<img\b[^>]*?\s(?:data-)?src\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const newest = newestDate(text, today);
  const lower = text.toLowerCase();
  const local = [...new Set(places.filter((p) => new RegExp(`\\b${p.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)))];
  return {
    images: imgs.length,
    stockPhotos: imgs.filter((s) => STOCK.test(s)).length,
    newestDate: newest?.toISOString().slice(0, 10) ?? null,
    recentDated: newest != null && today.getTime() - newest.getTime() <= 90 * 86_400_000,
    localMentions: local.length,
    photoUrls: galleryImages(html, baseUrl),
  };
}

/** GET the homepage (15 s timeout). { ok, status, url, html } or { ok: false, error }. */
export async function fetchSite(rawUrl) {
  try {
    const res = await fetch(rawUrl, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(15_000) });
    const html = await res.text();
    return { ok: res.ok, status: res.status, url: res.url || rawUrl, html };
  } catch (e) {
    return { ok: false, error: e.cause?.code ?? e.name ?? String(e) };
  }
}
