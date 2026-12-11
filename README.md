# Save My Beach (web app) · أنقذ شاطئي
* `index.html` - visitor app, English + العربية (photo -> AI -> report or clean-up -> points -> discounts). Works in Safari, Chrome and other browsers, and offline after the first visit.
* `model/` - our trained AI model (runs on the phone). `sw.js` - offline support.
Hosted on Render as a static site. The server (Cloudflare Worker) and its secrets are NOT in this repo.

The beach guard app is a separate site (its own GitHub repo). Visitors have no link to it.
