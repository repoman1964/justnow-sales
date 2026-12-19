// Claude looks at a top prospect's gallery photos: do they look stock, old or low quality, or like recent real work? Part of the
// JUSTNOW prospecting tool. Runs only on the top prospects (score.mjs --vision N), about $0.02 each: up to 6 photos,
// shrunk to 768 px, one call. Same model and refusal fallback as the job review (jobs/post.mjs in the justnow-widget repo).
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import sharp from 'sharp';
import { z } from 'zod';

const MODEL = 'claude-sonnet-5-5';
const PRICE = { input: 2 / 1e6, output: 10 / 1e6 }; // claude-sonnet-5-5, $ per token (2026-11)
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

export const verdictSchema = z.object({
  looksStock: z.boolean().describe('Most photos look like stock or borrowed images, not this company\'s own jobs'),
  looksOld: z.boolean().describe('Photos look several years old: low resolution, dated vehicles, equipment, styling or camera quality'),
  quality: z.enum(['good', 'mixed', 'poor']).describe('Overall photo quality'),
  showsRecentRealWork: z.boolean().describe('The gallery already shows the company\'s own recent work well (a weak prospect)'),
  note: z.string().describe('One short sentence for a salesperson, plain words, no jargon'),
});

const SYSTEM = `You review the photo gallery on a local service company's website for a salesperson. The salesperson sells a tool that
keeps a website's gallery full of the company's own recent, dated, local job photos. A gallery of stock photos, old photos, few photos
or low-quality photos is a good prospect. A gallery that already shows plenty of the company's own recent work is a weak prospect.
Judge only from what you can see. Do not guess dates you cannot see evidence for.`;

/** Fetch a photo and shrink it to fit 768 px as JPEG; null on failure. */
async function shrink(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 15_000_000) return null;
    return (await sharp(buf).rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer()).toString('base64');
  } catch {
    return null;
  }
}

/** Claude's verdict on up to `max` gallery photos: { ...verdict, photos, cost } or null when no photo could be read. */
export async function checkPhotos(name, trade, images, { max = 6, client = new Anthropic() } = {}) {
  const data = (await Promise.all(images.slice(0, max * 2).map(shrink))).filter(Boolean).slice(0, max);
  if (!data.length) return null;
  const res = await client.beta.messages.stream({
    model: MODEL,
    max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(verdictSchema) },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: `Company: ${name}\nTrade: ${trade}\n${data.length} photos from their website gallery follow.` },
        ...data.map((d) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d } })),
      ],
    }],
  }).finalMessage();
  if (res.stop_reason === 'refusal' || !res.parsed_output) return null;
  const cost = +(res.usage.input_tokens * PRICE.input + res.usage.output_tokens * PRICE.output).toFixed(4);
  return { ...res.parsed_output, photos: data.length, cost };
}
