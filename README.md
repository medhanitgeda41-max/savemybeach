# Save My Beach – Beach Guard (separate site) · حارس الشاطئ
Only for beach guards. Visitors use the other site (the Save My Beach app) and have no link to this one.
* `index.html` – the guard app: log in with the pass code, live map of every report and clean-up with photos, dangerous alerts, tag bins, report to EAD, shop discounts.
* Demo account (view only): code `2026` (server secret `DEMO_CODE` changes it, `off` turns it off).
* Each guard registers once (name, username, password + the beach pass code = the `GUARD_CODE` secret, or `ADMIN_CODE`), then signs in with username and password. Alerts go to the nearest guard who is signed in.
* The supervisor can still log in with only the pass code ("Pass code" tab).
* Server: the same Cloudflare Worker as the visitor app. Add this site's address to the worker's `ALLOWED_ORIGIN`, separated by a comma.
* `fonts/` (SIL Open Font License), `lib/` (Leaflet, BSD-2), `icons/`.
No secrets are stored in this repo.
