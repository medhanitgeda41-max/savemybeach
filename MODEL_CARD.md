# Model card: Save My Beach AI

The app uses **two models**. The online one is used when the phone has internet. The on-phone one is used when it doesn't, or when the online one is slow (over 8 s) or busy.

## 1. Online model (Groq)

| | |
|---|---|
| Model | `qwen/qwen3.8-27b` (vision + text) on Groq Cloud |
| Called through | Our Cloudflare Worker, [`tools/groq-relay/worker.js`](../tools/groq-relay/worker.js). The API key is a Cloudflare secret, never in the app or this repository. Only the app's own web addresses are accepted. |
| Input | The visitor's photo, resized to at most 720 px, JPEG |
| Output | One of `animal`, `oil`, `net`, `plastic`, `fine`, `not_beach` + confidence + a short description |
| Prompt | Fixed instructions with a definition for each category and rules for common confusions (a drink held in a hand → `not_beach`; dark natural rocks or seaweed → `fine`). Full text is in the worker file. |
| Second use | Checking the "after" photo at the bin: does it show collected litter? |

**First check (10 photos, 10 Dec 2026):** 9 of 10 correct.
- Correct: ghost net, tar ball, two litter photos, rocks/seaweed, pebbles, flamingos on a UAE beach, otter, and soda cans held indoors (→ `not_beach`).
- Wrong: one oil photo (foam and tar on a rock), which it called `fine`.
- This is too small to give an accuracy number; the Milestone 3 beach tests will measure it properly.

## 2. On-phone model (our own)

| | |
|---|---|
| Architecture | MobileNetV2, α = 1.0, 224×224 input (the base Teachable Machine uses), cut at `out_relu` → global average pooling → Dense(100, ReLU, L2 1e-3) → Dropout 0.3 → Dense(4, softmax) |
| Training | Only the head is trained (transfer learning). Adam 1e-3, 40 epochs, batch 16, class-balanced weights, horizontal-flip augmentation. Script: [`tools/train.mjs`](../tools/train.mjs) |
| Runs on | The phone, with TensorFlow.js (WebGL). About 10 MB, downloaded once, then works offline. 40–200 ms per photo. |
| Classes | `trapped_animal`, `oil_tar`, `plastic_waste`, `nothing_to_report` |

### Training data (826 photos after removing duplicates)

| Class | Photos | Where they come from |
|---|---|---|
| `trapped_animal` | 92 | 18 from the team's original web-collected set + 74 from Wikimedia Commons (entangled turtles, seals, birds) |
| `oil_tar` | 88 | 28 from the original set + 60 from Commons (tar balls, oiled sand and birds) |
| `plastic_waste` | 97 | Original set |
| `nothing_to_report` | 554 | 218 original (clean beach + "other") + 186 **look-alikes** (rocks, pebbles, seaweed) + 150 **UAE / Gulf beaches** |

- **Every photo was checked by eye.** About two thirds of the original animal and oil photos were wrong (fishing scenes, maps, portraits, pigeons) and were removed or moved to the right class.
- **Licences:** only Commons photos with free licences (public domain, CC BY, CC BY-SA) were used. Each one is listed with its author and licence in `tools/extra-photo-credits*.csv`.
- **Photos are not in this repository** because of their size and attribution rules. `tools/fetch_extra.py`, `tools/fetch2.py` and `tools/build_clean*.py` rebuild the dataset.

**Tried and rejected:**
- Adding 62 TACO litter photos (CC BY 4.0) and 38 ghost-net photos made the model **worse** (81.5% instead of 85.8% on the original photos). They were left out.
- Ghost nets are handled by the online model for now.

### Results (5-fold cross-validation: every photo is tested by a model that never saw it)

| Measure | Result |
|---|---|
| Correct type (4 classes) | **87.0%** |
| Correct outcome (danger / litter / fine) | **89.1%** |
| Danger photos missed | 26 of 179 (14.5%) |
| False danger alarms | 39 of 647 non-danger photos (6.0%) |
| False alarms on rocks / seaweed | 21 of 186 (11%), **down from 46 of 186 (25%)** before adding look-alikes |
| Clean UAE beaches called fine | 145 of 150 (97%) |

### What the app does with low confidence
- **Below 60% confidence:** the visitor chooses the type.
- **The on-phone model says "danger":** the visitor confirms before a guard is alerted.

## Assumptions

- Photos are taken **by a visitor on the beach, close to the problem**. Wide shots with tiny litter are harder.
- Internet works in most places on the coast. Without it, the on-phone model answers and the report is sent when the phone reconnects.
- At least one guard has the app open and is on duty. Otherwise the alert waits and is escalated.
- Groq free tier: about 3 photos per minute in total, enough for testing and a demo. A busy launch needs the paid tier (a fraction of a cent per photo).

## Next steps
1. Add **real photos from Al Dhafra beaches** taken during the Milestone 3 tests to the training data.
2. Measure the online model on those photos.
3. Add a **ghost-net class** once there are enough real photos.
4. Object detection for counting items, using the YOLOv8 beach-litter dataset.
