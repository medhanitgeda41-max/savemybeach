# Save My Beach (web app)
* `index.html` - visitor app (photo -> AI -> report or clean-up -> points -> discounts). Works offline after the first visit.
* `guard.html` - beach guard app (one pass code): tag bins, dangerous alerts, report to EAD, shop discounts.
* `model/` - our trained AI model (runs on the phone). `sw.js` - offline support.
Hosted on Render as a static site. The server (Cloudflare Worker) and its secrets are NOT in this repo.
