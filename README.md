# Save My Beach

**Tatweer Hackathon Ed. 2 · Track 1: Environment · Al Dhafra coast**

**Live app:** https://save-my-beach.web.app (open it on a phone, then "Add to Home Screen")

A beachgoer sees something wrong on the beach and takes **one photo**. AI decides what it is and the app does the right thing:

| The photo shows | What the app does |
|---|---|
| 🐢 Trapped animal · 🛢️ Oil or tar · 🕸️ Ghost net / big dumped item | **Alerts the nearest on-duty beach guard** with the photo, GPS pin and what to bring. If nobody answers in 5 minutes, it goes to the next guard and the municipality. The reporter gets **+50 points** when the guard marks it solved. |
| 🧴 Small litter (bottle, can, bag…) | The visitor **collects it safely**, walks it to the nearest bin and takes an "after" photo there. They earn **+5 / +15 / +30 points**, with anti-cheat checks. |
| ✅ Nothing wrong | "Looks fine, thank you!" Nobody is disturbed. |
| 🤔 Not a beach problem (e.g. a drink held indoors) | Nobody is alerted. |

Points become rewards with partner businesses (100 points = 10% off). Guards get a simple alert screen, and the municipality gets a dashboard (statistics, map, CSV export). The whole app works in **English and Arabic**.

### Try it as a reviewer

| Role | Link | Demo access |
|---|---|---|
| Visitor (report a problem) | https://save-my-beach.web.app | none needed |
| Beach guard | https://save-my-beach.web.app/#/guard | invite code `MIRFA-GUARD-01`, then choose any 4-digit PIN |
| Municipality dashboard | https://save-my-beach.web.app/#/admin | PIN `2468` |

These are **demo codes** for the hackathon and are kept in `config.js` on purpose, so reviewers can try every screen.
Real accounts (Firebase Authentication) replace them after the hackathon.

## What works today

- Installable web app (PWA) for **iPhone and Android**, from a link, with no app store
- **Two-level AI:**
  - **Online:** a Groq vision model (`qwen/qwen3.8-27b`) through our own relay server, which keeps the key secret
  - **Offline or busy:** our **own trained model running on the phone** (MobileNetV2, TensorFlow.js)
  - When the offline model thinks something is dangerous, the visitor confirms before a guard is alerted
- **Live sync between phones** (Firebase Firestore):
  - Visitor → guard alerts with sound, vibration and notification
  - Escalation after 5 minutes
  - Duplicate photos of the same problem are grouped into one case
- **Works offline:** reports are saved on the phone and sent automatically when the internet returns
- **Guards:** invite code + personal PIN, on-duty switch, accept / solve / false report, "after" photo, add a bin at my location
- **Municipality dashboard (PIN):** response and solve times, cases by type, map, guard management, CSV export
- **Anti-cheat for litter points:**
  - Each photo counts once (perceptual hash)
  - 30-minute window to reach the bin
  - Must be within 75 m of a registered bin
  - AI check of the after photo
  - Daily points limit

## How it works

```
 Visitor's phone (PWA)                          Beach guard's phone (PWA)
 ┌──────────────────────────┐                  ┌───────────────────────────┐
 │ camera + GPS             │                  │ alert: sound, vibration,  │
 │   │                      │                  │ notification, map pin     │
 │   ├─ online ──► Cloudflare Worker ──► Groq vision model (key hidden)    │
 │   └─ offline ─► own model on the phone (TensorFlow.js, ~10 MB)         │
 │   ▼                      │                  │ accept → solve (+photo)   │
 │ danger / litter / fine   │                  └─────────────▲─────────────┘
 │   │                      │                                │
 │   └──► Firebase Firestore (live sync, offline queue) ─────┘──► Municipality dashboard
 └──────────────────────────┘
```

- **Frontend:** plain HTML, CSS and JavaScript modules. No build step. A service worker makes it work offline.
- **Data:** Firebase Firestore (free Spark plan), with an offline cache and an outbox.
- **AI relay:** Cloudflare Worker (free plan) in [`tools/groq-relay/`](tools/groq-relay/worker.js).
- **Maps:** Leaflet with OpenStreetMap.

## AI: models, data and assumptions

Full details are in [docs/MODEL_CARD.md](docs/MODEL_CARD.md).

- **Own on-device model:**
  - MobileNetV2 (α = 1.0, the base Teachable Machine uses) + a small trained head
  - 4 classes: `trapped_animal`, `oil_tar`, `plastic_waste`, `nothing_to_report`
  - Trained on **826 hand-checked photos**
  - 5-fold cross-validation: **87.0% correct type, 89.1% correct outcome** (danger / litter / fine)
- **Online model:** Groq `qwen/qwen3.8-27b` with a fixed prompt that answers with one of 6 categories. In a first check it got 9 of 10 test photos right. That's a small sample, and the beach tests will measure it properly.

## Repository layout

| Path | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | Screens and flows (report, collect, case status, guard, dashboard, rewards) |
| `classifier.js` | Online AI call + on-phone TensorFlow.js model |
| `store.js` | Live data sync (Firestore) with offline outbox |
| `i18n.js` | English and Arabic text |
| `config.js` | Settings: thresholds, points, guard invite codes, Firebase project |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app + offline support |
| `model/` | Our trained on-device model (TensorFlow.js format) |
| `vendor/` | TensorFlow.js and Leaflet (open source, see [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md)) |
| `tools/train.mjs` | Training script (Node.js + TensorFlow.js, 5-fold cross-validation) |
| `tools/*.py` | Dataset download and clean-up scripts; photo credits in `tools/*credits*.csv` |
| `tools/groq-relay/` | Cloudflare Worker that calls Groq with a secret key |
| `firebase.json`, `firestore.rules` | Hosting and database rules |
| `docs/` | Setup guide, model card, test plan, progress report |

## Run it yourself

```bash
python -m http.server 5173
# open http://localhost:5173
```

Deploying, Firebase, the AI relay and retraining are covered in [docs/SETUP.md](docs/SETUP.md).

## Known limits (honest list)

- **Guard alerts** need the guard app open or in the background with the screen on. Push alerts to a fully closed app (Firebase Cloud Messaging) are the next step.
- **The on-phone model** misses about 1 in 7 danger photos and can mistake unrelated objects for danger. That's why the visitor confirms before an offline danger alert. Real photos from Al Dhafra beaches will be added to the training data.
- **Groq free tier:** about 3 photos per minute in total. When it's exceeded, the on-phone model answers.
- **Security is at demo level:**
  - Guard invite codes and the admin PIN are in `config.js`.
  - The database rules allow the app to write until 31 Jan 2027.
  - A real launch needs Firebase Authentication.
- **Points** are kept on the visitor's phone.
- **Counting items and face blurring** are not built yet.

## Team

_Add team member names and roles here._

## Licence

Code: MIT (see [LICENSE](LICENSE)). Third-party libraries and training photos keep their own licences, listed in [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
