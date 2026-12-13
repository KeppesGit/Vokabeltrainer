(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ================= Daten =================
const LS = 'vokapp-v1', LSKEY = 'vokapp-key', LSVOICES = 'vokapp-voices';
const BRITISH = [ // Standardstimmen von ElevenLabs mit britischem Akzent
  { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice', labels: { accent: 'british', gender: 'female' } },
  { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily', labels: { accent: 'british', gender: 'female' } },
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George', labels: { accent: 'british', gender: 'male' } },
  { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel', labels: { accent: 'british', gender: 'male' } }
];
const DEF = {
  dir: 'de-en', think: 5, gap: 2, twice: true, shuffle: false, skipArch: true, from: 1, to: 0,
  en: { voice: 'Xb7hH8MSUJpSbSDYk0k2', model: 'eleven_multilingual_v2', speed: 0.9 },
  de: { voice: 'Xb7hH8MSUJpSbSDYk0k2', model: 'eleven_turbo_v2_5', speed: 1 }
};
const DEFSTATS = { stars: 0, streak: 0, last: '' };
let S = { words: [], set: structuredClone(DEF), stats: { ...DEFSTATS } };
let apiKey = localStorage.getItem(LSKEY) || '';
// Schlüssel sind ein einziges „Wort“ ohne Leerzeichen; alles andere ist versehentlich mitkopierter Text.
function extractKey(raw, prefer) {
  const t = String(raw || '').trim();
  if (!t) return '';
  const p = prefer && t.match(prefer);
  if (p) return p[0];
  if (/^[A-Za-z0-9_\-.]{20,200}$/.test(t)) return t;
  const tokens = (t.match(/[A-Za-z0-9_\-]{24,200}/g) || []).sort((a, b) => b.length - a.length);
  return tokens.length === 1 ? tokens[0] : null;
}
if (apiKey) { const k = extractKey(apiKey, /sk_[A-Za-z0-9]{20,}/); apiKey = k || ''; apiKey ? localStorage.setItem(LSKEY, apiKey) : localStorage.removeItem(LSKEY); }
let voiceList = (() => { try { return JSON.parse(localStorage.getItem(LSVOICES)) || null; } catch (e) { return null; } })();

function parseText(t) {
  return t.split('\n').map(l => l.split('=')).filter(p => p.length > 1 && p[0].trim())
    .map(p => ({ en: p[0].trim(), de: p.slice(1).join('=').trim() }));
}
function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { toast('Speichern fehlgeschlagen'); } }
async function load() {
  try {
    const d = JSON.parse(localStorage.getItem(LS));
    if (d && Array.isArray(d.words)) {
      S.words = d.words;
      S.set = { ...structuredClone(DEF), ...d.set, en: { ...DEF.en, ...(d.set?.en) }, de: { ...DEF.de, ...(d.set?.de) } };
      S.stats = { ...DEFSTATS, ...d.stats };
      return;
    }
  } catch (e) {}
  try {
    const t = await (await fetch('vokabeln.txt')).text();
    S.words = parseText(t).map(w => ({ id: newId(), ...w, arch: false }));
  } catch (e) { S.words = []; }
  save();
}
const cfg = () => ({ key: apiKey, en: S.set.en, de: S.set.de });
const langs = () => S.set.dir === 'de-en' ? ['de', 'en'] : ['en', 'de'];

// ================= Auswahl =================
function range() {
  const n = S.words.length;
  let a = clamp(+S.set.from || 1, 1, Math.max(n, 1)), b = S.set.to ? clamp(+S.set.to, 1, n) : n;
  if (a > b) [a, b] = [b, a];
  return [a, b];
}
function selection({ shuffled = false } = {}) {
  const [a, b] = range();
  let list = S.words.slice(a - 1, b).map((w, k) => ({ w, nr: a + k }));
  if (S.set.skipArch) list = list.filter(x => !x.w.arch);
  if (shuffled && S.set.shuffle) {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  }
  return list;
}
function renderSelInfo() {
  const n = selection().length;
  const per = 1.3 + S.set.think + 1.2 * (S.set.twice ? 2 : 1) + (S.set.twice ? 0.8 : 0) + S.set.gap;
  const min = Math.max(1, Math.round(n * per / 60));
  const [a, b] = range();
  $('selinfo').textContent = `${S.set.dir === 'de-en' ? 'DE → EN' : 'EN → DE'} · Nr. ${a}–${b} · ${n} Wörter · ${min} min`;
}

// ================= Oberfläche: Tabs =================
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('.tab').forEach(s => s.hidden = s.id !== 'tab-' + b.dataset.tab);
  if (b.dataset.tab === 'settings') refreshKeyInfo();
});

let toastT;
function toast(msg) { $('toast').textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => $('toast').textContent = '', 3500); }
const ico = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
function replay(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

// ================= Sterne und Tage-Serie =================
const day = (off = 0) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function renderStats(bumpStar) {
  const st = S.stats, alive = st.last === day() || st.last === day(-1);
  $('streak').querySelector('b').textContent = alive ? st.streak : 0;
  $('streak').classList.toggle('dim', st.last !== day());
  $('stars').querySelector('b').textContent = st.stars;
  if (bumpStar) replay($('stars'), 'bump');
}
function award(n) {
  const st = S.stats;
  if (st.last !== day()) {
    st.streak = st.last === day(-1) ? st.streak + 1 : 1;
    st.last = day();
    replay($('streak'), 'bump');
    if (st.streak > 1) toast(`${st.streak} Tage in Folge – stark!`);
  }
  st.stars += n; save(); renderStats(true);
}
function greet() {
  const h = new Date().getHours();
  $('hello').textContent = h < 11 ? 'Morning, Leni!' : h < 18 ? 'Hi Leni!' : 'Evening, Leni!';
}
function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti';
  const col = ['#ffd84d', '#3ec98a', '#ff7a3d', '#fff', '#b6acff', '#ff6fae'];
  for (let k = 0; k < 46; k++) {
    const i = document.createElement('i');
    i.style.cssText = `left:${Math.random() * 100}%;background:${col[k % col.length]};animation-delay:${Math.random() * .7}s;transform:rotate(${Math.random() * 180}deg)`;
    box.appendChild(i);
  }
  document.querySelector('.hero').appendChild(box);
  setTimeout(() => box.remove(), 3600);
}
function finished() {
  stopAll(false); stage('Geschafft!', '', 'Alle Wörter durch – super gemacht! +5 Sterne');
  replay($('q'), 'pop'); award(5); celebrate();
}

// ================= Wortliste =================
function renderLists() {
  const q = $('search').value.trim().toLowerCase();
  const match = w => !q || w.en.toLowerCase().includes(q) || w.de.toLowerCase().includes(q);
  const row = (w, nr, btn, label) => `<tr data-id="${w.id}"><td class="n">${nr}</td><td class="w"><span class="en">${esc(w.en)}</span>${esc(w.de)}</td><td class="b"><button class="tb" aria-label="${label}">${btn}</button></td></tr>`;
  const act = [], ar = [];
  S.words.forEach((w, i) => { if (match(w)) (w.arch ? ar : act).push(row(w, i + 1, ico(w.arch ? 'undo' : 'check'), w.arch ? 'Zurückholen' : 'Ins Archiv')); });
  $('list').innerHTML = act.join('') || '<tr><td class="hint">Keine Wörter</td></tr>';
  $('alist').innerHTML = ar.join('');
  const na = S.words.filter(w => w.arch).length;
  $('cnt').textContent = `${S.words.length - na} aktiv`;
  $('acnt').textContent = `${na}`;
  $('to').placeholder = S.words.length;
  renderSelInfo();
}
const byId = id => S.words.find(w => w.id === id);
function setArch(w, v) { w.arch = v; save(); renderLists(); }
document.addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  const w = byId(tr.dataset.id);
  if (e.target.closest('.tb')) setArch(w, !w.arch);
  else if (e.target.closest('td.w')) openEdit(w);
});
$('search').oninput = renderLists;
$('aclear').onclick = () => { if (confirm('Alle Wörter aus dem Archiv zurückholen?')) { S.words.forEach(w => w.arch = false); save(); renderLists(); } };

// Bearbeiten-Dialog
let editing = null;
function openEdit(w) {
  editing = w;
  $('dtitle').textContent = w ? 'Wort bearbeiten' : 'Neues Wort';
  $('den').value = w ? w.en : '';
  $('dde').value = w ? w.de : '';
  $('dposw').hidden = !!w;
  $('dpos').value = S.words.length;
  $('ddel').hidden = $('dregen').hidden = !w;
  $('dlg').showModal();
}
$('add').onclick = () => openEdit(null);
$('dlg').addEventListener('close', () => {
  if ($('dlg').returnValue !== 'ok') return;
  const en = $('den').value.trim(), de = $('dde').value.trim();
  if (!en || !de) return;
  if (editing) { editing.en = en; editing.de = de; }
  else {
    const pos = clamp(parseInt($('dpos').value, 10) || S.words.length, 0, S.words.length);
    S.words.splice(pos, 0, { id: newId(), en, de, arch: false });
  }
  save(); renderLists(); stopAll();
});
$('ddel').onclick = () => {
  if (!editing || !confirm(`„${editing.en}“ löschen?`)) return;
  S.words = S.words.filter(w => w !== editing);
  save(); renderLists(); $('dlg').close('deleted'); stopAll();
};
$('dplay').onclick = () => previewPair($('den').value.trim(), $('dde').value.trim());
$('dregen').onclick = async () => {
  if (!editing) return;
  if (!apiKey) return alert('Dafür wird der ElevenLabs-Schlüssel gebraucht (Einstellungen).');
  await TTS.forget(editing.en, 'en', cfg()); await TTS.forget(editing.de, 'de', cfg());
  previewPair(editing.en, editing.de);
};

// Ganze Liste als Text
document.querySelector('#tab-words details:last-of-type').addEventListener('toggle', e => {
  if (e.target.open) $('ta').value = S.words.map(w => `${w.en} = ${w.de}`).join('\n');
});
$('tasave').onclick = () => {
  const lines = parseText($('ta').value);
  if (!lines.length && !confirm('Die Liste ist leer. Wirklich alle Wörter löschen?')) return;
  const pool = new Map();
  S.words.forEach(w => { const k = w.en + '=' + w.de; if (!pool.has(k)) pool.set(k, []); pool.get(k).push(w); });
  S.words = lines.map(l => { const old = pool.get(l.en + '=' + l.de)?.shift(); return old || { id: newId(), ...l, arch: false }; });
  save(); renderLists(); stopAll(); toast('Liste übernommen');
};

// ================= Abspielen =================
const player = $('player');
let sess = null;        // {items, url, duration, idx}
let live = null;        // Gerätestimmen-Modus
let building = null;    // AbortController während der Vorbereitung
let unlockUrl = URL.createObjectURL(MP3.unlockBlob());

const GO = { start: ['play', 'Start'], pause: ['pause', 'Pause'], resume: ['play', 'Weiter'], cancel: ['x', 'Abbrechen'], stop: ['stop', 'Stopp'] };
function setGo(k) { const [i, t] = GO[k]; $('go').innerHTML = ico(i) + `<span>${t}</span>`; }
function stage(q, a, st) { $('q').textContent = q; $('a').textContent = a; if (st != null) $('st').textContent = st; }
function showAnswer(t) { $('a').textContent = t; replay($('a'), 'pop'); }
function bar(p) { $('bar').firstChild.style.width = clamp(p, 0, 1) * 100 + '%'; }

function stopAll(msg) {
  building?.abort(); building = null;
  if (live) { live.id = -1; live = null; TTS.stopDevice(); }
  player.pause();
  if (sess) { URL.revokeObjectURL(sess.url); sess = null; }
  cur = null; $('know').disabled = true; bar(0); setGo('start');
  if (msg !== false) stage(msg || 'Bereit?', '', 'Auf „Start“ tippen');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
}

let cur = null; // aktuelles {w, nr}
function showItem(i, n, x, qText) {
  cur = x; $('know').disabled = !!x.w.arch;
  stage(qText, '', `Wort ${i + 1} von ${n}`); replay($('q'), 'pop');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: qText, artist: `Vokabeln · ${i + 1}/${n}` });
}

async function buildSession(list, label, onProg) {
  const [pl, al] = langs(), c = cfg();
  const jobs = [];
  for (const x of list) { jobs.push({ text: x.w[pl], lang: pl }, { text: x.w[al], lang: al }); }
  building = new AbortController();
  const sig = building.signal;
  let missing = 0;
  for (const j of jobs) if (!(await TTS.has(j.text, j.lang, c))) missing++;
  if (missing) stage(label, '', `${missing} Audios werden erzeugt …`);
  await TTS.ensureAll(jobs, c, (d, t) => { if (missing) $('st').textContent = `Stimmen werden vorbereitet: ${d} von ${t}`; bar(d / t); onProg?.(d, t); }, sig);
  if (sig.aborted) throw new DOMException('abgebrochen', 'AbortError');
  const parts = [{ silence: 0.4 }], marks = [];
  for (const x of list) {
    const q = await TTS.clip(x.w[pl], pl, c), a = await TTS.clip(x.w[al], al, c);
    marks.push({ x, p: parts.length });
    parts.push({ clip: q }, { silence: S.set.think }, { clip: a });
    if (S.set.twice) parts.push({ silence: 0.8 }, { clip: a });
    parts.push({ silence: S.set.gap });
  }
  const r = MP3.build(parts);
  const items = marks.map((m, i) => ({ x: m.x, t0: r.times[m.p], tq: r.times[m.p + 1], ta: r.times[m.p + 2],
    t1: i + 1 < marks.length ? r.times[marks[i + 1].p] : r.duration }));
  building = null;
  return { blob: r.blob, items, duration: r.duration };
}

async function start() {
  const list = selection({ shuffled: true });
  if (!list.length) { stage('Keine Wörter', '', S.set.skipArch ? 'Alle ausgewählten Wörter sind im Archiv.' : 'Bitte Bereich prüfen.'); return; }
  if (!apiKey) return startLive(list);
  // iPhone: Wiedergabe noch im Tipp-Moment freischalten
  player.src = unlockUrl; player.play().catch(() => {});
  setGo('cancel');
  try {
    const s = await buildSession(list, 'Einen Moment …');
    sess = { ...s, url: URL.createObjectURL(s.blob), idx: -1, heard: new Set() };
    player.src = sess.url;
    await player.play();
  } catch (e) {
    const aborted = e.name === 'AbortError';
    stopAll(false);
    stage(aborted ? 'Abgebrochen' : 'Hoppla', '', aborted ? 'Auf „Start“ tippen' : 'Fehler: ' + e.message);
    if (!aborted && /NotAllowed/.test(e.name)) $('st').textContent = 'Zum Abspielen bitte noch einmal auf „Start“ tippen.';
  }
}

function itemAt(t) {
  const it = sess.items;
  let i = sess.idx >= 0 && sess.idx < it.length && t >= it[sess.idx].t0 && t < it[sess.idx].t1 ? sess.idx : it.findIndex(x => t >= x.t0 && t < x.t1);
  return i >= 0 ? i : (t < it[0].t0 ? 0 : it.length - 1);
}
let raf = 0;
function loop() {
  cancelAnimationFrame(raf);
  update();
  if (sess && !player.paused) raf = requestAnimationFrame(loop);
}
function update() {
  if (!sess) return;
  const t = player.currentTime, [pl, al] = langs();
  const i = itemAt(t), it = sess.items[i];
  if (i !== sess.idx) { sess.idx = i; showItem(i, sess.items.length, it.x, it.x.w[pl]); }
  if (t >= it.ta - 0.05) { if (!$('a').textContent) { showAnswer(it.x.w[al]); if (!sess.heard.has(i)) { sess.heard.add(i); award(1); } } bar(1); }
  else { if ($('a').textContent) $('a').textContent = ''; bar((t - it.tq) / (it.ta - it.tq)); }
}
player.addEventListener('timeupdate', update);
player.addEventListener('seeked', update);
player.addEventListener('play', () => { if (sess) { setGo('pause'); loop(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'; } });
player.addEventListener('pause', () => { if (sess) { setGo('resume'); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; } });
player.addEventListener('error', () => { if (sess) { stopAll(false); stage('Hoppla', '', 'Das Audio ließ sich nicht abspielen. Bitte „Gespeicherte Audios löschen“ und neu versuchen.'); } });
player.addEventListener('ended', () => { if (sess) finished(); });

function jump(d) {
  if (live) { live.jump = (live.jump || 0) + 1; live.i = clamp(live.i + d, 0, live.list.length - 1); TTS.stopDevice(); return; }
  if (!sess) return;
  let i = itemAt(player.currentTime);
  if (d < 0 && player.currentTime - sess.items[i].t0 > 1.5) d = 0;
  i = clamp(i + d, 0, sess.items.length - 1);
  player.currentTime = sess.items[i].t0 + 0.01;
  sess.idx = -1;
  update();
}

$('go').onclick = () => {
  if (building) { stopAll('Abgebrochen'); return; }
  if (live) { stopAll('Gestoppt'); return; }
  if (sess) { player.paused ? player.play() : player.pause(); return; }
  start();
};
$('stop').onclick = () => stopAll('Gestoppt');
$('next').onclick = () => jump(1);
$('prev').onclick = () => jump(-1);
$('know').onclick = () => {
  if (!cur) return;
  setArch(cur.w, true); $('know').disabled = true; award(3);
  toast(`„${cur.w.en}“ kannst du – +3 Sterne`);
};
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('nexttrack', () => jump(1));
  ms.setActionHandler('previoustrack', () => jump(-1));
}

// ----- Gerätestimmen (Notlösung ohne Schlüssel) -----
async function startLive(list) {
  if (!TTS.hasDevice) { stage('Kein Ton', '', 'Bitte in den Einstellungen den ElevenLabs-Schlüssel eintragen.'); return; }
  toast('Ohne ElevenLabs-Schlüssel: Gerätestimme');
  const [pl, al] = langs();
  const me = live = { id: Math.random(), list, i: 0, jump: 0, heard: new Set() };
  setGo('stop');
  await TTS.sayDevice(' ', pl);
  const wait = (s, tok, showBar) => new Promise(res => {
    const t0 = performance.now();
    const tick = () => { if (live !== me || me.jump !== tok) return res(); const p = (performance.now() - t0) / (s * 1000); if (showBar) bar(p); p >= 1 ? res() : requestAnimationFrame(tick); };
    tick();
  });
  while (live === me && me.i < list.length) {
    const tok = me.jump, x = list[me.i];
    const ok = () => live === me && me.jump === tok;
    showItem(me.i, list.length, x, x.w[pl]); bar(0);
    await TTS.sayDevice(x.w[pl], pl); if (!ok()) continue;
    await wait(S.set.think, tok, true); if (!ok()) continue;
    showAnswer(x.w[al]); if (!me.heard.has(me.i)) { me.heard.add(me.i); award(1); }
    await TTS.sayDevice(x.w[al], al); if (!ok()) continue;
    if (S.set.twice) { await wait(0.8, tok); if (!ok()) continue; await TTS.sayDevice(x.w[al], al); if (!ok()) continue; }
    await wait(S.set.gap, tok); if (!ok()) continue;
    me.i++;
  }
  if (live === me) finished();
}

// ----- Einzelne Clips anhören (Dialog, Probe) -----
async function playParts(parts) {
  stopAll(false);
  player.src = unlockUrl; player.play().catch(() => {});
  const r = MP3.build(parts);
  const url = URL.createObjectURL(r.blob);
  player.src = url;
  player.onended = () => { URL.revokeObjectURL(url); player.onended = null; };
  await player.play();
}
async function previewPair(en, de) {
  if (!en || !de) return;
  const [pl, al] = langs(), w = { en, de };
  if (!apiKey) { await TTS.sayDevice(w[pl], pl); await TTS.sayDevice(w[al], al); return; }
  try {
    player.src = unlockUrl; player.play().catch(() => {});
    const c = cfg();
    const q = await TTS.clip(w[pl], pl, c), a = await TTS.clip(w[al], al, c);
    await playParts([{ clip: q }, { silence: 0.7 }, { clip: a }]);
  } catch (e) { alert('Fehler: ' + e.message); }
}
document.querySelectorAll('.probe').forEach(b => b.onclick = async () => {
  const lang = b.dataset.lang, text = lang === 'en' ? 'colour / Maths / rubber' : 'Radiergummi / Eichhörnchen';
  if (!apiKey) return alert('Bitte zuerst den API-Schlüssel eintragen.');
  try {
    player.src = unlockUrl; player.play().catch(() => {});
    await playParts([{ clip: await TTS.clip(text, lang, cfg()) }]);
  } catch (e) { alert('Fehler: ' + e.message); }
});

// ----- MP3 speichern -----
$('mp3').onclick = async () => {
  if (!apiKey) return alert('Für die MP3 wird der ElevenLabs-Schlüssel gebraucht (Einstellungen).');
  const list = selection({ shuffled: true });
  if (!list.length) return alert('Keine Wörter ausgewählt.');
  stopAll(false);
  $('mp3').disabled = true;
  const info = $('mp3info');
  info.textContent = `MP3 mit ${list.length} Wörtern wird erstellt …`;
  try {
    const s = await buildSession(list, 'MP3 wird erstellt …', (d, t) => info.textContent = `Stimmen werden vorbereitet: ${d} von ${t} …`);
    const d = new Date(), name = `Vokabeln ${list[0].nr}-${list[list.length - 1].nr} ${d.toISOString().slice(0, 10)}.mp3`.replace(/ /g, '_');
    const file = new File([s.blob], name, { type: 'audio/mpeg' });
    stage('Bereit?', '', 'Auf „Start“ tippen'); bar(0);
    info.textContent = `MP3 fertig ✓ ${list.length} Wörter, ${Math.max(1, Math.round(s.duration / 60))} min`;
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Vokabeln' }); } catch (e) { if (e.name !== 'AbortError') download(file); }
    } else download(file);
  } catch (e) {
    info.textContent = 'Fehler: ' + e.message; building = null;
  } finally { $('mp3').disabled = false; }
};
function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ================= Auswahl-Steuerung =================
function bindSelection() {
  document.querySelectorAll('#dir button').forEach(b => {
    b.classList.toggle('on', b.dataset.v === S.set.dir);
    b.onclick = () => { S.set.dir = b.dataset.v; save(); bindSelection(); stopAll(); };
  });
  $('from').value = S.set.from || 1;
  $('to').value = S.set.to || '';
  $('skipArch').checked = S.set.skipArch;
  $('shuffle').checked = S.set.shuffle;
  renderSelInfo();
}
$('from').onchange = () => { S.set.from = Math.max(1, parseInt($('from').value, 10) || 1); save(); bindSelection(); stopAll(); };
$('to').onchange = () => { S.set.to = parseInt($('to').value, 10) || 0; save(); bindSelection(); stopAll(); };
$('skipArch').onchange = () => { S.set.skipArch = $('skipArch').checked; save(); renderSelInfo(); stopAll(); };
$('shuffle').onchange = () => { S.set.shuffle = $('shuffle').checked; save(); stopAll(); };
document.querySelectorAll('.quick button').forEach(b => b.onclick = () => {
  const n = S.words.length;
  if (b.dataset.q === 'all') { S.set.from = 1; S.set.to = 0; }
  else { S.set.from = Math.max(1, n - +b.dataset.q + 1); S.set.to = 0; }
  save(); bindSelection(); stopAll();
});

// ================= Einstellungen =================
function bindRange(id, get, put, fmt) {
  const el = $(id), out = $(id + 'v');
  el.value = get();
  const show = () => out.textContent = fmt(+el.value);
  show();
  el.oninput = show;
  el.onchange = () => { put(+el.value); save(); renderSelInfo(); stopAll(); };
}
const sec = v => String(v).replace('.', ',') + ' s';
function initSettings() {
bindRange('think', () => S.set.think, v => S.set.think = v, sec);
bindRange('gap', () => S.set.gap, v => S.set.gap = v, sec);
bindRange('speedEn', () => S.set.en.speed, v => S.set.en.speed = v, v => v.toFixed(2).replace('.', ','));
bindRange('speedDe', () => S.set.de.speed, v => S.set.de.speed = v, v => v.toFixed(2).replace('.', ','));
$('twice').checked = S.set.twice;
$('twice').onchange = () => { S.set.twice = $('twice').checked; save(); renderSelInfo(); stopAll(); };

document.querySelectorAll('select.model').forEach(sel => {
  const lang = sel.id === 'modelEn' ? 'en' : 'de';
  sel.innerHTML = TTS.MODELS.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  sel.value = S.set[lang].model;
  sel.onchange = () => { S.set[lang].model = sel.value; save(); stopAll(); };
});
}

function voiceLabel(v) {
  const l = v.labels || {};
  return [v.name, [l.accent, l.language, l.gender].filter(Boolean).join(', ')].filter(Boolean).join(' – ');
}
function fillVoices() {
  const list = voiceList && voiceList.length ? voiceList : BRITISH;
  for (const lang of ['en', 'de']) {
    const sel = $(lang === 'en' ? 'voiceEn' : 'voiceDe');
    const score = v => {
      const l = v.labels || {}, s = JSON.stringify(l).toLowerCase();
      return lang === 'en' ? (/british|english.*uk|\buk\b/.test(s) ? 2 : 0) : (/german|deutsch|\bde\b/.test(s) ? 2 : 0);
    };
    const sorted = [...list].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
    const curId = S.set[lang].voice;
    if (!sorted.some(v => v.id === curId)) sorted.unshift({ id: curId, name: 'Gespeicherte Stimme', labels: {} });
    sel.innerHTML = sorted.map(v => `<option value="${esc(v.id)}">${esc(voiceLabel(v))}</option>`).join('');
    sel.value = curId;
    sel.onchange = () => { S.set[lang].voice = sel.value; save(); stopAll(); };
  }
}
async function refreshKeyInfo() {
  $('keyinfo').textContent = apiKey ? 'Schlüssel ist eingetragen.' : 'Noch kein Schlüssel eingetragen. Bis dahin liest die App mit der Gerätestimme vor.';
  try { $('prepinfo').dataset.n = await TTS.cacheCount(); $('prepinfo').textContent = `${$('prepinfo').dataset.n} Audios sind auf diesem Gerät gespeichert.`; } catch (e) {}
  if (!apiKey) { $('quota').textContent = ''; return; }
  try {
    const q = await TTS.quota(apiKey);
    const f = n => Number(n).toLocaleString('de-DE');
    const reset = q.reset ? ` Neue Zeichen ab ${new Date(q.reset * 1000).toLocaleDateString('de-DE')}.` : '';
    $('quota').textContent = `Verbraucht: ${f(q.used)} von ${f(q.limit)} Zeichen (Tarif „${q.tier}“).${reset}`;
  } catch (e) { $('quota').textContent = e.status === 401 ? 'Der Schlüssel wurde abgelehnt. Bitte prüfen.' : ''; }
}
$('key').value = apiKey;
function pickKey(raw, re, label) {
  const k = extractKey(raw, re);
  if (k === null) alert(`Das sieht nicht wie ein ${label} aus. Bitte nur den Schlüssel selbst kopieren und einfügen.`);
  return k;
}
$('key').onchange = async () => {
  const k = pickKey($('key').value, /sk_[A-Za-z0-9]{20,}/, 'ElevenLabs-Schlüssel');
  if (k === null) { $('key').value = apiKey; return; }
  $('key').value = apiKey = k;
  apiKey ? localStorage.setItem(LSKEY, apiKey) : localStorage.removeItem(LSKEY);
  stopAll();
  await refreshKeyInfo();
  if (apiKey) $('loadVoices').click();
};
$('loadVoices').onclick = async () => {
  if (!apiKey) return alert('Bitte zuerst den API-Schlüssel eintragen.');
  try {
    voiceList = await TTS.voices(apiKey);
    localStorage.setItem(LSVOICES, JSON.stringify(voiceList));
    fillVoices(); toast(`${voiceList.length} Stimmen geladen`);
  } catch (e) { alert('Stimmen konnten nicht geladen werden: ' + e.message); }
};
let prepCtl = null;
$('prepare').onclick = async () => {
  if (prepCtl) { prepCtl.abort(); return; }
  if (!apiKey) return alert('Bitte zuerst den API-Schlüssel eintragen.');
  const c = cfg(), jobs = [];
  const seen = new Set();
  for (const w of S.words) for (const lang of ['de', 'en']) {
    const k = lang + '|' + w[lang]; if (seen.has(k)) continue; seen.add(k);
    if (!(await TTS.has(w[lang], lang, c))) jobs.push({ text: w[lang], lang });
  }
  if (!jobs.length) { $('prepinfo').textContent = 'Alles schon vorbereitet ✓'; return; }
  const chars = jobs.reduce((n, j) => n + TTS.speakText(j.text, j.lang).length, 0);
  if (!confirm(`${jobs.length} Audios fehlen noch (ca. ${chars.toLocaleString('de-DE')} Zeichen bei ElevenLabs). Jetzt erzeugen?`)) return;
  prepCtl = new AbortController();
  $('prepare').textContent = 'Abbrechen';
  try {
    await TTS.ensureAll(jobs, c, (d, t) => $('prepinfo').textContent = `Erzeuge Audios: ${d} von ${t} …`, prepCtl.signal);
    $('prepinfo').textContent = 'Fertig ✓ Alle Wörter sind vorbereitet.';
  } catch (e) {
    $('prepinfo').textContent = e.name === 'AbortError' ? 'Abgebrochen. Schon erzeugte Audios bleiben gespeichert.' : 'Fehler: ' + e.message;
  } finally { prepCtl = null; $('prepare').textContent = 'Alle Wörter vorbereiten'; refreshKeyInfo(); }
};
$('clearCache').onclick = async () => {
  if (!confirm('Alle gespeicherten Audios auf diesem Gerät löschen? Sie werden beim nächsten Abspielen neu erzeugt (kostet wieder Zeichen).')) return;
  await TTS.cacheClear(); location.reload();
};

// Sicherung
$('backup').onclick = async () => {
  const data = { app: 'vokabeln', version: 1, saved: new Date().toISOString(), words: S.words, set: S.set, stats: S.stats };
  const file = new File([JSON.stringify(data, null, 1)], `Vokabeln-Sicherung-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  download(file);
};
$('restore').onchange = async () => {
  const f = $('restore').files[0]; $('restore').value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'vokabeln' || !Array.isArray(d.words)) throw new Error('Das ist keine Vokabel-Sicherung.');
    if (!confirm(`Sicherung vom ${new Date(d.saved).toLocaleString('de-DE')} mit ${d.words.length} Wörtern laden? Die aktuelle Liste wird ersetzt.`)) return;
    localStorage.setItem(LS, JSON.stringify({ words: d.words, set: d.set, stats: d.stats }));
    location.reload();
  } catch (e) { alert('Laden fehlgeschlagen: ' + e.message); }
};

// ================= Foto-Import =================
const LSCKEY = 'vokapp-claude-key';
let claudeKey = localStorage.getItem(LSCKEY) || '';
function refreshCKey() { $('ckeyinfo').textContent = claudeKey ? 'Schlüssel ist eingetragen.' : 'Noch kein Schlüssel eingetragen.'; }
$('ckey').value = claudeKey; refreshCKey();
$('ckey').onchange = () => {
  const k = pickKey($('ckey').value, /sk-ant-[A-Za-z0-9_\-]{20,}/, 'Claude-Schlüssel');
  if (k === null) { $('ckey').value = claudeKey; return; }
  $('ckey').value = claudeKey = k;
  claudeKey ? localStorage.setItem(LSCKEY, claudeKey) : localStorage.removeItem(LSCKEY);
  refreshCKey();
};
let impFiles = [], impWords = [];
function impShow(part) { ['impStart', 'impBusy', 'impReview'].forEach(id => $(id).hidden = id !== part); }
$('photo').onclick = () => {
  if (!claudeKey) {
    alert('Für den Foto-Import wird ein Claude-API-Schlüssel gebraucht. Bitte unter Einstellungen → „Foto-Import (Claude)“ eintragen.');
    document.querySelector('.tabs button[data-tab=settings]').click();
    return;
  }
  impFiles = []; $('impFiles').value = ''; $('impPicked').textContent = ''; $('impGo').disabled = true;
  impShow('impStart'); $('imp').showModal();
};
$('impFiles').onchange = () => {
  impFiles = [...$('impFiles').files];
  $('impPicked').textContent = impFiles.length ? `${impFiles.length} Foto${impFiles.length > 1 ? 's' : ''} ausgewählt` : '';
  $('impGo').disabled = !impFiles.length;
};
$('impCancel').onclick = $('impBack').onclick = () => $('imp').close();
const normKey = (en, de) => (en + '=' + de).toLowerCase().replace(/\s+/g, ' ').trim();
$('impGo').onclick = async () => {
  impShow('impBusy');
  try {
    const words = await PhotoImport.recognize(impFiles, claudeKey, t => $('impStatus').textContent = t);
    if (!words.length) { impShow('impStart'); $('impPicked').textContent = 'Auf den Fotos wurden keine Vokabeln gefunden.'; return; }
    const have = new Set(S.words.map(w => normKey(w.en, w.de)));
    impWords = words.map(w => ({ ...w, dup: have.has(normKey(w.en, w.de)) }));
    renderImport();
    impShow('impReview');
  } catch (e) {
    impShow('impStart'); $('impPicked').textContent = 'Fehler: ' + e.message;
  }
};
function renderImport() {
  const dups = impWords.filter(w => w.dup).length, notes = impWords.filter(w => w.hinweis).length;
  $('impSummary').textContent = `${impWords.length} Wörter erkannt. Bitte mit dem Heft vergleichen und bei Bedarf korrigieren.` +
    (notes ? ` ${notes} Mal hat Claude etwas geändert (gelb markiert).` : '') +
    (dups ? ` ${dups} stehen schon in der Liste und sind abgewählt.` : '');
  $('impList').innerHTML = impWords.map((w, i) => `<div class="irow${w.dup ? ' off' : ''}" data-i="${i}">
    <input type="checkbox" ${w.dup ? '' : 'checked'} aria-label="Übernehmen">
    <div class="f"><input class="ien" value="${esc(w.en)}" aria-label="Englisch" autocapitalize="off" spellcheck="false"><input class="ide" value="${esc(w.de)}" aria-label="Deutsch"></div>
    ${w.hinweis || w.dup ? `<div class="note">${esc([w.hinweis, w.dup ? 'steht schon in der Liste' : ''].filter(Boolean).join(' · '))}</div>` : ''}
  </div>`).join('');
  $('impPos').value = S.words.length;
}
$('impList').addEventListener('change', e => {
  const row = e.target.closest('.irow'); if (!row) return;
  if (e.target.type === 'checkbox') row.classList.toggle('off', !e.target.checked);
});
$('impOk').onclick = () => {
  const add = [...$('impList').querySelectorAll('.irow')].filter(r => r.querySelector('input[type=checkbox]').checked)
    .map(r => ({ id: newId(), en: r.querySelector('.ien').value.trim(), de: r.querySelector('.ide').value.trim(), arch: false }))
    .filter(w => w.en && w.de);
  if (!add.length) { $('imp').close(); return; }
  const pos = clamp(parseInt($('impPos').value, 10), 0, S.words.length);
  S.words.splice(isNaN(pos) ? S.words.length : pos, 0, ...add);
  save(); renderLists(); stopAll(); $('imp').close();
  toast(`${add.length} neue Wörter übernommen ✓`);
  $('st').textContent = `${add.length} neue Wörter in der Liste`;
};

// ================= Start =================
load().then(() => { initSettings(); renderLists(); bindSelection(); fillVoices(); renderStats(); greet(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderStats(); greet(); } });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
