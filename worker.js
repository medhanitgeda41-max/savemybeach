// Save My Beach – AI relay (Cloudflare Worker, free plan).
// The app sends a photo here; this worker adds the secret GROQ_API_KEY and asks a Groq vision model
// what the photo shows. The key never reaches the phone.
//   POST /classify  { image: "data:image/jpeg;base64,...", mode: "report" | "after" }
//   -> { category, confidence, note, model }
const ALLOWED_ORIGINS = [
  'https://save-my-beach.web.app',
  'https://save-my-beach.firebaseapp.com',
  'http://localhost:5173',
];
const MODEL = 'qwen/qwen3.8-27b';
const CATEGORIES = ['animal', 'oil', 'net', 'plastic', 'fine', 'not_beach'];
const MAX_IMAGE_CHARS = 2_000_000; // ~1.5 MB JPEG

const PROMPTS = {
  report: `You check photos sent by visitors of beaches on the Al Dhafra coast (UAE) for a beach-safety app.
Choose exactly ONE category for what the photo shows:
- "animal": a living or dead marine animal or bird that is trapped, entangled, injured, oiled or stranded (turtle in a net, bird tangled in rope...).
- "oil": oil, tar balls, an oil slick, or oiled sand/rocks.
- "net": a ghost net / abandoned fishing net, large rope tangle, or a large or dangerous dumped item (drums, chemical containers, big piles of waste).
- "plastic": small litter a visitor can safely pick up (bottles, cans, bags, cups, wrappers, cigarette butts) lying on a beach, sand, rocks or in shallow water.
- "fine": a beach, sea or coast with nothing to report (natural rocks, shells, seaweed, footprints, people enjoying the beach).
- "not_beach": the photo is not of a beach/coast problem at all (indoors, a screen, a selfie, food or a drink being held, a street, a random object).
Rules: a drink or bottle held in a hand or on a table is "not_beach", not "plastic". Dark natural rocks or seaweed are "fine", not "oil".
Answer ONLY with JSON: {"category": "...", "confidence": 0.0-1.0, "note": "max 8 words describing what you see"}`,
  after: `A visitor collected beach litter and now sends a proof photo at a rubbish bin.
Choose ONE category:
- "plastic": the photo shows collected litter/trash (in a hand, a bag, or being put into or lying in a bin / rubbish container).
- "not_beach": anything else (no litter visible, a random object, a screen, a selfie).
Answer ONLY with JSON: {"category": "...", "confidence": 0.0-1.0, "note": "max 8 words describing what you see"}`,
};

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'save-my-beach ai relay', model: MODEL, key: !!env.GROQ_API_KEY }, 200, origin);
    if (req.method !== 'POST' || url.pathname !== '/classify') return json({ error: 'not found' }, 404, origin);
    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'origin not allowed' }, 403, origin);
    if (!env.GROQ_API_KEY) return json({ error: 'GROQ_API_KEY secret is not set' }, 500, origin);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, origin); }
    const image = String(body.image || '');
    const mode = body.mode === 'after' ? 'after' : 'report';
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) return json({ error: 'image must be a data URL' }, 400, origin);
    if (image.length > MAX_IMAGE_CHARS) return json({ error: 'image too large' }, 413, origin);

    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_completion_tokens: 300,
        reasoning_effort: 'none',
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: [{ type: 'text', text: PROMPTS[mode] }, { type: 'image_url', image_url: { url: image } }] }],
      }),
    });
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      return json({ error: 'groq error', status: r.status, detail }, r.status === 429 ? 429 : 502, origin);
    }
    const data = await r.json();
    let out = {};
    try { out = JSON.parse((data.choices?.[0]?.message?.content || '').replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch { /* fall through */ }
    const category = CATEGORIES.includes(out.category) ? out.category : null;
    if (!category) return json({ error: 'unreadable answer', raw: data.choices?.[0]?.message?.content?.slice(0, 200) }, 502, origin);
    const confidence = Math.max(0, Math.min(1, Number(out.confidence) || 0.7));
    return json({ category, confidence, note: String(out.note || '').slice(0, 80), model: MODEL }, 200, origin);
  },
};
