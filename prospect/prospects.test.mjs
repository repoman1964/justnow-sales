import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGallery, analyzeSite, copyrightYear, newestDate, profileUrl } from './site.mjs';
import { cheapRuleOut, isFranchise, ownDomain, reviewStats, scoreProspect, previewCommand, toCsv } from './score.mjs';
import { merge } from './pull.mjs';
import { exifDate, galleryImages, photoDates, wpUploadDate } from './photos.mjs';

const TODAY = new Date('2026-12-14T12:00:00Z');
const page = (body, head = '<meta name="viewport" content="width=device-width">') => `<html><head>${head}</head><body>${body}</body></html>`;

test('copyright year takes the latest year in a range and ignores other numbers', () => {
  assert.equal(copyrightYear('Call 404-555-2019. © 2019 - 2022 Acme Washing'), 2022);
  assert.equal(copyrightYear('Copyright 2024 Acme'), 2024);
  assert.equal(copyrightYear('All rights reserved'), null);
});

test('newest date skips future dates and reads common formats', () => {
  assert.equal(newestDate('Posted Nov 3, 2026 and 12/01/2026, event Jan 5 2027', TODAY).toISOString().slice(0, 10), '2026-12-01');
  assert.equal(newestDate('Updated 2025-06-30', TODAY).toISOString().slice(0, 10), '2025-06-30');
  assert.equal(newestDate('no dates here', TODAY), null);
});

test('analyzeSite reads builder, gallery, stale copyright, stock photos, socials, competitors and field software', () => {
  const html = page(`
    <link href="/wp-content/themes/x/style.css">
    <a href="/services">Services</a><a href="https://facebook.com/acme">fb</a>
    <img src="https://images.unsplash.com/photo-123.jpg"><footer>&copy; 2021 Acme</footer>
    <iframe src="https://clienthub.getjobber.com/client_hubs/abc/public/work_request/new"></iframe>`);
  const s = analyzeSite(html, 'https://acme.com/', TODAY);
  assert.equal(s.builder, 'WordPress');
  assert.equal(s.gallery, false);
  assert.equal(s.copyrightStale, true);
  assert.equal(s.stockPhotos, 1);
  assert.equal(s.facebook, true);
  assert.equal(s.instagram, false);
  assert.equal(s.facebookUrl, 'https://www.facebook.com/acme');
  assert.equal(s.instagramUrl, null);
  assert.deepEqual(s.fieldSoftware, ['Jobber']);
  assert.deepEqual(s.competitors, []);
  assert.equal(s.mobile && s.https, true);

  const nn = analyzeSite(page('<a href="/our-work">Our Work</a><script src="https://api.sidebox.com/nearbynow.co/x.js"></script>'), 'https://b.com', TODAY);
  assert.equal(nn.gallery, true);
  assert.deepEqual(nn.competitors, ['Nearby Now']);
  assert.equal(analyzeSite('<title>Just a moment...</title>', 'https://c.com', TODAY).blocked, true);
});

test('own domain drops Facebook, Yelp and free builder subdomains', () => {
  assert.equal(ownDomain({ url: 'https://www.AcmeWash.com/' }), 'acmewash.com');
  assert.equal(ownDomain({ url: 'https://facebook.com/acme' }), null);
  assert.equal(ownDomain({ domain: 'acme.wixsite.com' }), null);
  assert.equal(ownDomain({}), null);
});

test('profile links: the business page, not share buttons, pixels or single posts', () => {
  const l = (...hrefs) => hrefs.map((href) => ({ href, text: '' }));
  assert.equal(profileUrl(l('https://www.facebook.com/sharer/sharer.php?u=x', 'https://facebook.com/tr?id=1', 'https://m.facebook.com/AcmeWash/'), 'facebook.com'), 'https://www.facebook.com/AcmeWash');
  assert.equal(profileUrl(l('https://www.facebook.com/profile.php?id=10008&ref=x'), 'facebook.com'), 'https://www.facebook.com/profile.php?id=10008');
  assert.equal(profileUrl(l('https://instagram.com/p/Cx1', 'https://www.instagram.com/acme.wash/?hl=en'), 'instagram.com'), 'https://www.instagram.com/acme.wash');
  assert.equal(profileUrl(l('https://notfacebook.com/acme', '/about'), 'facebook.com'), null);
});

test('cheap rule-outs: no site, few reviews, franchise, chain, location page', () => {
  const base = { name: 'Acme Pressure Washing', url: 'https://acme.com/', votes: 40 };
  assert.equal(cheapRuleOut(base), null);
  assert.equal(cheapRuleOut({ ...base, url: 'https://facebook.com/acme' }), 'no website of its own');
  assert.match(cheapRuleOut({ ...base, votes: 9 }), /only 9/);
  assert.equal(cheapRuleOut({ ...base, name: 'Window Genie of North Atlanta' }), 'franchise');
  assert.match(cheapRuleOut(base, { 'acme.com': 3 }), /chain/);
  assert.equal(cheapRuleOut({ ...base, url: 'https://brand.com/locations/atlanta/' }), 'location page on a brand site');
  assert.match(cheapRuleOut({ ...base, rating: 4.2 }), /rating 4.2/);
  assert.equal(cheapRuleOut({ ...base, rating: 4.3 }), null);
  assert.equal(isFranchise('Stars Cleaning'), false); // word boundaries: no false hits inside words
});

test('review stats count the last 60 days and owner replies', () => {
  const r = reviewStats([
    { timestamp: '2026-12-01 10:00:00 +00:00', owner_answer: 'Thanks!' },
    { timestamp: '2026-11-01 10:00:00 +00:00', owner_answer: null },
    { timestamp: '2026-08-01 10:00:00 +00:00', owner_answer: 'Thank you' },
  ], TODAY);
  assert.equal(r.last60, 2);
  assert.equal(r.newestDays, 13);
  assert.ok(Math.abs(r.replyShare - 2 / 3) < 1e-9);
  assert.equal(reviewStats([], TODAY).newestDays, null);
});

test('gallery page: stale, stock and towns named', () => {
  const g = analyzeGallery('<h2>Driveway in Decatur</h2><p>June 2024</p><img src="/a.jpg"><img src="https://images.pexels.com/b.jpg"><img src="/logo.png">', TODAY, ['Decatur', 'Tucker'], 'https://acme.com/gallery');
  assert.deepEqual(g, { images: 3, stockPhotos: 1, newestDate: '2024-06-01', recentDated: false, localMentions: 1,
    photoUrls: ['https://acme.com/a.jpg', 'https://images.pexels.com/b.jpg'] });
});

test('scoring: ad spend leads, an unclear gallery adds 15, a gallery showing recent local work adds 0', () => {
  const c = { name: 'Acme', rating: 4.8, votes: 120 };
  const busy = { last60: 6, newestDays: 3, replyShare: 0.5 };
  const withGallery = analyzeSite(page('<a href="/gallery">Gallery</a><a href="https://instagram.com/a">ig</a><p>© 2022</p><link href="/wp-content/x.css">'), 'https://a.com', TODAY);
  assert.equal(withGallery.galleryUrl, 'https://a.com/gallery');
  const undated = { images: 20, stockPhotos: 3, newestDate: null, recentDated: false, localMentions: 0 };
  const hot = scoreProspect({ ...c, meta: { count: 3 } }, withGallery, busy, { count: 4 }, undated, null, TODAY);
  assert.deepEqual(hot.parts, { ads: 50, gallery: 15, software: 0, social: 8, reviews: 5 });
  assert.equal(hot.score, 78);
  assert.equal(hot.tier, 'A');
  assert.match(hot.why, /running Google ads; running Facebook\/Instagram ads; gallery: no dates found, stock photos, no towns named/);

  // Spending on both kinds of ads is tier A even with a gallery that already shows recent work.
  const freshLocal = { images: 30, stockPhotos: 0, newestDate: '2026-12-01', localMentions: 4 };
  const spender = scoreProspect({ ...c, meta: { count: 1 } }, withGallery, { last60: 2, newestDays: 3, replyShare: 0 }, { count: 2 }, freshLocal, null, TODAY);
  assert.equal(spender.parts.gallery, 0);
  assert.equal(spender.score, 58); // both ads 50 + social 8: tier B
  assert.match(spender.why, /gallery shows recent real work/);
  const spenderWithGallery = scoreProspect({ ...c, meta: { count: 1 } }, withGallery, busy, { count: 2 }, freshLocal, null, TODAY);
  assert.equal(spenderWithGallery.tier, 'A'); // 50 + 8 + 5

  const noGallery = analyzeSite(page('<p>© 2026</p>'), 'https://b.com', TODAY);
  const quiet = scoreProspect(c, noGallery, { last60: 2, newestDays: 3, replyShare: 0 }, { count: 0 }, null, null, TODAY);
  assert.equal(quiet.parts.gallery, 25);
  assert.equal(quiet.score, 25);
  assert.equal(quiet.tier, 'C');
  assert.match(quiet.why, /Facebook ads not checked/);
  const googleOnly = scoreProspect({ ...c, meta: { count: 0 } }, noGallery, busy, { count: 2 }, null, null, TODAY);
  assert.equal(googleOnly.score, 65); // either ads 35 + no gallery 25 + reviews 5
  assert.equal(googleOnly.tier, 'A');
  const metaOnly = scoreProspect({ ...c, meta: { count: 2 } }, noGallery, busy, { count: 0 }, null, null, TODAY);
  assert.equal(metaOnly.parts.ads, googleOnly.parts.ads); // Facebook alone counts the same as Google alone
  assert.equal(scoreProspect(c, withGallery, busy, { count: 2 }, null, null, TODAY).parts.gallery, 15); // gallery not read
});

test('pass/fail: review velocity, stale reviews, Jobber- or Housecall-built sites; a Jobber embed on WordPress gets 12', () => {
  const c = { name: 'Acme', rating: 4.8, votes: 120 };
  const wp = analyzeSite(page('<link href="/wp-content/x.css"><iframe src="https://clienthub.getjobber.com/client_hubs/x/public/work_request/new"></iframe>'), 'https://a.com', TODAY);
  assert.equal(wp.builder, 'WordPress');
  const r = scoreProspect(c, wp, { last60: 3, newestDays: 2, replyShare: 0 }, { count: 0 });
  assert.equal(r.parts.software, 12);
  assert.match(r.why, /Jobber booking embed/);

  assert.match(scoreProspect(c, wp, { last60: 1, newestDays: 20, replyShare: 0 }, null).ruledOut, /1 reviews in 60 days \(needs 2\)/);
  assert.match(scoreProspect(c, wp, { last60: 0, newestDays: 200, replyShare: 0 }, null).ruledOut, /no Google review in 200 days/);
  const jobberSite = analyzeSite(page('<footer>Powered by Jobber</footer>'), 'https://c.com', TODAY);
  assert.equal(scoreProspect(c, jobberSite, null, null).ruledOut, 'built on Jobber website (no custom code)');
  const hcpSite = analyzeSite(page('<footer>Websites by Housecall Pro</footer>'), 'https://d.com', TODAY);
  assert.match(scoreProspect(c, hcpSite, null, null).ruledOut, /Housecall Pro website/);
  assert.equal(scoreProspect(c, null, null, null).ruledOut, 'site did not load');
});

test('CSV puts the best first, quotes commas, and carries the check links', () => {
  const p = (name, score) => ({ name, place_id: `id-${name}`, trade: 'pressure-washing', url: 'https://acme.com/', votes: 30, result: score == null ? { ruledOut: 'franchise' } : { score, tier: 'B', why: 'a, b' } });
  const lines = toCsv([p('Low', 50), p('Out', null), p('High', 80)]).trim().split('\n');
  assert.match(lines[1], /^B,80,High/);
  assert.match(lines[2], /^B,50,Low,.*"a, b"/);
  assert.match(lines[3], /,franchise$/);
  assert.match(lines[1], /adstransparency\.google\.com\/\?region=US&domain=acme\.com/);
  assert.match(lines[1], /facebook\.com\/ads\/library\/.*q=High/);
  assert.match(lines[0], /meta_ads_active,facebook_url,instagram_url,/);
});

test('merge keeps one entry per place and remembers every city it showed up in', () => {
  const by = {};
  assert.equal(merge(by, [{ place_id: 'p1', title: 'A', rating: 4.9, votes: 50 }, { title: 'no place id' }], 'pw', 'Decatur'), 1);
  assert.equal(merge(by, [{ place_id: 'p1', title: 'A' }], 'pw', 'Tucker'), 0);
  assert.deepEqual(by.p1.searchedIn, ['Decatur', 'Tucker']);
  assert.equal(by.p1.votes, 50);
});

test('photo dates: WordPress paths win, camera dates next, Wayback only without WordPress dates, unknown is not stale', async () => {
  assert.equal(wpUploadDate('https://a.com/wp-content/uploads/2021/05/drive-1024x768.jpg'), '2021-05-01');
  assert.equal(wpUploadDate('https://static.wixstatic.com/media/abc.jpg'), null);
  assert.equal(exifDate(Buffer.from('xxExif\0\0 2023:06:14 10:22:01 junk 2024:01:02 08:00:00 2031:01:01 00:00:00'), TODAY), '2023-06-14');
  assert.equal(exifDate(Buffer.from('no dates'), TODAY), null);

  const imgs = galleryImages('<img src="/wp-content/uploads/2021/05/a-300x200.jpg"><img data-src="/wp-content/uploads/2021/05/a.jpg"><img src="/x.jpg"><img src="/icon.svg">', 'https://a.com/gallery');
  assert.deepEqual(imgs, ['https://a.com/wp-content/uploads/2021/05/a-300x200.jpg', 'https://a.com/x.jpg']);

  let waybackCalls = 0;
  const firstSeen = async () => { waybackCalls++; return '2019-03-04'; };
  const wp = await photoDates(imgs, { today: TODAY, exif: async () => '2022-08-01', firstSeen });
  assert.equal(wp.newest, '2022-08-01');
  assert.equal(wp.source, 'camera');
  assert.equal(waybackCalls, 0); // WordPress dates found: no Wayback lookups

  const wix = await photoDates(['https://static.wixstatic.com/media/a.jpg', 'https://static.wixstatic.com/media/b.jpg'], { today: TODAY, exif: async () => null, firstSeen });
  assert.equal(wix.newest, '2019-03-04');
  assert.equal(wix.source, 'wayback');
  assert.equal(waybackCalls, 2);

  const none = await photoDates(['https://x.com/a.jpg'], { today: TODAY, exif: async () => null, firstSeen: async () => null });
  assert.equal(none.newest, null);
});

test('photo dates and the Claude photo check feed the gallery score', () => {
  const c = { name: 'Acme', rating: 4.8, votes: 120 };
  const site = analyzeSite(page('<a href="/gallery">Gallery</a>'), 'https://a.com', TODAY);
  const g = { images: 20, stockPhotos: 0, newestDate: null, localMentions: 2 };
  const busy = { last60: 4, newestDays: 3, replyShare: 0 };
  // A recent photo date and towns named make the gallery fresh (0) even with no date written on the page.
  assert.equal(scoreProspect(c, site, busy, null, { ...g, photoNewest: '2026-11-20', photoSource: 'camera' }, null, TODAY).parts.gallery, 0);
  const old = scoreProspect(c, site, busy, null, { ...g, photoNewest: '2021-05-01', photoSource: 'wordpress' }, null, TODAY);
  assert.equal(old.parts.gallery, 15);
  assert.match(old.why, /gallery: newest 2021-05 \(wordpress date\)/);
  // Undated, stock or old-looking: 15. Recent photos that Claude says look old: 15. Claude says recent real work: 0.
  assert.equal(scoreProspect(c, site, busy, null, g, null, TODAY).parts.gallery, 15);
  assert.equal(scoreProspect(c, site, busy, null, { ...g, photoNewest: '2026-11-20' }, { looksOld: true, note: 'Old photos.' }, TODAY).parts.gallery, 15);
  assert.equal(scoreProspect(c, site, busy, null, g, { looksStock: true, note: 'Stock images.' }, TODAY).parts.gallery, 15);
  const good = scoreProspect(c, site, busy, null, { ...g, localMentions: 0 }, { looksStock: false, showsRecentRealWork: true, note: 'Plenty of recent jobs.' }, TODAY);
  assert.equal(good.parts.gallery, 0);
  assert.match(good.why, /photo check: Plenty of recent jobs\./);
});

test('next step: the preview command where the niche has example photos, else what is missing', () => {
  assert.equal(previewCommand({ place_id: 'ChIJ1', trade: 'pressure-washing' }), 'node preview/prepare.mjs --place ChIJ1');
  assert.match(previewCommand({ place_id: 'ChIJ2', trade: 'hardscaping' }), /needs example photos/);
  assert.match(previewCommand({ place_id: 'ChIJ3', trade: 'roofing' }), /no preview niche for "roofing"/);
});

test('hardscaping: patio and wall builders stay, lawn-care-only listings go', () => {
  const base = { url: 'https://h.com/', votes: 40, rating: 4.8, trade: 'hardscaping' };
  assert.equal(cheapRuleOut({ ...base, name: 'Peach State Outdoor Living', categories: ['Landscaper', 'Patio enclosure supplier'] }), null);
  assert.equal(cheapRuleOut({ ...base, name: 'Smith Pavers', categories: ['Landscaper'] }), null);
  assert.equal(cheapRuleOut({ ...base, name: 'Green Blade Services', categories: ['Lawn care service', 'Landscaper'] }), 'lawn care only');
  assert.match(cheapRuleOut({ ...base, name: 'ABC Plumbing', categories: ['Plumber'] }), /not hardscaping/);
});
