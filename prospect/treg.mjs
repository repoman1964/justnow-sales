// Facebook / Instagram ads a business is running now, from the Meta Ad Library through treg (https://treg.to). Meta's own
// API returns only political ads for the US, so this goes through treg's routed tool, which picks among four Ad Library
// providers (Adyntel, AnyAPI, Crawl4AI, ScrapeCreators) and returns their ad rows in `output.ads`.
// Tool: treg.meta-ads.library.advertiser, $0.0012 a successful call (catalog, 2026-12-19); 2 of its 4 providers also
// charge when nothing is found. Needs TREG_TOKEN (a treg team token) in .env.
const URL_BASE = 'https://treg.to/call/treg.meta-ads.library.advertiser';

export const hasTreg = () => Boolean(process.env.TREG_TOKEN);

/** Active Meta ads for a business, by its website domain. Returns { count, servedBy, cost } (cost in USD). */
export async function metaAdsFor(domain) {
  const res = await fetch(URL_BASE, {
    method: 'POST',
    headers: { 'X-Treg-Token': process.env.TREG_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_domain: domain }),
    signal: AbortSignal.timeout(60_000),
  });
  const costMicro = Number(res.headers.get('x-treg-cost-micro') ?? 0);
  if (!res.ok) throw new Error(`treg Meta ads: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const ads = j.output?.ads;
  if (!Array.isArray(ads)) throw new Error('treg Meta ads: no output.ads in the answer');
  return { count: ads.length, servedBy: res.headers.get('x-treg-served-by') ?? null, cost: costMicro / 1e6 };
}
