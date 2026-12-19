import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metaAdsFor } from './treg.mjs';

const answer = (body, status = 200, headers = {}) => async () => new Response(JSON.stringify(body), { status, headers });

test('metaAdsFor counts output.ads and reads the cost header', async () => {
  process.env.TREG_TOKEN = 'x';
  const real = globalThis.fetch;
  try {
    globalThis.fetch = answer({ output: { ads: [{}, {}] } }, 200, { 'x-treg-cost-micro': '1200', 'x-treg-served-by': 'crawl4ai' });
    assert.deepEqual(await metaAdsFor('example.com'), { count: 2, servedBy: 'crawl4ai', cost: 0.0012 });
    globalThis.fetch = answer({ output: { ads: [] } });
    assert.equal((await metaAdsFor('example.com')).count, 0);
    globalThis.fetch = answer({ detail: 'no balance' }, 402);
    await assert.rejects(metaAdsFor('example.com'), /HTTP 402/);
  } finally { globalThis.fetch = real; }
});
