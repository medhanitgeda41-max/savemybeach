// Trains a Teachable-Machine-style image classifier (MobileNetV2 0.35 + small head) in Node with TF.js.
// usage: node train.mjs <datasetDir> <outDir>
import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-backend-wasm';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import fs from 'fs'; import path from 'path';

const [dataDir, outDir, ALPHA = '0.35'] = process.argv.slice(2);
const BASE = `https://storage.googleapis.com/teachable-machine-models/mobilenet_v2_weights_tf_dim_ordering_tf_kernels_${ALPHA}_224_no_top/model.json`;
const S = 224;
const t0 = Date.now(); const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

try { await tf.setBackend('wasm'); } catch { await tf.setBackend('cpu'); }
await tf.ready(); log('backend', tf.getBackend());

// --- seeded shuffle
let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function decode(buf) {
  if (buf[0] === 0xFF && buf[1] === 0xD8) { const d = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 2048, maxResolutionInMP: 200, formatAsRGBA: true }); return { w: d.width, h: d.height, data: d.data }; }
  if (buf[0] === 0x89 && buf[1] === 0x50) { const d = PNG.sync.read(buf); return { w: d.width, h: d.height, data: d.data }; }
  return null;
}
// centre square crop -> 224 -> [-1,1]  (same as the app / Teachable Machine)
function toInput(img, flip) {
  return tf.tidy(() => {
    let x = tf.tensor3d(img.data, [img.h, img.w, 4], 'int32').slice([0, 0, 0], [img.h, img.w, 3]);
    const m = Math.min(img.w, img.h);
    x = x.slice([Math.floor((img.h - m) / 2), Math.floor((img.w - m) / 2), 0], [m, m, 3]);
    x = tf.image.resizeBilinear(x.toFloat().expandDims(0), [S, S]);
    if (flip) x = tf.image.flipLeftRight(x);
    return x.div(127.5).sub(1);
  });
}
function aHash(img) { // 8x8 average hash to find duplicate photos
  return tf.tidy(() => {
    const g = tf.image.resizeBilinear(tf.tensor3d(img.data, [img.h, img.w, 4], 'int32').slice([0, 0, 0], [img.h, img.w, 3]).toFloat().mean(2).expandDims(2).expandDims(0), [8, 8]).dataSync();
    const avg = g.reduce((a, b) => a + b) / 64; return Array.from(g, v => v > avg ? 1 : 0).join('');
  });
}

// --- load dataset
const labels = fs.readdirSync(dataDir).filter(d => fs.statSync(path.join(dataDir, d)).isDirectory()).sort();
log('labels', labels);
const items = []; const seen = new Map(); let skipped = 0, dupes = 0, crossDupes = 0;
for (const [li, lab] of labels.entries()) {
  for (const f of fs.readdirSync(path.join(dataDir, lab))) {
    let img; try { img = decode(fs.readFileSync(path.join(dataDir, lab, f))); } catch { img = null; }
    if (!img || img.w < 32 || img.h < 32) { skipped++; continue; }
    const h = aHash(img);
    if (seen.has(h)) { dupes++; if (seen.get(h) !== li) crossDupes++; continue; }
    seen.set(h, li);
    items.push({ li, f, img });
  }
}
log(`images ${items.length}, skipped (unreadable) ${skipped}, duplicates removed ${dupes} (of which in a different class: ${crossDupes})`);

// --- base network
const base = await tf.loadLayersModel(BASE);
const trunc = tf.model({ inputs: base.inputs, outputs: base.getLayer('out_relu').output, name: 'mobilenet_trunc' });
const gap = tf.layers.globalAveragePooling2d({ name: 'gap' });
const feat = tf.model({ inputs: trunc.inputs, outputs: gap.apply(trunc.outputs[0]) });
log('base loaded, feature size', feat.outputs[0].shape);

async function embed(list, flip) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const e = tf.tidy(() => feat.predict(toInput(list[i].img, flip)));
    out.push(e); if (i % 100 === 99) log(`  embedded ${i + 1}/${list.length}${flip ? ' (flipped)' : ''}`);
  }
  const t = tf.concat(out); out.forEach(x => x.dispose()); return t;
}
const E0 = await embed(items, false), E1 = await embed(items, true);
const yAll = items.map(x => x.li);

function makeHead() {
  return tf.sequential({ name: 'head', layers: [
    tf.layers.dense({ inputShape: [E0.shape[1]], units: 100, activation: 'relu', kernelRegularizer: tf.regularizers.l2({ l2: 1e-3 }) }),
    tf.layers.dropout({ rate: 0.3 }),
    tf.layers.dense({ units: labels.length, activation: 'softmax' })] });
}
async function fit(head, X, Y, epochs) {
  head.compile({ optimizer: tf.train.adam(1e-3), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });
  const counts = Array.from(Y.sum(0).dataSync());           // balance classes so "fine" photos don't dominate
  const classWeight = Object.fromEntries(counts.map((c, i) => [i, Y.shape[0] / (counts.length * c)]));
  await head.fit(X, Y, { epochs, batchSize: 16, shuffle: true, verbose: 0, classWeight });
}

// --- 5-fold stratified cross-validation: every photo is tested once by a model that never saw it
const EPOCHS = 40, K = 5;
const fold = new Array(items.length);
for (let li = 0; li < labels.length; li++) shuffle(items.map((x, i) => i).filter(i => items[i].li === li)).forEach((i, k) => fold[i] = k % K);
const prob = new Array(items.length);
for (let k = 0; k < K; k++) {
  const tr = items.map((_, i) => i).filter(i => fold[i] !== k), te = items.map((_, i) => i).filter(i => fold[i] === k);
  const it = tf.tensor1d(tr, 'int32'), ie = tf.tensor1d(te, 'int32');
  const X = tf.concat([tf.gather(E0, it), tf.gather(E1, it)]), Y = tf.oneHot([...tr.map(i => yAll[i]), ...tr.map(i => yAll[i])], labels.length).toFloat();
  const h = makeHead(); await fit(h, X, Y, EPOCHS);
  const P = h.predict(tf.gather(E0, ie)).arraySync(); te.forEach((i, j) => prob[i] = P[j]);
  tf.dispose([it, ie, X, Y]); log(`fold ${k + 1}/${K} done`);
}
const group = l => /animal|oil|net/.test(l) ? 'danger' : /plastic/.test(l) ? 'trash' : 'fine';
const pred = prob.map(r => r.indexOf(Math.max(...r)));
function report(name, idx) {
  const n = idx.length, ok = idx.filter(i => pred[i] === yAll[i]).length;
  const gOk = idx.filter(i => group(labels[pred[i]]) === group(labels[yAll[i]])).length;
  const dang = idx.filter(i => group(labels[yAll[i]]) === 'danger');
  const missed = dang.filter(i => group(labels[pred[i]]) !== 'danger').length;
  const dangerP = i => labels.reduce((s, l, j) => s + (group(l) === 'danger' ? prob[i][j] : 0), 0);
  const missed30 = dang.filter(i => dangerP(i) < 0.3).length;
  const notDang = idx.filter(i => group(labels[yAll[i]]) !== 'danger');
  const fa = notDang.filter(i => group(labels[pred[i]]) === 'danger').length, fa30 = notDang.filter(i => dangerP(i) >= 0.3).length;
  log(`[${name}] ${n} photos | type correct ${(ok / n * 100).toFixed(1)}% | outcome correct ${(gOk / n * 100).toFixed(1)}% | danger missed ${missed}/${dang.length} (with 30% rule: ${missed30}) | false alarms ${fa}/${notDang.length} (with 30% rule: ${fa30})`);
  return { acc: ok / n, gAcc: gOk / n };
}
const all = items.map((_, i) => i);
const { acc, gAcc } = report('ALL', all);
report('ORIGINAL PHOTOS ONLY', all.filter(i => !items[i].f.startsWith('x2_')));
const cm = labels.map(() => labels.map(() => 0)); all.forEach(i => cm[yAll[i]][pred[i]]++);
console.log('confusion (rows = true, cols = predicted):\n' + ['               ' + labels.map(l => l.slice(0, 8).padStart(9)).join('')].concat(cm.map((r, i) => labels[i].slice(0,15).padEnd(15) + r.map(n => String(n).padStart(9)).join(''))).join('\n'));
fs.writeFileSync(path.join(outDir + '.cv.json'), JSON.stringify(items.map((x, i) => ({ f: labels[x.li] + '/' + x.f, pred: labels[pred[i]], p: +Math.max(...prob[i]).toFixed(3) }))));

// --- final model: train head on ALL photos, then join base + head into one model the app loads
const Xall = tf.concat([E0, E1]); const Yall = tf.oneHot([...yAll, ...yAll], labels.length).toFloat();
const head = makeHead(); await fit(head, Xall, Yall, EPOCHS);
const final = tf.sequential({ name: 'save_my_beach' });
final.add(trunc); final.add(gap); final.add(head);

// sanity: full model on raw val images == head on embeddings
const chk = tf.tidy(() => final.predict(tf.concat(items.slice(0, 5).map(v => toInput(v.img, false)))).argMax(1).dataSync());
log('final model sanity predictions', Array.from(chk).map(i => labels[i]), 'true', items.slice(0, 5).map(v => labels[v.li]));

fs.mkdirSync(outDir, { recursive: true });
await final.save(tf.io.withSaveHandler(async a => {
  const parts = Array.isArray(a.weightData) ? a.weightData : [a.weightData];
  fs.writeFileSync(path.join(outDir, 'weights.bin'), Buffer.concat(parts.map(b => Buffer.from(b))));
  fs.writeFileSync(path.join(outDir, 'model.json'), JSON.stringify({ modelTopology: a.modelTopology, format: 'layers-model', generatedBy: 'save-my-beach train.mjs', weightsManifest: [{ paths: ['weights.bin'], weights: a.weightSpecs }] }));
  return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: 'JSON' } };
}));
fs.writeFileSync(path.join(outDir, 'metadata.json'), JSON.stringify({
  labels, imageSize: S, modelName: 'save-my-beach-classifier', base: `MobileNetV2 ${ALPHA} (Teachable Machine base)`,
  trainedAt: new Date().toISOString(), images: items.length, crossValAccuracy: +acc.toFixed(3), outcomeAccuracy: +gAcc.toFixed(3)
}, null, 2));
log('saved to', outDir);
