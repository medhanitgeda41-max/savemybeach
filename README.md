# Save My Beach (web app) · أنقذ شاطئي
* `index.html` - visitor app, English + العربية (photo -> AI -> report or clean-up -> points -> discounts). Works in Safari, Chrome and other browsers, and offline after the first visit.
* `guard.html` - beach guard app (install it from the "Download" button): live map of every report and clean-up with photos, dangerous alerts, tag bins, report to EAD, shop discounts.
  Demo account (view only): code `2026` (change it with the `DEMO_CODE` secret on the server, or set it to `off`).
* `guard.webmanifest` - lets phones and laptops install the guard app.
* `model/` - our trained AI model (runs on the phone). `sw.js` - offline support.
Hosted on Render as a static site. The server (Cloudflare Worker) and its secrets are NOT in this repo.
