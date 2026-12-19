import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GALLERY_WORDS, galleryLink, previewPage, sampleJobs } from './mockup.mjs';

const widget = { areas: [{ slug: 'tucker-ga', name: 'Tucker' }, { slug: 'decatur-ga', name: 'Decatur' }] };
const ex = (n) => ({ slug: `j${n}`, title: `Job ${n}`, summary: 's', place: 'Fictional Hills', source: 'owner', date: '2026-01-01', photos: [{ src: `/images/jobs/job-${n}-before.webp`, alt: 'a', role: 'before' }] });

test('sample jobs use the customer areas, fresh dates and jpg paths, never the fictional place', () => {
  const jobs = sampleJobs([ex(1), ex(2), { ...ex(3), photos: [] }], widget, new Date('2026-12-04T12:00:00Z'));
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs.map((j) => j.date), ['2026-12-02', '2026-11-29']);
  assert.deepEqual(jobs.map((j) => j.area), ['tucker-ga', 'decatur-ga']);
  assert.equal(jobs[0].photos[0].src, 'jobs/job-1-before.jpg');
  assert.ok(jobs.every((j) => !('place' in j)));
});

test('a niche with no example jobs gives none (the script then refuses)', () => {
  assert.deepEqual(sampleJobs([], widget), []);
});

test('preview page: noindex, escaped, both buttons, and a note that it is a mockup', () => {
  const h = previewPage({ business: 'A & B <Co>', siteUrl: 'https://ab.com', demoUrl: 'https://justnow.callcatcher.site/demo', buyUrl: 'https://buy.stripe.com/x' });
  assert.ok(h.includes('noindex') && h.includes('A &amp; B &lt;Co&gt;') && h.includes('See the JUSTNOW demo') && h.includes('Add it to my site') && h.includes('A mockup'));
  assert.ok(!previewPage({ business: 'x', siteUrl: 'https://x.com', demoUrl: null, buyUrl: null }).includes('class="b p"'));
});

test('gallery link: same site, gallery words in the text or path, menu links first, never the homepage itself', () => {
  const home = 'https://www.acme.com/';
  assert.equal(galleryLink([
    { href: 'https://www.acme.com/#work', text: 'Our Work', nav: true },
    { href: 'https://facebook.com/acme/photos', text: 'Gallery', nav: true },
    { href: 'https://acme.com/blog/projects-we-love', text: 'Blog post', nav: false },
    { href: 'https://www.acme.com/before-and-after#top', text: 'Results', nav: true },
  ], home), 'https://www.acme.com/before-and-after');
  assert.equal(galleryLink([{ href: '/portfolio', text: 'See more', nav: false }], home), 'https://www.acme.com/portfolio');
  assert.equal(galleryLink([{ href: '/contact', text: 'Contact', nav: true }, { href: 'mailto:x@acme.com', text: 'Gallery' }], home), null);
});

test('gallery words cover what contractors call it', () => {
  for (const w of ['Gallery', 'Our Work', 'Recent Projects', 'Portfolio', 'Before & After', 'before-after', 'Projects']) assert.match(w, GALLERY_WORDS, w);
  for (const w of ['Services', 'About us', 'Reviews']) assert.doesNotMatch(w, GALLERY_WORDS, w);
});

test('preview page says where JUSTNOW went', () => {
  const at = (method) => previewPage({ business: 'x', siteUrl: 'https://x.com', demoUrl: null, buyUrl: null, method });
  assert.ok(at('gallery').includes('in place of the gallery on their homepage'));
  assert.ok(at('gallery-page').includes("gallery page with a JUSTNOW section in place of the gallery"));
  assert.ok(at('inserted').includes('added below the top banner'));
});
