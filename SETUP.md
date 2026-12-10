# Setup guide

## 1. Run it on your computer

```bash
python -m http.server 5173
```

Open http://localhost:5173.

- Without `firebase` in `config.js`, the app runs in **demo mode**: data stays in one browser.
- The camera, GPS and installing the app on a phone need **HTTPS**. Use the hosted version for that.

## 2. Host it (Firebase Hosting, free)

```bash
npx firebase-tools login
npx firebase-tools deploy --only hosting --project <your-project-id>
```

When you change app files, **increase `VERSION` in `sw.js`**. Open apps then update themselves on the home screen.

## 3. Live sync between phones (Firebase Firestore, free Spark plan)

1. Create a Firebase project. Add a **Firestore** database and a **Web app**.
2. Copy the web app's config into `config.js` → `firebase: { … }`.
   This config is public by design: it identifies the project and is not a password.
3. Deploy the database rules:
   ```bash
   npx firebase-tools deploy --only firestore:rules
   ```
   The rules in `firestore.rules` allow the app's 4 collections to be read and written until 31 Jan 2027, and nothing can be deleted.

## 4. Online AI relay (Cloudflare Worker + Groq, both free to start)

```bash
cd tools/groq-relay
npx wrangler login
npx wrangler deploy                       # gives a https://…workers.dev address
npx wrangler secret put GROQ_API_KEY      # paste a key from console.groq.com; it stays secret in Cloudflare
```

- Put the worker address in `config.js` → `cloudAIUrl`. Set it to `''` to use only the on-phone model.
- Allowed web addresses are listed at the top of `worker.js`.

## 5. Retrain the on-phone model

```bash
npm i @tensorflow/tfjs @tensorflow/tfjs-backend-wasm jpeg-js pngjs
node tools/train.mjs <dataset-folder> <output-folder> 1.00
```

- The dataset folder needs one sub-folder per class: `trapped_animal`, `oil_tar`, `plastic_waste` and `nothing_to_report`.
- The script prints 5-fold cross-validation results. It saves `model.json`, `weights.bin` and `metadata.json`.
- Copy those 3 files into `model/`.

## 6. Before testing with real people

- [ ] Change `guardInvites` and `adminPin` in `config.js`.
- [ ] Each guard taps **Add a bin at my location** at each bin on the beach.
- [ ] Fill in `municipalityWhatsApp` / `emergencyPhone` if you have real numbers.
- [ ] Replace the example partners.
