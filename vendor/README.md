# vendor/

`widget-client.js` is a copy of the JUSTNOW widget's browser code from the product repo
(`repoman1964/justnow-widget`, `worker/widget-client.js`, branch `mockup-gallery` at `eff7f54`, 2026-12-19).

The mockup draws the widget with it (`widgetScript(config)` with `sample: true`, so every card says "Sample"), so a
preview looks exactly like the product. It is a copy rather than a script loaded from the JUSTNOW host because nothing
is deployed there yet and a mockup must work offline.

When the product's widget changes how it looks, copy the new file over this one and note the commit here. Once the
product serves `widget.js` from its demo host, this can switch to loading it from there instead.
