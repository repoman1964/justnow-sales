// The widget config the mockup draws with: widget.json + brand.json -> what the widget's browser code reads. A copy of
// buildConfig in the justnow-widget repo's widget/publish.mjs, minus the hosting fields a preview doesn't use.
const BRAND_FIELDS = ['accent', 'on_accent', 'accent_text', 'text', 'bg', 'radius_px', 'font_body', 'font_heading', 'fonts_google_url'];

export function buildConfig(widget, brand) {
  return {
    business: widget.business,
    phone: widget.phone,
    site_url: widget.site_url,
    areas: Object.fromEntries(widget.areas.map((a) => [a.slug, a.name])),
    pages_url: null,
    quote_url: widget.quote_url ?? null,
    indexable: false,
    logo: null,
    brand: Object.fromEntries(BRAND_FIELDS.filter((k) => brand[k] != null).map((k) => [k, brand[k]])),
  };
}
