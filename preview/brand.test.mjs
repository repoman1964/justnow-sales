// node --test preview/brand.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrand, contrast, hex, isBrandColour, readableAccent, readableOn } from './brand.mjs';
import { pickAreas, pickServices, siteOrigin } from './prepare.mjs';

test('contrast: black on white is 21', () => assert.ok(Math.abs(contrast([255, 255, 255], [0, 0, 0]) - 21) < 0.01));
test('a light accent is darkened to read as text, a dark one is left alone', () => {
  const lime = [163, 230, 53];
  assert.ok(contrast(lime, [255, 255, 255]) < 4.5);
  assert.ok(contrast(readableAccent(lime, [255, 255, 255]), [255, 255, 255]) >= 4.5);
  assert.equal(hex(readableAccent([20, 40, 120], [255, 255, 255])), '#142878');
});
test('button text is white on dark accents and near-black on light ones', () => {
  assert.equal(hex(readableOn([163, 230, 53])), '#111827');
  assert.equal(hex(readableOn([20, 40, 120])), '#ffffff');
});
test('greys and white are not brand colours', () => assert.ok(!isBrandColour([128, 128, 128]) && !isBrandColour([255, 255, 255]) && isBrandColour([200, 30, 30])));

const raw = {
  bg: [255, 255, 255], text: [40, 40, 40],
  body: { family: 'Open Sans', loaded: true, google: 'https://fonts.googleapis.com/css2?family=Open+Sans' },
  heading: { family: 'Custom Thing', loaded: true, google: null },
  buttons: [
    { text: 'Menu', bg: [240, 240, 240], color: [0, 0, 0], radius: 0, weight: 400, upper: false, top: 20, w: 80, h: 40, cta: false },
    { text: 'Get a Free Quote', bg: [200, 30, 30], color: [255, 255, 255], radius: 24, weight: 700, upper: true, top: 120, w: 200, h: 50, cta: true },
  ],
  link: null, themeColor: null,
};
test('buildBrand takes the quote button, keeps Google fonts, drops fonts we cannot load', () => {
  const { fields, notes } = buildBrand(raw);
  assert.equal(fields.accent, '#c81e1e');
  assert.equal(fields.radius_px, 24);
  assert.ok(fields.button_uppercase);
  assert.ok(fields.font_body.startsWith('"Open Sans"'));
  assert.ok(fields.font_heading.startsWith('system-ui'));
  assert.ok(notes.some((n) => n.includes('Custom Thing')));
});
test('buildBrand ignores the browser default link blue and falls back to the neutral accent', () => {
  const { fields, notes } = buildBrand({ ...raw, buttons: [], link: [0, 0, 238] });
  assert.equal(fields.accent, '#1d4ed8');
  assert.ok(notes.some((n) => n.includes('no brand colour')));
});

test('setup: site address cleanup, service trimming, nearest areas', () => {
  assert.equal(siteOrigin('www.Example.com/contact?x=1'), 'https://www.example.com');
  assert.throws(() => siteOrigin('nope'));
  const pack = { trade: 'Pressure Washing', categories: [{ services: [{ slug: 'house-washing', name: 'House Washing' }, { slug: 'fleet', name: 'Fleet' }] }] };
  assert.deepEqual(pickServices(pack, ['house washing']).map((s) => s.slug), ['house-washing']);
  assert.throws(() => pickServices(pack, ['roofing']), /not in the Pressure Washing lineup/);
  const areas = [{ city: 'Atlanta', lat: 33.75, lng: -84.39 }, { city: 'Dunwoody', lat: 33.95, lng: -84.33 }, { city: 'Decatur', lat: 33.77, lng: -84.3 }];
  assert.equal(pickAreas({ latitude: 33.94, longitude: -84.34, address_info: { city: 'Dunwoody' } }, areas)[0].slug, 'dunwoody-ga');
});
