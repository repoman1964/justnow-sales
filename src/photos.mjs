// How old are the photos in a prospect's gallery? Part of the JUSTNOW prospecting tool. Three free signals per photo, best first:
//   1. WordPress upload path: /wp-content/uploads/2021/05/x.jpg was uploaded in May 2021. Exact and free (no request).
//   2. Camera date: EXIF DateTimeOriginal in the first 64 KB of the file, when the builder kept it. One small request per photo.
//   3. Wayback Machine: when archive.org first captured the photo's address. Free but slow (about 1 request a second, politely),
//      so it only runs for prospects with no WordPress dates. A photo it never captured is unknown, not stale.
// The gallery's freshness date is the newest date any photo has.

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const SKIP = /\.svg(\?|$)|\.gif(\?|$)|^data:|logo|icon|favicon|sprite|badge|placeholder|spacer|avatar|google|facebook|yelp|bbb|angi|homeadvisor|thumbtack|nextdoor/i;

/** The photo addresses on a page (img src, data-src, the first srcset entry), absolute, de-duplicated, logos and icons left out. */
export function galleryImages(html, baseUrl, max = 40) {
  const raw = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const attr = (name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, 'i'))?.[1];
    const src = attr('data-src') ?? attr('data-lazy-src') ?? attr('src') ?? attr('srcset')?.split(',')[0].trim().split(/\s+/)[0];
    if (src) raw.push(src);
  }
  const out = [];
  for (const s of raw) {
    if (SKIP.test(s)) continue;
    let u;
    try { u = new URL(s.replace(/&amp;/g, '&'), baseUrl).href; } catch { continue; }
    // WordPress resizes: drop "-300x200" so the full photo and its thumbnails count once.
    const key = u.replace(/-\d{2,4}x\d{2,4}(?=\.\w+($|\?))/, '');
    if (!out.some((o) => o.key === key)) out.push({ url: u, key });
    if (out.length >= max) break;
  }
  return out.map((o) => o.url);
}

/** "…/wp-content/uploads/2021/05/drive.jpg" -> 2021-05-01; null when the address has no upload month. */
export function wpUploadDate(url) {
  const m = url.match(/\/wp-content\/uploads\/((?:19|20)\d{2})\/(0[1-9]|1[0-2])\//);
  return m ? `${m[1]}-${m[2]}-01` : null;
}

/** The earliest EXIF-style timestamp ("2023:06:14 10:22:01") in the first bytes of an image file, as YYYY-MM-DD, or null. */
export function exifDate(buf, today = new Date()) {
  const s = Buffer.from(buf).toString('latin1');
  let best = null;
  for (const m of s.matchAll(/((?:19|20)\d{2}):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) [0-2]\d:[0-5]\d:[0-5]\d/g)) {
    const d = `${m[1]}-${m[2]}-${m[3]}`;
    if (Date.parse(d) > today.getTime() || m[1] < '2000') continue;
    if (best == null || d < best) best = d; // earliest: DateTimeOriginal comes before any later edit time
  }
  return best;
}

/** First 64 KB of the photo, read for its camera date. Null on any failure. */
export async function fetchExifDate(url, today = new Date()) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-65535' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const chunks = [];
    let n = 0;
    while (n < 65_536) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      n += value.length;
    }
    reader.cancel().catch(() => {});
    return exifDate(Buffer.concat(chunks), today);
  } catch {
    return null;
  }
}

let lastWayback = 0;
/**
 * When the Wayback Machine first captured `url`, as YYYY-MM-DD; null when it never did (or the lookup failed). One request a
 * second at most, with one slow retry on a 429, so a whole run stays polite to archive.org.
 */
export async function waybackFirstSeen(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const wait = lastWayback + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastWayback = Date.now();
    try {
      const q = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url.replace(/^https?:\/\//, ''))}&output=json&fl=timestamp&limit=1`;
      const res = await fetch(q, { headers: { 'User-Agent': 'justnow-prospecting/1.0' }, signal: AbortSignal.timeout(20_000) });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 30_000)); continue; }
      if (!res.ok) return null;
      const rows = await res.json().catch(() => []);
      const ts = rows?.[1]?.[0]; // rows[0] is the header row
      return ts ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Dates for a gallery's photos: WordPress paths first, then camera dates, then (only when no WordPress date was found and
 * `wayback` is on) first capture. Checks at most `sample` photos for the slow signals.
 * Returns { newest, source, dated, checked, perPhoto: [{ url, date, source }] }.
 */
export async function photoDates(images, { today = new Date(), wayback = true, sample = 8, exif = fetchExifDate, firstSeen = waybackFirstSeen } = {}) {
  const perPhoto = images.map((url) => ({ url, date: wpUploadDate(url), source: wpUploadDate(url) ? 'wordpress' : null }));
  const anyWp = perPhoto.some((p) => p.date);
  const rest = perPhoto.filter((p) => !p.date).slice(0, sample);
  await Promise.all(rest.map(async (p) => {
    const d = await exif(p.url, today);
    if (d) { p.date = d; p.source = 'camera'; }
  }));
  if (wayback && !anyWp) {
    for (const p of rest.filter((x) => !x.date)) { // one at a time: waybackFirstSeen paces itself
      const d = await firstSeen(p.url);
      if (d) { p.date = d; p.source = 'wayback'; }
    }
  }
  const dated = perPhoto.filter((p) => p.date);
  const newest = dated.sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
  return { newest: newest?.date ?? null, source: newest?.source ?? null, dated: dated.length, checked: anyWp ? images.length : rest.length, perPhoto };
}
