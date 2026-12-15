// What the JUSTNOW prospecting tool looks for, in one place: the Maps searches per trade, chains to skip, tools that already do what
// JUSTNOW does, site builders, and field-service software (the council's "pays for software" signal). Edit lists here.

/**
 * Maps search words per trade. `--keyword` on pull.mjs overrides. Visual before/after, higher-ticket trades only: house
 * cleaning was dropped 2026-12-14 (low ticket, not visual).
 */
export const TRADES = {
  'pressure-washing': ['pressure washing'],
  painting: ['house painter'],
  'cabinet-refinishing': ['cabinet refinishing'],
  roofing: ['roofing contractor'],
  fencing: ['fence contractor'],
  landscaping: ['landscaping'],
  hardscaping: ['hardscape contractor', 'patio builder', 'paver installation', 'retaining wall contractor', 'outdoor kitchen builder'],
  concrete: ['concrete contractor'],
  remodeling: ['kitchen remodeling'],
};

/** Franchise and national brands: corporate controls the site. Matched against the business name, case-insensitive. */
export const FRANCHISES = [
  'window genie', 'men in kilts', 'shack shine', 'pressure pros', 'pure maintenance', 'fish window cleaning',
  'servpro', 'stanley steemer', 'chem-dry',
  'certapro', 'five star painting', 'fresh coat', 'sherwin-williams', 'kitchen tune-up', 'n-hance', 'dreammaker',
  'mr. handyman', 'ace handyman', 'handyman connection', 'ars rescue rooter', 'mosquito joe', 'weed man', 'trugreen', 'lawn doctor',
  'the grounds guys', 'u.s. lawns', 'bath fitter', 're-bath', 'precision garage door', 'roof maxx', 'mighty dog roofing',
  'superior fence', 'home depot', "lowe's",
];

/** Tools that already put real jobs on a contractor's site (council fact check, 2026-12-14). Found in page source. */
export const COMPETITORS = {
  'Nearby Now': /nearbynow\.co|nearby-now|nn-widget/i,
  'Jobsite Pins': /jobsitepins/i,
  DataPins: /datapins/i,
  'RealWork Labs': /realworklabs|realwork\.(io|com)/i,
  'Jobber Job Showcase': /job[- ]?showcase/i,
};

/**
 * Field-service software embeds (a booking button or client hub on a site they own, e.g. WordPress or Wix): +5, they
 * already pay for software. A site BUILT on Jobber or Housecall Pro is a hard pass instead (see BUILDERS). Jose 2026-12-14.
 */
export const FIELD_SOFTWARE = {
  Jobber: /getjobber\.com|clienthub\.getjobber|jobber\.com\/(work_request|clienthub)|jobber-?form/i,
  'Housecall Pro': /housecallpro\.com|book\.housecallpro/i,
  ServiceTitan: /servicetitan\.com|scheduling\.servicetitan/i,
  Workiz: /workiz\.com/i,
  ResponsiBid: /responsibid\.com/i,
  Markate: /markate\.com/i,
};

/**
 * Site builders, first match wins. `customCode`: 'yes' when adding a script is routine, 'check' when the plan level or
 * builder may block it (council: check at preview time before promising).
 */
export const BUILDERS = [
  // Jobber- and Housecall-built sites: the platform owns the site and blocks custom code (Jose 2026-12-14). Checked first.
  { name: 'Jobber website', re: /websites?\.getjobber|jobber-?websites?|powered by jobber|<meta[^>]+generator[^>]+jobber/i, customCode: 'no' },
  { name: 'Housecall Pro website', re: /housecallpro\.com\/websites|websites by housecall pro|powered by housecall|hcp-?websites?|<meta[^>]+generator[^>]+housecall/i, customCode: 'no' },
  { name: 'WordPress', re: /wp-content\/|wp-includes\/|<meta[^>]+generator[^>]+wordpress/i, customCode: 'yes' },
  { name: 'Wix', re: /static\.wixstatic\.com|wix\.com website builder|_wixcss|x-wix-/i, customCode: 'yes' },
  { name: 'Squarespace', re: /static1\.squarespace\.com|squarespace-cdn|<!-- this is squarespace/i, customCode: 'check' },
  { name: 'GoDaddy', re: /img1\.wsimg\.com|godaddy website builder|websites\.godaddy/i, customCode: 'check' },
  { name: 'Duda', re: /irp\.cdn-website\.com|dmcdn\.net|multiscreensite|duda\.co/i, customCode: 'yes' },
  { name: 'Webflow', re: /webflow\.(js|com)|data-wf-site/i, customCode: 'yes' },
  { name: 'Weebly', re: /weebly\.com|editmysite\.com/i, customCode: 'check' },
  { name: 'Shopify', re: /cdn\.shopify\.com/i, customCode: 'yes' },
  { name: 'Showit', re: /showit\.(co|site)|showitcdn/i, customCode: 'yes' },
  { name: 'Google Sites', re: /sites\.google\.com/i, customCode: 'no' },
];

/**
 * Trade fit: a listing must match `keep` (name or any Google category) and must not be only `drop`. Hardscaping keeps patio,
 * paver, wall and stone builders and drops lawn-care-only outfits (Jose 2026-12-14).
 */
export const TRADE_FIT = {
  hardscaping: {
    keep: /hardscap|patio|paver|retaining wall|masonry|stone|outdoor (kitchen|living)|fire ?pit|landscape (design|architect|construction)|concrete|brick/i,
    lawnOnly: /^(lawn care service|lawn mower|gardener|tree service|weed control|lawn sprinkler|irrigation|snow removal|leaf|landscaper)$/i,
  },
};

/** Hosts that are not the business's own website. */
export const NOT_OWN_SITE = /(^|\.)(facebook|instagram|yelp|nextdoor|angi|homeadvisor|thumbtack|houzz|bbb|linktr|business\.site|google|sites\.google|square\.site|wixsite|godaddysites|jobber|housecallpro|yellowpages|porch|linkedin|tiktok)\./i;

/** Pages behind a bot check: refused, never bypassed (same rule as widget/mockup.mjs in the justnow-widget repo). */
export const BOT_CHECK = /checking your browser|verify you are human|just a moment\.\.\.|security verification|attention required|are you a (robot|human)|access denied/i;

/**
 * Trades the justnow-widget repo has a niche for (its niches/ folder), so a prospect's row can hand straight over to
 * `node widget/setup.mjs --place <place_id> --url <site> --niche <trade>`. As of 2026-12-14 only pressure-washing has the
 * example job photos widget/mockup.mjs needs. Add a trade here when its niche lands.
 */
export const JUSTNOW_NICHES = ['pressure-washing'];
