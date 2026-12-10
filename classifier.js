// Runs the Teachable Machine image model on the phone (TensorFlow.js, offline after first load).
const C = window.SMB_CONFIG;
export const DANGER = new Set(['animal', 'oil', 'net']);
export const ai = { status: 'loading', labels: [], size: 224, model: null };

export function kindOf(label) {
  if (C.labelMap && C.labelMap[label]) return C.labelMap[label];
  const l = String(label).toLowerCase();
  if (/animal|turtle|bird|fish|dolphin|dugong|trapped|entangle/.test(l)) return 'animal';
  if (/oil|tar|spill|sheen/.test(l)) return 'oil';
  if (/ghost|\bnet|_net|net_|fishing.?net/.test(l)) return 'net';
  if (/plastic|waste|trash|litter|garbage|bottle|bag|debris/.test(l)) return 'plastic';
  if (/clean/.test(l)) return 'clean';
  return 'other';
}

export async function loadModel() {
  try {
    const r = await fetch(C.modelUrl + 'metadata.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('no metadata.json');
    const meta = await r.json();
    ai.labels = meta.labels;
    ai.size = meta.imageSize || 224;
    await tf.ready();
    ai.model = await tf.loadLayersModel(C.modelUrl + 'model.json');
    tf.tidy(() => ai.model.predict(tf.zeros([1, ai.size, ai.size, 3])));
    ai.status = meta.placeholder ? 'placeholder' : 'ready';
  } catch (e) {
    console.warn('AI model not loaded:', e);
    ai.status = 'missing';
  }
  return ai.status;
}

// Online AI (Groq vision model through our Cloudflare relay). Returns null when offline, not set up, slow or failing,
// so the caller falls back to the on-phone model.
const CLOUD_KIND = { animal: 'animal', oil: 'oil', net: 'net', plastic: 'plastic', fine: 'other', not_beach: 'notbeach' };
export async function cloudClassify(dataUrl, mode = 'report') {
  if (!C.cloudAIUrl || !navigator.onLine || !dataUrl) return null;
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), C.cloudAITimeoutMs || 8000);
  try {
    const r = await fetch(C.cloudAIUrl.replace(/\/$/, '') + '/classify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ image: dataUrl, mode }),
    });
    if (!r.ok) { console.warn('online AI failed', r.status, await r.text()); return null; }
    const a = await r.json();
    const kind = CLOUD_KIND[a.category]; if (!kind) return null;
    return [{ label: a.category, kind, p: a.confidence, note: a.note, source: 'cloud' }];
  } catch (e) { console.warn('online AI unavailable:', e.name); return null; }
  finally { clearTimeout(timer); }
}

// Same preprocessing as Teachable Machine: centre square crop, 224x224, pixels scaled to [-1, 1].
export async function classify(img) {
  if (!ai.model) return null;
  const s = ai.size, cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const w = img.naturalWidth, h = img.naturalHeight, m = Math.min(w, h);
  cv.getContext('2d').drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, s, s);
  const out = tf.tidy(() => ai.model.predict(tf.browser.fromPixels(cv).toFloat().div(127.5).sub(1).expandDims(0)));
  const p = await out.data();
  out.dispose();
  return ai.labels.map((label, i) => ({ label, kind: kindOf(label), p: p[i] })).sort((a, b) => b.p - a.p);
}
