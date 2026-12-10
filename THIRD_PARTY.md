# Third-party software and data

## Libraries (in `vendor/`, used unchanged)

| Library | Version | Licence | Used for |
|---|---|---|---|
| [TensorFlow.js](https://github.com/tensorflow/tfjs) | 4.22.0 | Apache 2.0 | Running the AI model on the phone |
| [Leaflet](https://leafletjs.com) | 1.9.4 | BSD 2-Clause | Maps |

## Loaded at runtime

| Service / library | Licence / terms | Used for |
|---|---|---|
| Firebase JS SDK 10.12.2 (Firestore) | Apache 2.0 | Live sync between phones |
| OpenStreetMap map tiles | ODbL, © OpenStreetMap contributors | Map background |
| Groq Cloud API (`qwen/qwen3.8-27b`) | Groq terms of service | Online photo check |
| Cloudflare Workers | Cloudflare terms of service | Relay that keeps the Groq key secret |

## AI model weights

- **MobileNetV2 base:** Google's ImageNet-pretrained weights as published for Teachable Machine (Apache 2.0), from `storage.googleapis.com/teachable-machine-models`.
- **Head layers:** trained by the team.

## Training photos

- **Wikimedia Commons:** free licences only (public domain, CC BY 2.0–4.0, CC BY-SA 2.0–4.0). Author and licence for every downloaded file are in `tools/extra-photo-credits.csv` and `tools/extra-photo-credits-round2.csv`. Only photos that passed manual review were used for training.
- **Team's original web-collected set ("SaveMy beach"):** reviewed by hand. Photos not used for training were removed.
