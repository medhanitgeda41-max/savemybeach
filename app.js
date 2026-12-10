import { store } from './store.js';
import { ai, loadModel, classify, cloudClassify, DANGER } from './classifier.js';
import { t, lang, setLang, applyLang } from './i18n.js';

const C = window.SMB_CONFIG;
const $app = document.getElementById('app');
const S = { live: false, cleanups: [], photoMode: 'report', pending: null, lastPos: null, tab: 'open' };

// ---------- small helpers ----------
const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MIN = 60e3;
function distM(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371e3, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtDist = m => m == null ? '?' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
const walkMin = m => Math.max(1, Math.round(m / 80));
function ago(ts) {
  const m = Math.floor((Date.now() - ts) / MIN);
  if (m < 1) return t('ago_now');
  if (m < 60) return t('ago_min', { n: m });
  if (m < 1440) return t('ago_h', { n: Math.floor(m / 60) });
  return t('ago_d', { n: Math.floor(m / 1440) });
}
const mapsUrl = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
const dirUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=walking`;
const kindLabel = k => t('k_' + k);
const KIND_ICON = { animal: '🐢', oil: '🛢️', net: '🕸️', plastic: '🧴', clean: '🏖️', other: '✅' };
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

function getPosition(timeout = 10000) {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      p => { S.lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; res(S.lastPos); },
      () => res(null), { enableHighAccuracy: true, timeout, maximumAge: 30000 });
  });
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- this phone's own profile (points never leave the phone) ----------
const me = Object.assign({ id: uid(), points: 0, history: [], usedHashes: [], credited: {}, coupons: [], reports: [], notified: {}, collection: null, guard: null },
  JSON.parse(localStorage.getItem('smb_me') || '{}'));
const saveMe = () => localStorage.setItem('smb_me', JSON.stringify(me));
saveMe();

function addPoints(n, reason, daily) {
  let give = n;
  if (daily) {
    const today = new Date().toDateString();
    const used = me.history.filter(h => h.daily && new Date(h.at).toDateString() === today).reduce((s, h) => s + h.n, 0);
    give = Math.max(0, Math.min(n, C.dailyTrashPointLimit - used));
  }
  if (give > 0) { me.points += give; me.history.unshift({ at: Date.now(), n: give, reason, daily: !!daily }); saveMe(); }
  return give;
}

// ---------- photos ----------
async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const sc = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return { img, url, dataUrl: cv.toDataURL('image/jpeg', 0.62), hash: aHash(img) };
}
function aHash(img) { // tiny perceptual hash: the same photo can't be used twice
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 8, 8);
  const d = x.getImageData(0, 0, 8, 8).data, g = [];
  for (let i = 0; i < 64; i++) g.push(d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114);
  const avg = g.reduce((a, b) => a + b) / 64;
  return g.map(v => v > avg ? 1 : 0).join('');
}
const hamming = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
const photoUsed = h => me.usedHashes.some(x => hamming(x, h) <= 4);

function pickPhoto(mode, gallery) {
  S.photoMode = mode;
  const input = document.getElementById(gallery ? 'gal' : 'cam');
  input.value = ''; input.click();
}
for (const id of ['cam', 'gal']) document.getElementById(id).addEventListener('change', e => {
  const f = e.target.files && e.target.files[0];
  if (f) handlePhoto(f, S.photoMode);
});

async function handlePhoto(file, mode) {
  if (mode === 'resolve') return guardResolve(S.resolveId, await readPhoto(file));
  const preview = URL.createObjectURL(file);
  S.live = false;
  $app.innerHTML = `<section class="screen center">
    <img class="preview pulse" src="${preview}" alt="">
    <p class="big">${t('analyzing')}</p><div class="spinner"></div></section>`;
  const posP = getPosition();
  const photo = await readPhoto(file);
  // online AI first (more accurate), the on-phone model when offline or if the online AI fails
  let preds = await cloudClassify(photo.dataUrl, mode === 'after' ? 'after' : 'report');
  if (!preds) try { preds = await classify(photo.img); } catch (e) { console.error(e); }
  const pos = await posP;
  if (mode === 'after') return finishCollection(photo, preds, pos);
  decideReport(photo, preds, pos);
}

// ---------- the AI decision: danger / small trash / fine ----------
function decideReport(photo, preds, pos) {
  S.pending = { photo, preds, pos };
  const top = preds && preds[0];
  if (top && top.kind === 'notbeach' && top.p >= C.minConfidence) return go('fine', null, { notBeach: true });
  if (!top || top.p < C.minConfidence || top.kind === 'notbeach') return go('unsure');
  if (DANGER.has(top.kind)) {
    if (top.source !== 'cloud') return go('unsure', null, { backupGuess: true });   // offline AI is less reliable: confirm first
    return createDangerCase(top.kind, top.p, false);
  }
  if (top.kind === 'plastic') return go('collect');
  go('fine');
}

function nearestGuards(pos, exclude = []) {
  const now = Date.now();
  return store.list('guards')
    .filter(g => g.active !== false && g.onDuty && now - (g.lastSeen || 0) < 20 * MIN && !exclude.includes(g.id))
    .map(g => ({ ...g, d: distM(pos, g) }))
    .sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
}

function createDangerCase(kind, p, userChosen) {
  const { photo, pos } = S.pending;
  const now = Date.now();
  // Ten photos of one oil patch become one case.
  const dup = pos && store.list('cases').find(c => c.kind === kind && !['resolved', 'dismissed'].includes(c.status)
    && now - c.createdAt < 60 * MIN && (distM(c, pos) ?? 1e9) < C.groupRadiusM);
  let id;
  if (dup) {
    id = dup.id;
    store.put('cases', { id, seen: (dup.seen || 1) + 1, reporters: [...new Set([...(dup.reporters || []), me.id])], lastReportAt: now });
  } else {
    const g = nearestGuards(pos)[0];
    id = uid();
    store.put('cases', {
      id, num: String(now).slice(-4), kind, urgency: kind === 'animal' ? 2 : 1, conf: Math.round(p * 100), userChosen,
      photo: photo.dataUrl, lat: pos?.lat ?? null, lng: pos?.lng ?? null, acc: pos ? Math.round(pos.acc) : null,
      createdAt: now, status: 'new', seen: 1, reporters: [me.id],
      assignedTo: g?.id || null, assignedName: g?.name || null, assignedDist: g?.d ?? null, escalated: false
    });
  }
  if (!me.reports.includes(id)) me.reports.unshift(id);
  saveMe();
  S.pending = null;
  go('case', id);
}

// Any open phone can push a stale alert on to the next guard (idempotent).
function runEscalation() {
  const now = Date.now();
  for (const c of store.list('cases')) {
    if (c.status === 'new' && !c.escalated && now - c.createdAt > C.escalateAfterMin * MIN) {
      const next = nearestGuards(c, c.assignedTo ? [c.assignedTo] : [])[0];
      store.put('cases', { id: c.id, escalated: true, escalatedAt: now, prevAssigned: c.assignedTo || null,
        assignedTo: next?.id || null, assignedName: next?.name || null, assignedDist: next?.d ?? null });
    }
  }
}

// Reporter gets points when a guard marks their case solved.
function creditSolvedCases() {
  for (const c of store.list('cases')) {
    if (c.status === 'resolved' && (c.reporters || []).includes(me.id) && !me.credited[c.id]) {
      me.credited[c.id] = 1;
      const n = addPoints(C.points.dangerSolved, 'danger', false);
      saveMe();
      toast(t('thanks_pts', { n }));
    }
  }
}

// ---------- small trash: collect & earn ----------
function startCollection(amount) {
  const { photo, pos } = S.pending;
  me.usedHashes.push(photo.hash);
  me.collection = { id: uid(), startedAt: Date.now(), amount, lat: pos?.lat ?? null, lng: pos?.lng ?? null };
  saveMe();
  S.pending = null;
  go('collect');
}

function allBins() { return [...C.bins, ...store.list('bins')].filter(b => b.lat != null); }

async function finishCollection(photo, preds, pos) {
  const c = me.collection;
  if (!c) return go('home');
  const err = msg => go('collect', null, { error: msg });
  if (Date.now() - c.startedAt > C.collectWindowMin * MIN) { me.collection = null; saveMe(); return go('collect', null, { error: t('expired', { min: C.collectWindowMin }), ended: true }); }
  if (photoUsed(photo.hash)) return err(t('err_same_photo'));
  if (preds && !preds.slice(0, 2).some(x => x.kind === 'plastic' && x.p >= 0.3)) return err(t('err_not_trash'));
  if (pos) {
    const near = allBins().map(b => distM(pos, b)).sort((a, b) => a - b)[0];
    if (near != null && near < 2000 && near > C.binRadiusM + Math.min(pos.acc || 0, 50)) return err(t('err_far', { d: fmtDist(near) }));
  }
  me.usedHashes.push(photo.hash);
  me.usedHashes = me.usedHashes.slice(-300);
  const n = addPoints(C.points[c.amount], 'trash', true);
  store.put('cleanups', { id: c.id, at: Date.now(), amount: c.amount, points: n, lat: pos?.lat ?? c.lat, lng: pos?.lng ?? c.lng, minutes: Math.round((Date.now() - c.startedAt) / MIN) });
  me.collection = null; saveMe();
  go('collected', null, { n, photo: photo.dataUrl });
}

// ---------- guard side ----------
const myGuard = () => me.guard && store.get('guards', me.guard.id);
const guardUnlocked = () => sessionStorage.getItem('smb_unlocked') === me.guard?.id;
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

function relevantToMe(c) {
  return c.status === 'new' && (c.assignedTo === me.guard.id || !c.assignedTo || c.escalated);
}

let audioCtx;
function beep() {
  try {
    audioCtx = audioCtx || new AudioContext();
    [0, 0.35, 0.7].forEach(dt => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.25, audioCtx.currentTime + dt); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dt + 0.3);
      o.start(audioCtx.currentTime + dt); o.stop(audioCtx.currentTime + dt + 0.3);
    });
  } catch {}
}

async function notifyGuard() {
  const g = myGuard();
  if (!g || !g.onDuty || g.active === false) return;
  for (const c of store.list('cases')) {
    const tag = c.id + (c.escalated ? ':esc' : '');
    if (!relevantToMe(c) || me.notified[tag]) continue;
    me.notified[tag] = Date.now(); saveMe();
    const d = distM(S.lastPos, c);
    const title = t('notif_title', { kind: kindLabel(c.kind) });
    const body = t('notif_body', { where: d != null ? t('away', { d: fmtDist(d), min: walkMin(d) }) : t('seen_n', { n: c.seen || 1 }) });
    navigator.vibrate?.([400, 150, 400, 150, 400]);
    beep();
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (reg) reg.showNotification(title, { body, tag: c.id, renotify: true, requireInteraction: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', vibrate: [400, 150, 400], data: { url: './#/guard' } });
        else new Notification(title, { body });
      }
    } catch (e) { console.warn(e); }
  }
}

let heartbeat, guardWatch, wakeLock;
function startDutyTracking() {
  stopDutyTracking();
  const beat = () => { const g = myGuard(); if (g?.onDuty) store.put('guards', { id: g.id, lastSeen: Date.now(), ...(S.lastPos ? { lat: S.lastPos.lat, lng: S.lastPos.lng } : {}) }); };
  if (navigator.geolocation) {
    let last = 0;
    guardWatch = navigator.geolocation.watchPosition(p => {
      S.lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
      if (Date.now() - last > 60e3) { last = Date.now(); beat(); }
    }, () => {}, { enableHighAccuracy: true, maximumAge: 30000 });
  }
  heartbeat = setInterval(beat, 2 * MIN);
  beat();
  navigator.wakeLock?.request('screen').then(l => { wakeLock = l; }).catch(() => {});
}
function stopDutyTracking() {
  clearInterval(heartbeat);
  if (guardWatch != null) navigator.geolocation.clearWatch(guardWatch);
  guardWatch = null;
  wakeLock?.release().catch(() => {}); wakeLock = null;
}

function guardResolve(id, photo) {
  store.put('cases', { id, status: 'resolved', resolvedAt: Date.now(), resolvedBy: me.guard.name, afterPhoto: photo.dataUrl });
  go('guard');
}

// ---------- maps ----------
function makeMap(el, center, zoom) {
  const m = L.map(el, { attributionControl: true }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  S.cleanups.push(() => m.remove());
  return m;
}
const dot = (color) => ({ radius: 9, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 });

// ---------- rendering ----------
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S.name === 'home') route(); });

function topbar(title, backTo = '#/home') {
  return `<header class="topbar">
    ${backTo ? `<a class="iconbtn" href="${backTo}" aria-label="${t('back')}">${lang === 'ar' ? '→' : '←'}</a>` : '<span class="logo"><img src="icons/icon.svg" alt=""></span>'}
    <h1>${esc(title)}</h1>
    <button class="langbtn" data-act="lang">${lang === 'ar' ? 'EN' : 'ع'}</button></header>`;
}

function statusPill(c) {
  const cls = { new: c.escalated ? 'red' : 'amber', accepted: 'blue', resolved: 'green', dismissed: 'grey' }[c.status];
  return `<span class="pill ${cls}">${t('st_' + c.status)}</span>`;
}

function caseFacts(c, forGuard) {
  const d = forGuard ? distM(S.lastPos, c) : null;
  return `<dl class="facts">
    <dt>${t('where')}</dt><dd>${c.lat != null ? `${d != null ? t('away', { d: fmtDist(d), min: walkMin(d) }) + ' · ' : ''}<a href="${mapsUrl(c)}" target="_blank" rel="noopener">${t('map_link')}</a>${c.acc ? ` <span class="muted">±${c.acc} m</span>` : ''}` : t('no_gps')}</dd>
    <dt>${t('seen')}</dt><dd>${(c.seen || 1) === 1 ? t('seen_1') : t('seen_n', { n: c.seen })} · ${ago(c.lastReportAt || c.createdAt)}</dd>
    ${c.alive ? `<dt>${t('alive_q')}</dt><dd>${t(c.alive)}</dd>` : ''}
    ${c.size ? `<dt>${t('size_q')}</dt><dd>${t('size_' + c.size)}</dd>` : ''}
    <dt>${t('bring')}</dt><dd>${t('bring_' + c.kind)}</dd>
    <dt>${t('confidence')}</dt><dd>${c.userChosen ? t('chosen_by_user') : c.conf + '%'}</dd>
  </dl>`;
}

const screens = {
  home() {
    S.live = true;
    const status = { loading: t('ai_loading'), ready: t(C.cloudAIUrl && navigator.onLine ? 'ai_ready_cloud' : 'ai_ready'), placeholder: t('ai_placeholder'), missing: t('ai_missing') }[ai.status];
    const sync = { local: t('sync_local'), cloud: t('sync_cloud'), offline: t('sync_offline') }[store.mode];
    const mine = me.reports.map(id => store.get('cases', id)).filter(Boolean).slice(0, 8);
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches && !navigator.standalone;
    const col = me.collection;
    return `<section class="hero">
      <div class="hero-top"><span class="brand"><img src="icons/icon.svg" alt=""> ${t('app_name')}</span>
        <span><a class="pts" href="#/rewards">★ ${t('points_n', { n: me.points })}</a>
        <button class="langbtn" data-act="lang">${lang === 'ar' ? 'EN' : 'ع'}</button></span></div>
      <h1>${t('tagline')}</h1>
      <button class="btn primary xl" data-act="photo">📷 ${t('take_photo')}</button>
      <button class="btn ghost" data-act="gallery">${t('from_gallery')}</button>
      <p class="status ${ai.status}">${status}</p>
    </section>
    <section class="screen">
      ${col ? `<a class="banner" href="#/collect">♻️ ${t('collect_title')} · <span data-countdown="${col.startedAt + C.collectWindowMin * MIN}"></span></a>` : ''}
      ${installEvt ? `<button class="btn ghost" data-act="install">⬇ ${t('install')}</button>` : ios ? `<p class="hint">${t('install_ios')}</p>` : ''}
      <h2>${t('my_reports')}</h2>
      ${mine.length ? `<ul class="list">${mine.map(c => `<li><a href="#/case/${c.id}"><img src="${c.photo || 'icons/icon-192.png'}" alt="">
        <span><b>${KIND_ICON[c.kind]} ${kindLabel(c.kind)}</b><small>${ago(c.createdAt)}</small></span>${statusPill(c)}</a></li>`).join('')}</ul>`
        : `<p class="muted">${t('no_reports')}</p>`}
      <p class="sync">${sync}</p>
      <nav class="footer-links"><a href="#/guard">🛟 ${t('guard_link')}</a><a href="#/admin">🏛️ ${t('dash_link')}</a></nav>
    </section>`;
  },

  unsure() {
    const p = S.pending; if (!p) return go('home');
    const top = p.preds && p.preds[0];
    return `${topbar(t('unsure_title'))}<section class="screen">
      <img class="preview" src="${p.photo.dataUrl}" alt="">
      <p>${!top ? t('unsure_nomodel') : t(S.opts && S.opts.backupGuess ? 'backup_body' : 'unsure_body', { label: kindLabel(top.kind), p: Math.round(top.p * 100) })}</p>
      <h3 class="danger-h">🚨 ${t('group_danger')}</h3>
      <div class="grid3">${['animal', 'oil', 'net'].map(k => `<button class="btn danger" data-act="choose" data-kind="${k}">${KIND_ICON[k]}<br>${kindLabel(k)}</button>`).join('')}</div>
      <h3>♻️ ${t('group_trash')}</h3>
      <button class="btn green" data-act="choose" data-kind="plastic">${KIND_ICON.plastic} ${kindLabel('plastic')}</button>
      <h3>${t('group_fine')}</h3>
      <button class="btn ghost" data-act="choose" data-kind="clean">${KIND_ICON.clean} ${kindLabel('clean')}</button>
      <button class="btn link" data-act="photo">${t('retake')}</button>
    </section>`;
  },

  fine() {
    const p = S.pending; if (!p) return go('home');
    const nb = S.opts && S.opts.notBeach, note = p.preds && p.preds[0] && p.preds[0].note;
    return `${topbar(t(nb ? 'notbeach_title' : 'fine_title'))}<section class="screen center">
      <img class="preview" src="${p.photo.dataUrl}" alt="">
      <div class="okmark">${nb ? '🤔' : '✓'}</div>
      <h2>${t(nb ? 'notbeach_title' : 'fine_title')}</h2><p>${t(nb ? 'notbeach_body' : 'fine_body')}</p>
      ${note ? `<p class="muted">AI: “${esc(note)}”</p>` : ''}
      <a class="btn primary" href="#/home">${t('home')}</a>
      <button class="btn link" data-act="override">${t('fine_wrong')}</button>
    </section>`;
  },

  case(id) {
    S.live = true;
    const c = store.get('cases', id); if (!c) return go('home');
    const waiting = store.isPending('cases', c.id) || (store.mode === 'cloud' && !navigator.onLine);
    const steps = [[waiting ? 'step_saved' : 'step_sent', !waiting], ['step_going', ['accepted', 'resolved'].includes(c.status)], ['step_done', c.status === 'resolved']];
    let who;
    if (waiting) who = t('saved_offline');
    else if (c.status === 'new') who = c.escalated ? t('escalated', { min: C.escalateAfterMin })
      : c.assignedName ? (c.assignedDist != null ? t('sent_to', { name: esc(c.assignedName), min: walkMin(c.assignedDist) }) : t('sent_to_name', { name: esc(c.assignedName) }))
      : nearestGuards(c).length ? t('sent_all') : t('no_guard');
    const wa = C.municipalityWhatsApp && c.status === 'new' && (c.escalated || !c.assignedTo)
      ? `https://wa.me/${C.municipalityWhatsApp}?text=${encodeURIComponent(`Save My Beach · ${kindLabel(c.kind)} · ${c.lat != null ? mapsUrl(c) : ''}`)}` : '';
    return `${topbar(t('case_n', { n: c.num }))}<section class="screen">
      <div class="alertcard ${c.urgency === 2 ? 'urgent' : ''}">
        <p class="eyebrow">${c.urgency === 2 ? t('urgent') : t('high')} · ${t('case_n', { n: c.num })}</p>
        <h2>${KIND_ICON[c.kind]} ${kindLabel(c.kind)}</h2>
        <img class="preview" src="${c.photo || ''}" alt="">
        ${caseFacts(c, false)}
      </div>
      <ol class="steps">${steps.map(([k, on]) => `<li class="${on ? 'on' : ''}">${t(k)}</li>`).join('')}</ol>
      ${who ? `<p class="note ${c.escalated || waiting ? 'warn' : ''}">${who}</p>` : ''}
      ${c.status === 'accepted' ? `<p class="note">${t('accepted_by', { name: esc(c.acceptedBy) })}</p>` : ''}
      ${wa ? `<a class="btn green" href="${wa}" target="_blank" rel="noopener">💬 ${t('whatsapp')}</a>` : ''}
      ${C.emergencyPhone ? `<a class="btn ghost" href="tel:${C.emergencyPhone}">📞 ${t('call', { phone: C.emergencyPhone })}</a>` : ''}
      ${c.status === 'new' || c.status === 'accepted' ? (c.kind === 'animal'
        ? `<h3>${t('alive_q')}</h3><div class="chips">${['yes', 'no', 'unsure'].map(v => `<button class="chip ${c.alive === v ? 'on' : ''}" data-act="detail" data-id="${c.id}" data-f="alive" data-v="${v}">${t(v)}</button>`).join('')}</div>`
        : c.kind === 'oil' ? `<h3>${t('size_q')}</h3><div class="chips">${['small', 'big'].map(v => `<button class="chip ${c.size === v ? 'on' : ''}" data-act="detail" data-id="${c.id}" data-f="size" data-v="${v}">${t('size_' + v)}</button>`).join('')}</div>` : '') : ''}
      ${c.status === 'resolved' ? `<div class="success"><h3>✓ ${t('resolved_by', { name: esc(c.resolvedBy) })}</h3>
        ${c.afterPhoto ? `<p class="muted">${t('after_photo')}</p><img class="preview" src="${c.afterPhoto}" alt="">` : ''}
        <p class="big">${t('thanks_pts', { n: C.points.dangerSolved })}</p></div>` : ''}
      <a class="btn ghost" href="#/home">${t('home')}</a>
    </section>`;
  },

  collect(_, opts = {}) {
    const col = me.collection;
    if (!col) {
      if (opts.ended) return `${topbar(t('collect_title'))}<section class="screen center"><p class="note warn">${esc(opts.error)}</p><a class="btn primary" href="#/home">${t('home')}</a></section>`;
      const p = S.pending; if (!p) return go('home');
      if (photoUsed(p.photo.hash)) return `${topbar(t('collect_title'))}<section class="screen center"><p class="note warn">${t('err_same_photo')}</p><button class="btn primary" data-act="photo">${t('retake')}</button></section>`;
      return `${topbar(t('collect_title'))}<section class="screen">
        <img class="preview" src="${p.photo.dataUrl}" alt="">
        <p class="note">🧤 ${t('safety')}</p>
        <h3>${t('how_many')}</h3>
        <div class="grid3">${['small', 'medium', 'bag'].map(a => `<button class="btn green" data-act="amount" data-a="${a}">${t('amt_' + a)}<br><small>+${C.points[a]}</small></button>`).join('')}</div>
        <button class="btn link" data-act="override">🚨 ${t('group_danger')}</button>
      </section>`;
    }
    const here = S.lastPos;
    const bins = allBins().map(b => ({ ...b, d: distM(here, b) })).sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    const b = bins[0] && (bins[0].d == null || bins[0].d < 2000) ? bins[0] : null;
    // live location only while this screen is open
    if (navigator.geolocation && !S.collectWatch) {
      let last = 0;
      S.collectWatch = navigator.geolocation.watchPosition(p => {
        S.lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
        if (Date.now() - last > 15000) { last = Date.now(); if (S.name === 'collect') route(); }
      }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
    }
    afterRender(() => {
      const el = document.getElementById('binmap'); if (!el) return;
      const center = here ? [here.lat, here.lng] : b ? [b.lat, b.lng] : C.mapCenter;
      const m = makeMap(el, center, here || b ? 17 : C.mapZoom);
      if (here) L.circleMarker([here.lat, here.lng], dot('#2f80ed')).addTo(m);
      bins.slice(0, 15).forEach(x => L.marker([x.lat, x.lng]).addTo(m).bindPopup(esc(x.name || t('nearest_bin'))));
      if (here && b) m.fitBounds([[here.lat, here.lng], [b.lat, b.lng]], { padding: [40, 40], maxZoom: 18 });
    });
    return `${topbar(t('collect_title'))}<section class="screen">
      <p class="timer">⏱ <span data-countdown="${col.startedAt + C.collectWindowMin * MIN}"></span></p>
      ${opts.error ? `<p class="note warn">${esc(opts.error)}</p>` : ''}
      <h3>🗑️ ${t('nearest_bin')}</h3>
      ${b ? `<p><b>${esc(b.name || t('nearest_bin'))}</b>${b.d != null ? ` · ${t('away', { d: fmtDist(b.d), min: walkMin(b.d) })}` : ''}</p>
        <a class="btn ghost" href="${dirUrl(b)}" target="_blank" rel="noopener">🧭 ${t('directions')}</a>` : `<p class="muted">${t('no_bins')}</p>`}
      <div id="binmap" class="map"></div>
      <p class="muted small">${t('loc_note')}</p>
      <button class="btn primary xl" data-act="after">📷 ${t('at_bin')}</button>
      <button class="btn link" data-act="cancelcollect">${t('cancel')}</button>
    </section>`;
  },

  collected(_, o = {}) {
    return `${topbar(t('collect_title'))}<section class="screen center">
      ${o.photo ? `<img class="preview" src="${o.photo}" alt="">` : ''}
      <div class="okmark">★</div>
      <h2>${o.n > 0 ? t('collect_ok', { n: o.n }) : t('daily_limit')}</h2>
      <p>${t('collect_ok_body')}</p>
      <a class="btn primary" href="#/rewards">${t('rewards')}</a><a class="btn ghost" href="#/home">${t('home')}</a>
    </section>`;
  },

  rewards() {
    const cost = C.rewardCost, need = Math.max(0, cost - me.points);
    return `${topbar(t('rewards'))}<section class="screen">
      <div class="bigcard"><p>${t('balance')}</p><p class="num">${me.points}</p>
        <div class="bar"><span style="width:${Math.min(100, me.points / cost * 100)}%"></span></div>
        <p>${need ? t('to_next', { n: need }) : ''}</p>
        <button class="btn primary" data-act="redeem" ${need ? 'disabled' : ''}>${t('redeem', { n: cost })}</button></div>
      ${me.coupons.length ? `<h3>${t('coupons')}</h3>${me.coupons.map(c => `<div class="coupon"><b>${c.code}</b><span>10% · ${new Date(c.at).toLocaleDateString()}</span><small>${t('show_code')}</small></div>`).join('')}` : ''}
      <h3>${t('how_earn')}</h3>
      <table class="tbl">${[['pt_small', C.points.small], ['pt_medium', C.points.medium], ['pt_bag', C.points.bag], ['pt_danger', C.points.dangerSolved]].map(([k, n]) => `<tr><td>${t(k)}</td><td>+${n}</td></tr>`).join('')}</table>
      <h3>${t('partners')}</h3><ul class="plain">${C.partners.map(p => `<li>🏪 ${esc(p.name)} · ${esc(p.offer)}</li>`).join('')}</ul>
      ${me.history.length ? `<h3>${t('history')}</h3><table class="tbl">${me.history.slice(0, 20).map(h => `<tr><td>${t('r_' + h.reason)} · ${ago(h.at)}</td><td>${h.n > 0 ? '+' : ''}${h.n}</td></tr>`).join('')}</table>` : ''}
    </section>`;
  },

  guard() {
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    if (!me.guard) {
      return `${topbar(t('guard_title'))}<section class="screen"><form class="form" data-form="join">
        <label>${t('invite_code')}<input name="code" required autocomplete="off" value="${esc(q.get('invite') || '')}"></label>
        <label>${t('your_name')}<input name="name" required maxlength="40"></label>
        <label>${t('set_pin')}<input name="pin" required inputmode="numeric" pattern="[0-9]{4}" maxlength="4" type="password"></label>
        <button class="btn primary">${t('join')}</button><p class="err"></p></form></section>`;
    }
    const g = myGuard();
    if (g && g.active === false) {
      return `${topbar(t('guard_title'))}<section class="screen center"><p class="note warn">${t('removed')}</p><button class="btn ghost" data-act="guardout">${t('log_out')}</button></section>`;
    }
    if (!guardUnlocked()) {
      return `${topbar(t('guard_title'))}<section class="screen"><form class="form" data-form="unlock">
        <p><b>${esc(me.guard.name)}</b> · ${esc(me.guard.zone)}</p>
        <label>${t('enter_pin')}<input name="pin" required inputmode="numeric" maxlength="4" type="password" autofocus></label>
        <button class="btn primary">${t('unlock')}</button><p class="err"></p></form>
        <button class="btn link" data-act="guardout">${t('log_out')}</button></section>`;
    }
    S.live = true;
    const onDuty = !!g?.onDuty;
    if (onDuty && guardWatch == null) startDutyTracking();
    const all = store.list('cases');
    const open = all.filter(c => ['new', 'accepted'].includes(c.status))
      .sort((a, b) => (relevantToMe(b) - relevantToMe(a)) || (b.urgency - a.urgency) || (b.escalated - a.escalated) || (a.createdAt - b.createdAt));
    const done = all.filter(c => ['resolved', 'dismissed'].includes(c.status)).sort((a, b) => (b.resolvedAt || b.updatedAt) - (a.resolvedAt || a.updatedAt)).slice(0, 30);
    const list = S.tab === 'open' ? open : done;
    return `${topbar(t('guard_title'))}<section class="screen">
      <div class="dutybar ${onDuty ? 'on' : ''}"><div><b>${esc(me.guard.name)}</b><small>${t('zone')}: ${esc(me.guard.zone)}</small></div>
        <button class="switch ${onDuty ? 'on' : ''}" data-act="duty" role="switch" aria-checked="${onDuty}">${onDuty ? t('on_duty') : t('off_duty')}</button></div>
      <p class="muted small">${t('on_duty_hint')}</p>
      <div class="tabs"><button class="${S.tab === 'open' ? 'on' : ''}" data-act="tab" data-t="open">${t('open_cases')} (${open.length})</button>
        <button class="${S.tab === 'done' ? 'on' : ''}" data-act="tab" data-t="done">${t('done_cases')}</button></div>
      ${list.length ? list.map(c => `<article class="gcard ${c.urgency === 2 ? 'urgent' : ''}">
        <div class="ghead"><span class="eyebrow">${c.urgency === 2 ? t('urgent') : t('high')} · ${t('case_n', { n: c.num })}</span>${statusPill(c)}</div>
        ${c.status === 'new' && c.assignedTo === me.guard.id ? `<span class="pill orange">${t('assigned_you')}</span>` : ''}
        ${c.escalated && c.status === 'new' ? `<span class="pill red">${t('escalated', { min: C.escalateAfterMin }).split(':')[0]}</span>` : ''}
        <h3>${KIND_ICON[c.kind]} ${kindLabel(c.kind)}</h3>
        <img class="preview" src="${c.photo || ''}" alt="" loading="lazy">
        ${caseFacts(c, true)}
        ${c.status === 'accepted' ? `<p class="note">${t('accepted_by', { name: esc(c.acceptedBy) })}</p>` : ''}
        ${c.status === 'resolved' ? `<p class="note">${t('resolved_by', { name: esc(c.resolvedBy) })}</p>${c.afterPhoto ? `<img class="preview" src="${c.afterPhoto}" alt="">` : ''}` : ''}
        ${['new', 'accepted'].includes(c.status) ? `<div class="row">
          ${c.status === 'new' ? `<button class="btn primary" data-act="accept" data-id="${c.id}">${t('accept')}</button>` : `<button class="btn green" data-act="resolve" data-id="${c.id}">${t('resolve')}</button>`}
          ${c.lat != null ? `<a class="btn ghost" href="${dirUrl(c)}" target="_blank" rel="noopener">🧭 ${t('navigate')}</a>` : ''}</div>
          <button class="btn link" data-act="dismiss" data-id="${c.id}">${t('dismiss')}</button>` : ''}
      </article>`).join('') : `<p class="muted center">${t('no_open')}</p>`}
      <button class="btn ghost" data-act="addbin">🗑️ ${t('add_bin')}</button>
      <button class="btn link" data-act="guardout">${t('log_out')}</button>
    </section>`;
  },

  admin() {
    if (sessionStorage.getItem('smb_admin') !== '1') {
      return `${topbar(t('admin_title'))}<section class="screen"><form class="form" data-form="admin">
        <label>${t('admin_pin')}<input name="pin" type="password" inputmode="numeric" required></label>
        <button class="btn primary">${t('unlock')}</button><p class="err"></p></form></section>`;
    }
    S.live = true;
    const cases = store.list('cases'), cl = store.list('cleanups'), guards = store.list('guards');
    const resp = cases.filter(c => c.acceptedAt).map(c => (c.acceptedAt - c.createdAt) / MIN);
    const fix = cases.filter(c => c.resolvedAt).map(c => (c.resolvedAt - c.createdAt) / MIN);
    const stat = (n, k) => `<div class="stat"><b>${n ?? '–'}</b><span>${t(k)}</span></div>`;
    const kinds = ['animal', 'oil', 'net'].map(k => [k, cases.filter(c => c.kind === k).length]);
    const maxK = Math.max(1, ...kinds.map(x => x[1]));
    const base = location.href.split('#')[0];
    afterRender(() => {
      const m = makeMap(document.getElementById('adminmap'), C.mapCenter, C.mapZoom);
      const pts = [];
      const col = { new: '#d64545', accepted: '#2f80ed', resolved: '#1f7a5c', dismissed: '#8a9aa0' };
      cases.filter(c => c.lat != null).forEach(c => { pts.push([c.lat, c.lng]); L.circleMarker([c.lat, c.lng], dot(col[c.status])).addTo(m).bindPopup(`${KIND_ICON[c.kind]} ${esc(kindLabel(c.kind))}<br>${t('st_' + c.status)} · ${ago(c.createdAt)}`); });
      allBins().forEach(b => { pts.push([b.lat, b.lng]); L.marker([b.lat, b.lng]).addTo(m).bindPopup('🗑️ ' + esc(b.name || '')); });
      if (pts.length) m.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
    });
    return `${topbar(t('admin_title'))}<section class="screen wide">
      <div class="stats">${stat(cases.length, 's_reports')}${stat(cases.filter(c => ['new', 'accepted'].includes(c.status)).length, 's_open')}
        ${stat(cases.filter(c => c.status === 'resolved').length, 's_resolved')}${stat(cases.filter(c => c.kind === 'animal' && c.status === 'resolved').length, 's_animals')}
        ${stat(median(resp)?.toFixed(1), 's_resp')}${stat(median(fix)?.toFixed(1), 's_fix')}
        ${stat(cl.length, 's_cleanups')}${stat(cl.filter(x => x.amount === 'bag').length, 's_bags')}</div>
      <div id="adminmap" class="map tall"></div>
      <h3>${t('by_kind')}</h3>
      ${kinds.map(([k, n]) => `<div class="hbar"><span>${KIND_ICON[k]} ${kindLabel(k)}</span><i style="width:${n / maxK * 100}%"></i><b>${n}</b></div>`).join('')}
      <h3>${t('guards')}</h3>
      ${guards.length ? `<table class="tbl">${guards.map(g => `<tr><td>${esc(g.name)}<small> · ${esc(g.zone)}</small></td>
        <td>${g.active === false ? t('removed_short') : g.onDuty ? '🟢 ' + t('on_duty') : '⚪ ' + t('off_duty')}</td>
        <td>${g.active === false ? '' : `<button class="btn mini" data-act="removeguard" data-id="${g.id}">${t('remove')}</button>`}</td></tr>`).join('')}</table>` : `<p class="muted">${t('none')}</p>`}
      <h3>${t('invites')}</h3>
      ${Object.entries(C.guardInvites).map(([code, zone]) => { const link = `${base}#/guard?invite=${encodeURIComponent(code)}`; return `<div class="invite"><span>${esc(zone)}</span><code>${esc(link)}</code><button class="btn mini" data-act="copy" data-v="${esc(link)}">${t('copy')}</button></div>`; }).join('')}
      <h3>${t('bins')} (${allBins().length})</h3>
      <div class="row"><button class="btn ghost" data-act="csv">⬇ ${t('export_csv')}</button>
        ${store.mode !== 'cloud' ? `<button class="btn link" data-act="reset">${t('reset_demo')}</button>` : ''}</div>
    </section>`;
  }
};

// ---------- router ----------
let pendingAfter = [];
const afterRender = fn => pendingAfter.push(fn);

function go(name, arg, opts) {
  const h = `#/${name}${arg ? '/' + arg : ''}`;
  S.opts = opts || null;
  if (location.hash !== h) history.replaceState(null, '', h);
  route();
}

function route() {
  const [path] = (location.hash || '#/home').slice(2).split('?');
  const [name, arg] = path.split('/');
  if (name !== 'collect' && S.collectWatch != null) { navigator.geolocation.clearWatch(S.collectWatch); S.collectWatch = null; }
  S.cleanups.forEach(f => { try { f(); } catch {} }); S.cleanups = [];
  pendingAfter = [];
  S.live = false;
  const fn = screens[name] || screens.home;
  S.name = screens[name] ? name : 'home';
  const html = fn(arg, S.opts || {});
  if (typeof html === 'string') {
    const y = S.lastRoute === location.hash ? scrollY : 0;
    $app.innerHTML = html;
    S.lastRoute = location.hash;
    scrollTo(0, y);
    tick();
    pendingAfter.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  }
}
addEventListener('hashchange', () => { S.opts = null; route(); });

function tick() {
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const left = Math.max(0, Math.ceil((+el.dataset.countdown - Date.now()) / MIN));
    el.textContent = t('min_left', { min: left });
  });
}
setInterval(() => { tick(); runEscalation(); }, 15000);

// ---------- actions ----------
const actions = {
  lang() { setLang(lang === 'ar' ? 'en' : 'ar'); route(); },
  photo() { pickPhoto('report'); },
  gallery() { pickPhoto('report', true); },
  after() { pickPhoto('after'); },
  install() { installEvt?.prompt(); installEvt = null; },
  choose(el) {
    const k = el.dataset.kind;
    if (DANGER.has(k)) return createDangerCase(k, 1, true);
    if (k === 'plastic') return go('collect');
    go('fine');
  },
  override() { go('unsure'); },
  amount(el) { startCollection(el.dataset.a); },
  cancelcollect() { me.collection = null; saveMe(); go('home'); },
  detail(el) { store.put('cases', { id: el.dataset.id, [el.dataset.f]: el.dataset.v }); },
  redeem() {
    if (me.points < C.rewardCost) return;
    const code = 'SMB-' + Math.random().toString(36).slice(2, 6).toUpperCase() + '-10';
    me.points -= C.rewardCost; me.coupons.unshift({ code, at: Date.now() });
    me.history.unshift({ at: Date.now(), n: -C.rewardCost, reason: 'redeem' }); saveMe(); route();
  },
  async duty() {
    const g = myGuard(); const on = !g?.onDuty;
    beep(); // unlocks sound on iOS with this tap
    if (on && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} }
    if (on) { await getPosition(); startDutyTracking(); } else stopDutyTracking();
    store.put('guards', { id: me.guard.id, name: me.guard.name, zone: me.guard.zone, onDuty: on, lastSeen: Date.now(), active: true, ...(S.lastPos ? { lat: S.lastPos.lat, lng: S.lastPos.lng } : {}) });
    notifyGuard();
  },
  tab(el) { S.tab = el.dataset.t; route(); },
  accept(el) { store.put('cases', { id: el.dataset.id, status: 'accepted', acceptedAt: Date.now(), acceptedBy: me.guard.name, acceptedById: me.guard.id }); },
  resolve(el) { S.resolveId = el.dataset.id; pickPhoto('resolve'); },
  dismiss(el) { if (confirm(t('dismiss') + '?')) store.put('cases', { id: el.dataset.id, status: 'dismissed', resolvedAt: Date.now(), resolvedBy: me.guard.name }); },
  async addbin() {
    const p = await getPosition();
    if (!p) return toast(t('need_gps'));
    store.put('bins', { id: uid(), name: `${me.guard.zone} · ${new Date().toLocaleDateString()}`, lat: p.lat, lng: p.lng, addedBy: me.guard.name });
    toast(t('bin_added'));
  },
  guardout() {
    if (me.guard) store.put('guards', { id: me.guard.id, onDuty: false });
    stopDutyTracking(); me.guard = null; saveMe(); sessionStorage.removeItem('smb_unlocked'); go('home');
  },
  removeguard(el) { store.put('guards', { id: el.dataset.id, active: false, onDuty: false }); },
  async copy(el) { try { await navigator.clipboard.writeText(el.dataset.v); toast(t('copied')); } catch { prompt('', el.dataset.v); } },
  csv() {
    const cols = ['num', 'kind', 'status', 'createdAt', 'acceptedAt', 'resolvedAt', 'lat', 'lng', 'seen', 'conf', 'userChosen', 'escalated', 'acceptedBy', 'resolvedBy'];
    const iso = v => v ? new Date(v).toISOString() : '';
    const rows = store.list('cases').sort((a, b) => a.createdAt - b.createdAt).map(c => cols.map(k => /At$/.test(k) ? iso(c[k]) : c[k] ?? '').map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const cl = store.list('cleanups').map(x => ['cleanup', x.amount, 'done', iso(x.at), '', '', x.lat ?? '', x.lng ?? '', '', '', '', '', '', ''].map(v => `"${v}"`).join(','));
    const blob = new Blob([[cols.join(','), ...rows, ...cl].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `save-my-beach-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  },
  reset() { if (confirm(t('reset_demo') + '?')) { store.resetLocal(); route(); } }
};

$app.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  e.preventDefault();
  actions[el.dataset.act]?.(el);
});

const forms = {
  async join(f, err) {
    const code = f.code.value.trim().toUpperCase();
    const zone = Object.entries(C.guardInvites).find(([k]) => k.toUpperCase() === code)?.[1];
    if (!zone) return err(t('bad_invite'));
    if (!/^\d{4}$/.test(f.pin.value)) return err(t('bad_pin'));
    const id = uid();
    me.guard = { id, name: f.name.value.trim(), zone, pin: await sha(id + f.pin.value) };
    saveMe();
    store.put('guards', { id, name: me.guard.name, zone, active: true, onDuty: false, joinedAt: Date.now() });
    sessionStorage.setItem('smb_unlocked', id);
    go('guard');
  },
  async unlock(f, err) {
    if (await sha(me.guard.id + f.pin.value) !== me.guard.pin) return err(t('wrong_pin'));
    sessionStorage.setItem('smb_unlocked', me.guard.id); route();
  },
  admin(f, err) {
    if (f.pin.value !== C.adminPin) return err(t('wrong_pin'));
    sessionStorage.setItem('smb_admin', '1'); route();
  }
};
$app.addEventListener('submit', e => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault();
  const errEl = f.querySelector('.err');
  forms[f.dataset.form](f, msg => { errEl.textContent = msg; });
});

// ---------- start ----------
applyLang();
for (const ev of ['online', 'offline']) addEventListener(ev, () => { if (S.live && !document.querySelector('input:focus')) route(); });
store.on(() => {
  creditSolvedCases();
  if (me.guard && guardUnlocked()) notifyGuard();
  if (S.live && !document.querySelector('input:focus')) route();
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // When a new version has been downloaded, reload into it (only on the home screen, so no report is interrupted).
  const hadController = !!navigator.serviceWorker.controller;
  let updateReady = false;
  const applyUpdate = () => { if (updateReady && (!location.hash || location.hash === '#/home')) { updateReady = false; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { updateReady = true; applyUpdate(); } });
  addEventListener('hashchange', applyUpdate);
  navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(e => console.warn('SW', e));
}
(async () => {
  route();
  await store.init();
  route();
  await loadModel();
  if (S.name === 'home') route();
  runEscalation();
})();
