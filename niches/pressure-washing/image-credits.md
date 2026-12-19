# Image credits

Mixed sources. Eight files (hero and og, about-team, area-1 to area-3, services/house-washing, deck-fence-washing, patio-paver-cleaning) were made with Gemini 3 Pro Image through treg / reAPI; the other six (area-4, services/driveway-concrete-cleaning, storefront-parking-lot-washing, fleet-equipment-washing, categories/home-exterior, concrete-commercial) are the FLUX version described below and are the first to replace if a better set is made. Every file in `public/images` is a generic AI-generated stock image, not a photo of any real business, home or crew. They were made on 2026-11-25 with FLUX.1 schnell (Black Forest Labs, Apache-2.0 model) through treg / Replicate, one prompt per image, then cropped to the sizes the template uses (hero 1600x1067, og 1200x800, about-team 1000x1250, 4 areas 1400x1235, 6 services 1200x800, 2 categories 1000x750). Total cost about $0.05.

Rules for using them:
- They are scene-setting only. Never present them as a prospect's own work. JUSTNOW stays unseeded and shows only jobs the owner posts.
- The image model can't render text. If a regenerated image shows garbled signs or lettering, regenerate it with "no signs or lettering" in the prompt (area-4 and svc-storefront took a second pass for this).
- A better set (real stock or photographed work) can replace these file for file without touching the content JSON, since the paths are fixed.

Files: hero (also og), about-team, areas/area-1 to area-4, services/house-washing, deck-fence-washing, patio-paver-cleaning, driveway-concrete-cleaning, storefront-parking-lot-washing, fleet-equipment-washing, categories/home-exterior, concrete-commercial.
