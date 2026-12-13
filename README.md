# Save My Beach – Beach Visitor app

The phone web app for beach visitors (opened by scanning the poster QR code). No app store, no download.

- Sign up with a username and password (no email, no phone number).
- Take a photo of trash, an endangered marine animal, oil or another hazard. Groq AI (through the server) checks it.
- Safe items: the app shows how to pick them up safely and leads to the nearest geotagged bin within 30 minutes.
- Points for every clean-up; at 50 points the visitor gets a unique 50% discount code for a drink.
- Unsafe items become alerts for the beach guard.

## Install
1. Open `index.html` and set `const API_URL = "https://<your-worker>.workers.dev";` (line ~309).
2. Put all files in a new GitHub repository (keep the folders: `fonts`, `icons`, `images`, `lib`, `model`).
3. Render.com → New → Static Site → pick the repository → Build command: empty → Publish directory: `.` → Create.
4. Make a QR code of the site address and print it on the poster.

Contains no keys or passwords: all secrets live on the Cloudflare Worker.
