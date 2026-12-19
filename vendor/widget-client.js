// The JUSTNOW widget's browser code (Phase 4). The Worker (worker.js, host justnow.callcatcher.site) serves
// /{slug}.js as widgetScript(config): this code with the customer's config (brand, business, where the jobs live)
// baked in. One file, no framework. It draws into a Shadow DOM so the host page's CSS can't break it and ours can't leak.
//
// Kept as a string, like post-page.js, so the Worker bundle never rewrites it. Inside the string: no backticks and no
// dollar-brace, since it is String.raw (backslashes stay as written).
//
// config: { slug, base, business, phone, site_url, areas: {slug: name}, pages, brand: {accent, on_accent, accent_text, text, bg,
//           radius_px, font_body, font_heading, fonts_google_url}, pages_url, sample }
//   sample  true for the screenshot opener (widget/mockup.mjs): every card carries a "Sample" label
//   base   https://justnow.callcatcher.site: jobs.json is at {base}/{slug}/jobs.json and photos at {base}/{slug}/{src}
//   pages_url  where the job pages are (their jobs.theirbusiness.com, else {base}/{slug}): cards link to {pages_url}/{job slug}
const CLIENT = String.raw`
(function (C) {
  var MOUNT = 'justnow';
  var FRESH_DAYS = 60, DAY = 86400000;
  var B = C.brand || {};

  // One widget per page, even if the tag is pasted twice.
  var host = document.getElementById(MOUNT);
  if (host && host.getAttribute('data-jn-ready')) return;
  if (!host) {
    host = document.createElement('div');
    host.id = MOUNT;
    var me = document.currentScript;
    if (me && me.parentNode) me.parentNode.insertBefore(host, me); else document.body.appendChild(host);
  }
  host.setAttribute('data-jn-ready', '1');

  // Fonts: @font-face is ignored inside a shadow tree, so the stylesheet goes in the page's head; the family name then works inside.
  if (B.fonts_google_url && !document.querySelector('link[data-jn-font]')) {
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = B.fonts_google_url; l.setAttribute('data-jn-font', '1');
    document.head.appendChild(l);
  }

  var root = host.attachShadow({ mode: 'open' });
  var css =
    ':host{display:block;all:initial;display:block}' +
    '*,*::before,*::after{box-sizing:border-box}' +
    '.w{--accent:' + (B.accent || '#1d4ed8') + ';--on:' + (B.on_accent || '#fff') + ';--link:' + (B.accent_text || B.accent || '#1d4ed8') +
      ';--text:' + (B.text || '#1f2937') + ';--bg:' + (B.bg || '#fff') + ';--r:' + (B.radius_px == null ? 8 : B.radius_px) + 'px;' +
      'font-family:' + (B.font_body || 'system-ui,sans-serif') + ';color:var(--text);background:var(--bg);padding:48px 16px;line-height:1.5}' +
    '.in{max-width:1200px;margin:0 auto}' +
    '.top{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;justify-content:space-between;margin-bottom:28px}' +
    '.lab{display:block;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--link);margin:0 0 8px}' +
    'h2{font-family:' + (B.font_heading || B.font_body || 'inherit') + ';font-size:clamp(1.75rem,4vw,2.375rem);line-height:1.15;margin:0 0 10px;color:var(--text)}' +
    'h2 em{font-style:italic;color:var(--link)}' +
    '.sub{margin:0;max-width:640px;font-size:1.0625rem;opacity:.8}' +
    '.all{font-weight:600;color:var(--link);text-decoration:none;border:1px solid currentColor;border-radius:var(--r);padding:10px 16px}' +
    '.all:hover,.all:focus-visible{background:var(--accent);color:var(--on);border-color:var(--accent)}' +
    '.track{display:flex;gap:20px;overflow-x:auto;scroll-snap-type:x mandatory;padding:2px 2px 6px;scrollbar-width:none;list-style:none;margin:0}' +
    '.track::-webkit-scrollbar{display:none}' +
    '.track:focus-visible{outline:2px solid var(--link);outline-offset:4px}' +
    '.card{flex:0 0 min(80%,320px);scroll-snap-align:start;display:flex;flex-direction:column;overflow:hidden;background:var(--bg);color:inherit;text-decoration:none;' +
      'border:1px solid rgba(127,127,127,.28);border-radius:var(--r);box-shadow:0 1px 3px rgba(0,0,0,.08)}' +
    '@media(min-width:720px){.card{flex-basis:calc((100% - 20px)/2)}}' +
    '@media(min-width:1000px){.card{flex-basis:calc((100% - 60px)/4)}}' +
    'a.card:hover,a.card:focus-visible{border-color:var(--accent)}' +
    'a.card:focus-visible{outline:2px solid var(--link);outline-offset:2px}' +
    '.ph{position:relative;aspect-ratio:4/3;background:rgba(127,127,127,.15);display:flex;overflow:hidden}' +
    '.ph img{width:100%;height:100%;object-fit:cover;display:block}' +
    '.ph.ba img{width:50%}' +
    '.tag{position:absolute;bottom:8px;font-size:11px;font-weight:700;background:rgba(0,0,0,.6);color:#fff;border-radius:99px;padding:2px 8px}' +
    '.tag.b{left:8px}.tag.a{right:8px}' +
    '.ago{position:absolute;left:12px;top:12px;font-size:12px;font-weight:700;background:var(--accent);color:var(--on);border-radius:99px;padding:3px 10px}' +
    '.smp{position:absolute;right:12px;top:12px;font-size:12px;font-weight:700;background:rgba(255,255,255,.92);color:#111;border-radius:99px;padding:3px 10px}' +
    '.cnt{position:absolute;right:12px;top:12px;font-size:12px;font-weight:700;background:rgba(0,0,0,.6);color:#fff;border-radius:99px;padding:3px 10px}' +
    '.bd{display:flex;flex-direction:column;gap:6px;padding:16px 18px 18px;flex:1}' +
    '.svc{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--link)}' +
    'h3{font-family:' + (B.font_heading || B.font_body || 'inherit') + ';font-size:1.0625rem;line-height:1.3;margin:0;color:var(--text)}' +
    '.pl{margin:auto 0 0;padding-top:4px;font-size:13px;opacity:.7}' +
    '.nav{display:flex;justify-content:center;gap:12px;margin-top:20px}' +
    '.nav button{width:40px;height:40px;border-radius:50%;border:1px solid rgba(127,127,127,.4);background:var(--bg);color:var(--text);font-size:18px;cursor:pointer}' +
    '.nav button:hover:not(:disabled),.nav button:focus-visible{border-color:var(--accent);color:var(--link)}' +
    '.nav button:disabled{opacity:.35;cursor:default}' +
    '.empty{border:2px dashed rgba(127,127,127,.4);border-radius:var(--r);padding:36px 20px;text-align:center;font-size:1.0625rem;opacity:.85}' +
    '.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    '@media(prefers-reduced-motion:reduce){.track{scroll-behavior:auto}}';

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function ageLabel(date) {
    var p = String(date || '').split('-').map(Number);
    if (p.length !== 3 || !p[0]) return null;
    var t = new Date();
    var days = Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(p[0], p[1] - 1, p[2])) / DAY);
    if (days > FRESH_DAYS || days < 0) return null; // an old date reads as a slow business
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? days + ' days ago' : days < 14 ? 'Last week' : Math.floor(days / 7) + ' weeks ago';
  }
  var url = function (src, thumb) {
    var s = String(src).replace(/^\//, '');
    if (thumb) s = s.replace(/\.jpe?g$/i, '') + '-640.jpg';
    return C.base + '/' + C.slug + '/' + s;
  };
  function img(p, thumb, loading) {
    var i = document.createElement('img');
    i.src = url(p.src, thumb); i.alt = p.alt || ''; i.width = 640; i.height = 480;
    i.loading = loading; i.decoding = 'async';
    return i;
  }

  function card(j) {
    var link = C.pages_url;
    var c = document.createElement(link ? 'a' : 'div');
    c.className = 'card';
    if (link) c.href = C.pages_url + '/' + encodeURIComponent(j.slug);
    c.setAttribute('role', 'listitem');
    var ph = el('div', 'ph');
    var before = j.photos.filter(function (p) { return p.role === 'before'; })[0];
    var after = j.photos.filter(function (p) { return p.role === 'after'; })[0];
    if (before && after) {
      ph.className = 'ph ba';
      ph.appendChild(img(before, true, 'lazy')); ph.appendChild(img(after, true, 'lazy'));
      ph.appendChild(el('span', 'tag b', 'Before')); ph.appendChild(el('span', 'tag a', 'After'));
    } else {
      ph.appendChild(img(j.photos[0], true, 'lazy'));
      if (j.photos.length > 1 && !C.sample) ph.appendChild(el('span', 'cnt', j.photos.length + ' photos'));
    }
    if (C.sample) ph.appendChild(el('span', 'smp', 'Sample'));
    var ago = ageLabel(j.date);
    if (ago) ph.appendChild(el('span', 'ago', ago));
    c.appendChild(ph);
    var bd = el('div', 'bd');
    if (j.service) bd.appendChild(el('span', 'svc', j.service));
    bd.appendChild(el('h3', null, j.title));
    var place = j.place || (j.area && C.areas && C.areas[j.area]);
    if (place) bd.appendChild(el('p', 'pl', place));
    c.appendChild(bd);
    return c;
  }

  var style = document.createElement('style');
  style.textContent = css;
  var w = el('section', 'w');
  w.setAttribute('aria-labelledby', 'jn-h');
  var inner = el('div', 'in');
  var top = el('div', 'top');
  var head = el('div');
  head.appendChild(el('span', 'lab', 'JUSTNOW'));
  var h = el('h2'); h.id = 'jn-h';
  h.appendChild(document.createTextNode('Fresh from '));
  h.appendChild(el('em', null, 'our latest jobs.'));
  head.appendChild(h);
  top.appendChild(head);
  if (C.pages_url) {
    var all = el('a', 'all', 'See all jobs');
    all.href = C.pages_url + '/';
    top.appendChild(all);
  }
  inner.appendChild(top);
  var body = el('div');
  inner.appendChild(body);
  w.appendChild(inner);
  root.appendChild(style);
  root.appendChild(w);

  function empty() {
    body.appendChild(el('p', 'empty', 'Our newest jobs go up here as we finish them.'));
  }
  function draw(jobs) {
    if (!jobs.length) return empty();
    var area = C.areas && C.areas[Object.keys(C.areas)[0]];
    var sub = el('p', 'sub', 'Real work from ' + C.business + (area ? ' around ' + area : '') + ', posted as we finish it.');
    head.appendChild(sub);
    var track = el('div', 'track');
    track.setAttribute('role', 'list');
    track.setAttribute('aria-label', 'Recent jobs');
    track.tabIndex = 0;
    jobs.slice(0, 12).forEach(function (j) {
      track.appendChild(card(j));
    });
    body.appendChild(track);
    if (jobs.length > 1) {
      var nav = el('div', 'nav');
      var prev = el('button', null, '‹'), next = el('button', null, '›');
      prev.type = next.type = 'button';
      prev.setAttribute('aria-label', 'Previous jobs'); next.setAttribute('aria-label', 'Next jobs');
      var step = function () { var f = track.firstElementChild; return (f ? f.offsetWidth : 320) + 20; };
      var sync = function () {
        prev.disabled = track.scrollLeft <= 8;
        next.disabled = track.scrollLeft >= track.scrollWidth - track.clientWidth - 8;
      };
      prev.onclick = function () { track.scrollBy({ left: -step(), behavior: 'smooth' }); };
      next.onclick = function () { track.scrollBy({ left: step(), behavior: 'smooth' }); };
      track.addEventListener('scroll', sync, { passive: true });
      window.addEventListener('resize', sync);
      nav.appendChild(prev); nav.appendChild(next);
      body.appendChild(nav);
      sync();
    }
  }

  fetch(C.base + '/' + C.slug + '/jobs.json', { credentials: 'omit' })
    .then(function (r) { return r.ok ? r.json() : []; })
    .catch(function () { return []; })
    .then(function (jobs) { draw(Array.isArray(jobs) ? jobs : []); });
})
`;

/** The script for one customer: the client above called with their config. */
export function widgetScript(config) {
  // JSON allows U+2028/2029 inside strings but a JS source literal did not always: escape them.
  const json = JSON.stringify(config).replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
  return `/* JUSTNOW */\n${CLIENT.trim()}(${json});\n`;
}

export default CLIENT;
