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
  name: '', dir: 'de-en', pdir: 'de-en', pcount: 10, exread: true, think: 5, gap: 2, twice: true, shuffle: false, skipArch: true, from: 1, to: 0,
  en: { voice: 'Xb7hH8MSUJpSbSDYk0k2', model: 'eleven_multilingual_v2', speed: 0.9 },
  de: { voice: 'Xb7hH8MSUJpSbSDYk0k2', model: 'eleven_turbo_v2_5', speed: 1 }
};
const DEFSTATS = { stars: 0, streak: 0, last: '' };
let S = { words: [], set: structuredClone(DEF), stats: { ...DEFSTATS }, ff: [] };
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
const LSGH = 'vokapp-gh-token', LSSHARED = 'vokapp-shared';
let ghToken = localStorage.getItem(LSGH) || '';
let shared = (() => { try { return JSON.parse(localStorage.getItem(LSSHARED)) || null; } catch (e) { return null; } })();
const publisher = () => !!ghToken;
const LSDEV = 'vokapp-dev', LSPWNEW = 'vokapp-admin-new';
// Entwickler-Bereich offen: auf dem Gerät mit GitHub-Schlüssel, nach Passwort, oder solange es keine Klassenliste gibt
const devUnlocked = () => publisher() || !shared || localStorage.getItem(LSDEV) === '1';
function applyDev() { document.body.classList.toggle('dev-on', devUnlocked()); }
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
      S.ff = Array.isArray(d.ff) ? d.ff : [];
      if (d.set && d.set.name === undefined) S.set.name = 'Leni'; // Installation von vor der Klassen-Version
      return;
    }
  } catch (e) {}
  lastFetch = Date.now();
  if (await fetchShared()) S.words = shared.words.map(w => fromShared(w, false));
  else try {
    const t = await (await fetch('vokabeln.txt')).text();
    S.words = parseText(t).map(w => ({ id: newId(), ...w, arch: false }));
  } catch (e) { S.words = []; }
  save();
}

// ================= Zusatzinhalte (Beispielsätze, Wortfamilien, False Friends) =================
// Auf dem Entwickler-Gerät liegen Entwürfe in w.x = {st: new|ok|triv, src, en, de, gap, fam}; bei den Kindern w.ex / w.fam aus der Klassenliste.
const xsrc = w => w.en + '=' + w.de;
const xstate = w => !w.x || w.x.src !== xsrc(w) ? 'none' : w.x.st;
const exOf = w => w.ex || (xstate(w) === 'ok' && w.x.en ? { en: w.x.en, de: w.x.de, gap: w.x.gap } : null);
const famOf = w => w.fam || (xstate(w) === 'ok' ? w.x.fam || [] : []);
const ffList = () => S.ff.length ? S.ff.filter(f => f.ok) : shared?.ff || [];
const fromShared = (sw, arch) => ({ id: sw.id, en: sw.en, de: sw.de, arch, src: 's', ...(sw.ex ? { ex: sw.ex } : {}), ...(sw.fam?.length ? { fam: sw.fam } : {}) });

// ================= Klassen-Sammlung =================
let lastFetch = 0;
async function fetchShared() {
  try {
    const r = await fetch('klasse/liste.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    if (!Array.isArray(j.words) || !j.voice) return false;
    shared = j; localStorage.setItem(LSSHARED, JSON.stringify(j));
    return true;
  } catch (e) { return false; }
}
// Übernimmt die Klassenliste; Archiv-Häkchen und eigene Wörter bleiben erhalten.
function mergeShared() {
  if (publisher() || !shared?.words) return 0;
  const byId = new Map(S.words.map(w => [w.id, w]));
  const byText = new Map();
  S.words.forEach(w => { const k = w.en + '=' + w.de; if (w.src !== 's' && !byText.has(k)) byText.set(k, w); });
  const used = new Set();
  let added = 0;
  const out = shared.words.map(sw => {
    let o = byId.get(sw.id);
    if (!o || used.has(o)) { o = byText.get(sw.en + '=' + sw.de); if (o && used.has(o)) o = null; }
    if (o) used.add(o); else added++;
    return fromShared(sw, !!o?.arch);
  });
  S.words.forEach(w => { if (!used.has(w) && w.src !== 's') out.push(w); });
  const changed = JSON.stringify(out) !== JSON.stringify(S.words);
  S.words = out;
  if (changed) save();
  return changed ? Math.max(added, 0) || -1 : 0;
}
async function refreshShared(force) {
  if (!force && Date.now() - lastFetch < 5 * 60e3) return;
  lastFetch = Date.now();
  if (await fetchShared() && !publisher() && !sess && !live && !building) {
    const n = mergeShared();
    if (n) { renderLists(); if (n > 0) toast(n === 1 ? '1 neues Wort aus der Klasse' : `${n} neue Wörter aus der Klasse`); }
  }
  renderClassInfo(); renderPw(); refreshKeyInfo(); applyDev();
}
function renderClassInfo() {
  $('ghinfo').textContent = ghToken ? '✓ GitHub-Schlüssel ist eingetragen.' : '✗ Noch kein GitHub-Schlüssel auf diesem Gerät.';
  $('ghinfo').style.color = ghToken ? 'var(--pur-ink)' : 'var(--red)';
  const d = shared?.updated ? new Date(shared.updated).toLocaleDateString('de-DE') : null;
  $('classinfo').textContent = publisher()
    ? (d ? `Dieses Gerät gibt die Liste vor. Zuletzt veröffentlicht am ${d} (${shared.words.length} Wörter).` : 'Dieses Gerät gibt die Liste vor. Noch nichts veröffentlicht.')
    : d ? `Klassenliste vom ${d} mit ${shared.words.length} Wörtern. Neue Wörter kommen beim Öffnen der App von selbst dazu.`
      : 'Noch keine Klassenliste gefunden. Die App nutzt die eingebaute Liste und die Gerätestimme.';
}
// Eigener Schlüssel → eigene Stimmen; sonst die Aufnahmen der Klasse
const cfg = () => apiKey ? { key: apiKey, en: S.set.en, de: S.set.de }
  : shared?.voice ? { key: '', en: shared.voice.en, de: shared.voice.de, audio: shared.audio || {} } : { key: '', en: S.set.en, de: S.set.de };
const canPlay = () => !!apiKey || !!shared?.audio;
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
  if (b.dataset.tab === 'settings') { refreshKeyInfo(); renderX(); }
  if (b.dataset.tab === 'practice') renderPMenu();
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
  const n = S.set.name ? ', ' + S.set.name : '';
  $('hello').textContent = (h < 11 ? 'Morning' : h < 18 ? 'Hi' : 'Evening') + n + '!';
}
function celebrate(target = document.querySelector('.hero')) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti';
  const col = ['#ffd84d', '#3ec98a', '#ff7a3d', '#fff', '#b6acff', '#ff6fae'];
  for (let k = 0; k < 46; k++) {
    const i = document.createElement('i');
    i.style.cssText = `left:${Math.random() * 100}%;background:${col[k % col.length]};animation-delay:${Math.random() * .7}s;transform:rotate(${Math.random() * 180}deg)`;
    box.appendChild(i);
  }
  target.appendChild(box);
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
  else if (e.target.closest('td.w')) devUnlocked() ? openEdit(w) : previewPair(w.en, w.de);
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
$('textedit').addEventListener('toggle', e => {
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
function stage(q, a, st) { $('q').textContent = q; $('a').textContent = a; showEx(null); if (st != null) $('st').textContent = st; }
function showEx(e) { const el = $('ex'); if (!e) { el.innerHTML = ''; return; } if (el.dataset.t === e.en && el.innerHTML) return; el.dataset.t = e.en; el.innerHTML = `${esc(e.en)}<small>${esc(e.de)}</small>`; replay(el, 'pop'); }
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
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: qText, artist: `Vokabeltrainer 5b · ${i + 1}/${n}` });
}

async function buildSession(list, label, onProg) {
  const [pl, al] = langs(), c = cfg();
  const jobs = [];
  for (const x of list) { jobs.push({ text: x.w[pl], lang: pl }, { text: x.w[al], lang: al }); }
  building = new AbortController();
  const sig = building.signal;
  let missing = 0;
  for (const j of jobs) if (!(await TTS.has(j.text, j.lang, c))) missing++;
  if (missing) stage(label, '', `${missing} Aufnahmen werden vorbereitet …`);
  const lacking = await TTS.ensureAll(jobs, c, (d, t) => { if (missing) $('st').textContent = `Aufnahmen werden vorbereitet: ${d} von ${t}`; bar(d / t); onProg?.(d, t); }, sig, { skipMissing: !c.key });
  if (sig.aborted) throw new DOMException('abgebrochen', 'AbortError');
  // Beispielsätze: fehlt eine Aufnahme, entfällt nur der Satz
  const exJobs = S.set.exread ? list.map(x => exOf(x.w)).filter(Boolean).map(e => ({ text: e.en, lang: 'en' })) : [];
  const noEx = new Set((exJobs.length ? await TTS.ensureAll(exJobs, c, null, sig, { skipMissing: true }) : []).map(j => j.text));
  if (sig.aborted) throw new DOMException('abgebrochen', 'AbortError');
  if (lacking.length) { // Wörter ohne Klassen-Aufnahme überspringen
    const bad = new Set(lacking.map(j => j.lang + '|' + j.text)), before = list.length;
    list = list.filter(x => !bad.has(pl + '|' + x.w[pl]) && !bad.has(al + '|' + x.w[al]));
    if (!list.length) { building = null; const err = new Error('Noch keine Aufnahmen'); err.code = 'NOPACK'; throw err; }
    const n = before - list.length;
    toast(`${n} ${n === 1 ? 'Wort hat' : 'Wörter haben'} noch keine Aufnahme und ${n === 1 ? 'wird' : 'werden'} übersprungen`);
  }
  const parts = [{ silence: 0.4 }], marks = [];
  for (const x of list) {
    const q = await TTS.clip(x.w[pl], pl, c), a = await TTS.clip(x.w[al], al, c);
    const m = { x, p: parts.length, pe: -1 };
    marks.push(m);
    parts.push({ clip: q }, { silence: S.set.think }, { clip: a });
    if (S.set.twice) parts.push({ silence: 0.8 }, { clip: a });
    const e = S.set.exread && exOf(x.w);
    if (e && !noEx.has(e.en)) { parts.push({ silence: 0.7 }); m.pe = parts.length; m.ex = e; parts.push({ clip: await TTS.clip(e.en, 'en', c) }); }
    parts.push({ silence: S.set.gap });
  }
  const r = MP3.build(parts);
  const items = marks.map((m, i) => ({ x: m.x, t0: r.times[m.p], tq: r.times[m.p + 1], ta: r.times[m.p + 2], te: m.pe >= 0 ? r.times[m.pe] : Infinity, ex: m.ex,
    t1: i + 1 < marks.length ? r.times[marks[i + 1].p] : r.duration }));
  building = null;
  return { blob: r.blob, items, duration: r.duration };
}

async function start() {
  const list = selection({ shuffled: true });
  if (!list.length) { stage('Keine Wörter', '', S.set.skipArch ? 'Alle ausgewählten Wörter sind im Archiv.' : 'Bitte Bereich prüfen.'); return; }
  if (!canPlay()) return startLive(list);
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
    if (e.code === 'NOPACK') return startLive(list);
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
  showEx(t >= it.te - 0.05 ? it.ex : null);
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
  toast(canPlay() ? 'Noch keine Aufnahmen da – Gerätestimme' : 'Ohne ElevenLabs-Schlüssel: Gerätestimme');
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
    const e = S.set.exread && exOf(x.w);
    if (e) { await wait(0.7, tok); if (!ok()) continue; showEx(e); await TTS.sayDevice(e.en, 'en'); if (!ok()) continue; }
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
  const device = async () => { await TTS.sayDevice(w[pl], pl); await TTS.sayDevice(w[al], al); };
  if (!canPlay()) return device();
  try {
    player.src = unlockUrl; player.play().catch(() => {});
    const c = cfg();
    const q = await TTS.clip(w[pl], pl, c), a = await TTS.clip(w[al], al, c);
    await playParts([{ clip: q }, { silence: 0.7 }, { clip: a }]);
  } catch (e) { if (e.code === 'NOPACK') device(); else alert('Fehler: ' + e.message); }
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
  if (!canPlay()) return alert('Für die MP3 braucht es die Klassen-Sammlung oder einen ElevenLabs-Schlüssel.');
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
    info.textContent = e.code === 'NOPACK' ? 'Für einige Wörter gibt es noch keine Aufnahme. Bitte später noch einmal versuchen.' : 'Fehler: ' + e.message; building = null;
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
$('exread').checked = S.set.exread;
$('exread').onchange = () => { S.set.exread = $('exread').checked; save(); stopAll(); };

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
  $('keyinfo').textContent = apiKey ? 'Schlüssel ist eingetragen. Dieses Gerät erzeugt seine Stimmen selbst.'
    : shared?.voice ? 'Nicht nötig: Die Stimmen kommen aus der Klassen-Sammlung. Nur das Gerät, das die Liste pflegt, braucht hier einen Schlüssel.'
      : 'Noch kein Schlüssel eingetragen. Bis dahin liest die App mit der Gerätestimme vor.';
  if (!prepCtl) try { $('prepinfo').textContent = `${await TTS.cacheCount()} Aufnahmen sind auf diesem Gerät gespeichert. Danach geht das Abspielen sofort und ohne Internet.`; } catch (e) {}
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
  if (!canPlay()) return alert('Es gibt noch keine Klassen-Sammlung. Ohne ElevenLabs-Schlüssel liest die Gerätestimme vor.');
  const c = cfg(), jobs = [];
  const seen = new Set();
  for (const w of S.words) for (const lang of ['de', 'en']) {
    const k = lang + '|' + w[lang]; if (seen.has(k)) continue; seen.add(k);
    if (!(await TTS.has(w[lang], lang, c))) jobs.push({ text: w[lang], lang });
  }
  if (!jobs.length) { $('prepinfo').textContent = 'Alles schon vorbereitet ✓'; return; }
  const chars = jobs.reduce((n, j) => n + TTS.speakText(j.text, j.lang).length, 0);
  if (apiKey && !confirm(`${jobs.length} Audios fehlen noch (ca. ${chars.toLocaleString('de-DE')} Zeichen bei ElevenLabs). Jetzt erzeugen?`)) return;
  prepCtl = new AbortController();
  $('prepare').textContent = 'Abbrechen';
  try {
    await TTS.ensureAll(jobs, c, (d, t) => $('prepinfo').textContent = `${apiKey ? 'Erzeuge' : 'Lade'} Aufnahmen: ${d} von ${t} …`, prepCtl.signal);
    $('prepinfo').textContent = 'Fertig ✓ Alle Wörter sind auf dem Gerät.';
  } catch (e) {
    $('prepinfo').textContent = e.name === 'AbortError' ? 'Abgebrochen. Schon geladene Aufnahmen bleiben gespeichert.'
      : e.code === 'NOPACK' ? 'Für einige Wörter gibt es noch keine Aufnahme. Die anderen sind gespeichert.' : 'Fehler: ' + e.message;
  } finally { prepCtl = null; $('prepare').textContent = 'Alle Aufnahmen aufs Gerät laden'; setTimeout(refreshKeyInfo, 4000); }
};
$('clearCache').onclick = async () => {
  if (!confirm('Alle gespeicherten Aufnahmen auf diesem Gerät löschen? Sie werden beim nächsten Abspielen neu geladen.')) return;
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

// ================= Name =================
$('name').onchange = () => { S.set.name = $('name').value.trim().slice(0, 20); save(); greet(); };
$('namedlg').addEventListener('close', () => {
  const n = $('nameask').value.trim().slice(0, 20);
  if (n) { S.set.name = n; save(); $('name').value = n; greet(); }
});

// ================= Veröffentlichen (Entwickler-Gerät) =================
const REPO = location.hostname.endsWith('.github.io') ? `${location.hostname.split('.')[0]}/${location.pathname.split('/')[1]}` : 'KeppesGit/Vokabeltrainer';
$('ghtoken').value = ghToken;
$('ghtoken').onchange = () => {
  const k = pickKey($('ghtoken').value, /github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}/, 'GitHub-Schlüssel');
  if (k === null) { $('ghtoken').value = ghToken; return; }
  $('ghtoken').value = ghToken = k;
  ghToken ? localStorage.setItem(LSGH, ghToken) : localStorage.removeItem(LSGH);
  renderClassInfo(); applyDev();
};
async function gh(path, opts = {}) {
  const r = await fetch('https://api.github.com' + path, { ...opts, headers: { Authorization: 'Bearer ' + ghToken, Accept: 'application/vnd.github+json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!r.ok) {
    let m = 'GitHub-Fehler ' + r.status;
    try { m += ': ' + (await r.json()).message; } catch (e) {}
    const err = new Error(m); err.status = r.status; throw err;
  }
  return r.json();
}
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
let pubBusy = false;
$('publish').onclick = async () => {
  if (pubBusy) return;
  if (!ghToken) return alert('Bitte zuerst den GitHub-Schlüssel eintragen.');
  if (!apiKey) return alert('Zum Veröffentlichen wird der ElevenLabs-Schlüssel gebraucht (Abschnitt „Eigene Stimmen“).');
  if (!S.words.length) return alert('Die Liste ist leer.');
  const info = $('pubinfo'), c = cfg();
  pubBusy = true; $('publish').disabled = true;
  try {
    const items = new Map(); // Dateiname → {text, lang}
    for (const w of S.words) {
      for (const lang of ['de', 'en']) items.set(await TTS.packName(w[lang], lang, c), { text: w[lang], lang });
      const e = exOf(w); if (e) items.set(await TTS.packName(e.en, 'en', c), { text: e.en, lang: 'en' }); // Beispielsatz
    }
    const missing = [];
    for (const j of items.values()) if (!(await TTS.has(j.text, j.lang, c))) missing.push(j);
    if (missing.length) {
      const chars = missing.reduce((n, j) => n + TTS.speakText(j.text, j.lang).length, 0);
      if (!confirm(`${missing.length} Aufnahmen fehlen noch (ca. ${chars.toLocaleString('de-DE')} Zeichen bei ElevenLabs). Jetzt erzeugen und veröffentlichen?`)) { info.textContent = ''; return; }
      await TTS.ensureAll(missing, c, (d, t) => info.textContent = `Erzeuge Aufnahmen: ${d} von ${t} …`);
    }
    info.textContent = 'Verbinde mit GitHub …';
    const me = await gh('/user');
    const ref = await gh(`/repos/${REPO}/git/ref/heads/main`);
    const head = await gh(`/repos/${REPO}/git/commits/${ref.object.sha}`);
    const tree = await gh(`/repos/${REPO}/git/trees/${head.tree.sha}?recursive=1`);
    const byPath = new Map(tree.tree.map(t => [t.path, t]));
    // bisheriges Verzeichnis der Aufnahmen aus der veröffentlichten liste.json
    let oldIndex = {};
    const le = byPath.get('klasse/liste.json');
    if (le) try {
      const bl = await gh(`/repos/${REPO}/git/blobs/${le.sha}`);
      const raw = Uint8Array.from(atob(bl.content.replace(/\n/g, '')), ch => ch.charCodeAt(0));
      oldIndex = JSON.parse(new TextDecoder().decode(raw)).audio || {};
    } catch (e) {}
    const index = {}, fresh = [];
    for (const n of items.keys()) {
      const o = oldIndex[n];
      if (o && byPath.has('klasse/audio/' + o[0])) index[n] = o; else fresh.push(n);
    }
    const entries = [];
    if (fresh.length) { // alle neuen Aufnahmen in EINE Datei bündeln → nur ein Upload
      const file = `b${Date.now().toString(36)}.dat`, parts = [];
      let off = 0;
      for (const n of fresh) {
        const j = items.get(n), buf = await TTS.bytes(j.text, j.lang, c);
        if (!buf) throw new Error(`Aufnahme für „${j.text}“ fehlt.`);
        const u = new Uint8Array(buf);
        parts.push(u); index[n] = [file, off, u.length]; off += u.length;
      }
      const all = new Uint8Array(off);
      let pos = 0;
      for (const u of parts) { all.set(u, pos); pos += u.length; }
      info.textContent = `Lade ${fresh.length} Aufnahmen hoch (${(off / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB) …`;
      const blob = await gh(`/repos/${REPO}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: b64(all.buffer), encoding: 'base64' }) });
      entries.push({ path: 'klasse/audio/' + file, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const usedFiles = new Set(Object.values(index).map(v => v[0]));
    let removed = 0;
    for (const t of tree.tree) if (t.type === 'blob' && t.path.startsWith('klasse/audio/') && !usedFiles.has(t.path.slice('klasse/audio/'.length))) {
      entries.push({ path: t.path, mode: '100644', type: 'blob', sha: null }); removed++;
    }
    const admin = localStorage.getItem(LSPWNEW) || shared?.admin || undefined;
    const liste = { app: 'vokabeln', updated: new Date().toISOString(), admin, voice: { en: S.set.en, de: S.set.de }, audio: index,
      words: S.words.map(w => { const e = exOf(w), f = famOf(w); return { id: w.id, en: w.en, de: w.de, ...(e ? { ex: e } : {}), ...(f.length ? { fam: f } : {}) }; }) };
    const ff = ffList().map(f => ({ en: f.en, trap: f.trap, de: f.de, note: f.note }));
    if (ff.length) liste.ff = ff;
    entries.push({ path: 'klasse/liste.json', mode: '100644', type: 'blob', content: JSON.stringify(liste, null, 1) });
    info.textContent = 'Speichere auf GitHub …';
    const nt = await gh(`/repos/${REPO}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: entries }) });
    const who = { name: me.login, email: `${me.id}+${me.login}@users.noreply.github.com`, date: new Date().toISOString() };
    const cm = await gh(`/repos/${REPO}/git/commits`, { method: 'POST', body: JSON.stringify({ message: `Klassenliste: ${liste.words.length} Wörter`, tree: nt.sha, parents: [head.sha], author: who, committer: who }) });
    await gh(`/repos/${REPO}/git/refs/heads/main`, { method: 'PATCH', body: JSON.stringify({ sha: cm.sha }) });
    shared = liste; localStorage.setItem(LSSHARED, JSON.stringify(liste)); localStorage.removeItem(LSPWNEW); renderClassInfo(); renderPw();
    info.textContent = `Veröffentlicht ✓ ${liste.words.length} Wörter, ${fresh.length} neue Aufnahmen${removed ? `, ${removed} alte Datei${removed > 1 ? 'en' : ''} entfernt` : ''}. In 1–2 Minuten haben es alle.`;
  } catch (e) {
    info.textContent = 'Fehler: ' + e.message + (e.status === 401 ? ' (GitHub-Schlüssel prüfen)' : e.status === 403 || e.status === 404 ? ' (Hat der GitHub-Schlüssel Schreibrechte für „Contents“ im Repository?)' : '');
  } finally { pubBusy = false; $('publish').disabled = false; }
};

// ================= Entwickler-Passwort =================
async function pwHash(pw) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode('vokapp-eltern-v1'), iterations: 200000, hash: 'SHA-256' }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function renderPw() {
  const pending = localStorage.getItem(LSPWNEW);
  $('pwinfo').textContent = (shared?.admin ? 'Ein Passwort ist festgelegt.' : 'Noch kein Passwort festgelegt.') +
    (pending ? ' Das neue Passwort wird beim nächsten „Für alle veröffentlichen“ übernommen.' : '');
}
$('pwset').onclick = async () => {
  const pw = $('pwnew').value;
  if (pw.length < 4) return alert('Bitte mindestens 4 Zeichen.');
  localStorage.setItem(LSPWNEW, await pwHash(pw));
  $('pwnew').value = ''; renderPw();
  toast('Passwort gemerkt – jetzt „Für alle veröffentlichen“ tippen');
};
$('devopen').onclick = () => {
  if (!shared?.admin) return;
  $('pwask').value = ''; $('pwerr').textContent = ''; $('pwdlg').showModal();
};
$('pwform').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  if (await pwHash($('pwask').value) === shared?.admin) {
    localStorage.setItem(LSDEV, '1'); $('pwdlg').close(); applyDev(); refreshKeyInfo();
    toast('Entwickler-Bereich ist offen');
  } else { $('pwerr').textContent = 'Das Passwort stimmt nicht.'; $('pwask').select(); }
});
$('devlock').onclick = () => {
  if (publisher()) return alert('Auf diesem Gerät ist der GitHub-Schlüssel eingetragen, darum bleibt der Entwickler-Bereich hier immer offen. Zum Sperren den GitHub-Schlüssel löschen.');
  localStorage.removeItem(LSDEV); applyDev(); scrollTo(0, 0); toast('Entwickler-Bereich geschlossen');
};

// ================= Üben: Schreiben, 4 zur Auswahl, Vokabeltest =================
const P = { mode: null };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Vergleichsform: Satzzeichen, „to“/Artikel am Anfang und Platzhalter wie sth./etw. zählen nicht
function canon(s) {
  return String(s).replace(/[’‘`´]/g, "'").replace(/…|\.\.\./g, ' ')
    .replace(/(^|\s)(sb|sth|so\.|jdn|jdm|jds|etw)\.?(?=\s|$)/gi, ' ')
    .replace(/[.!?¿¡"„“”«»:]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(to|the|a|an|der|die|das|ein|eine) (?=\S)/i, '');
}
const key = s => canon(s).toLowerCase();
const splitAlts = t => String(t).split(/[,;\/]/).map(x => x.trim()).filter(Boolean);
function variants(t) {
  const out = new Set();
  splitAlts(t).forEach(a => { out.add(canon(a.replace(/\(([^)]*)\)/g, '$1'))); out.add(canon(a.replace(/\([^)]*\)/g, ''))); });
  out.delete(''); return [...out];
}
// Alle richtigen Antworten – auch von gleich lautenden Wörtern (z. B. „your“ = dein / euer)
function accepted(it) {
  const k = key(it.q), all = new Set();
  if (!it.own) S.words.forEach(w => { if (key(w[it.ql]) === k) variants(w[it.al]).forEach(v => all.add(v)); });
  variants(it.a).forEach(v => all.add(v));
  return [...all];
}
function lev(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= n; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[n];
}
// Ergebnis: ok · fast (Tippfehler oder Groß/klein) · wrong
function grade(answer, it) {
  const parts = splitAlts(answer).map(canon).filter(Boolean);
  if (!parts.length) return { res: 'wrong' };
  const alts = accepted(it);
  let worst = 'ok', why = '';
  for (const p of parts) {
    let r = 'wrong';
    // Groß am Anfang zählt nur bei einzelnen deutschen Wörtern (Nomen); ganz klein geschriebene Lösungen sind egal
    const same = a => a === p || (a.toLowerCase() === p.toLowerCase() && (a === a.toLowerCase() ||
      ((it.al === 'en' || /\s/.test(a)) && a.slice(1) === p.slice(1))));
    if (alts.some(same)) r = 'ok';
    else if (alts.some(a => a.toLowerCase() === p.toLowerCase())) { r = 'fast'; why = why || 'case'; }
    else if (alts.some(a => { const l = a.length, tol = l <= 4 ? 0 : l <= 8 ? 1 : 2; return tol && lev(a.toLowerCase(), p.toLowerCase()) <= tol; })) { r = 'fast'; why = 'typo'; }
    if (r === 'wrong') return { res: 'wrong' };
    if (r === 'fast') worst = 'fast';
  }
  return { res: worst, why: worst === 'fast' ? why : '' };
}
// Drei falsche Antworten, die möglichst ähnlich aussehen
function distractors(it) {
  const ok = new Set(accepted(it).map(v => v.toLowerCase())), seen = new Set([key(it.a)]), qk = key(it.q);
  // Wortart über beide Sprachen erkennen: Verb („to …“), Nomen (deutsch groß), Zahl
  const a = it.a, plural = a.includes(','), isVerb = w => /^to /i.test(w.en), isNoun = w => /^[A-ZÄÖÜ]/.test(canon(w.de));
  const isNum = w => /zehn|zig|hundert|^(eins?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|elf|zwölf)$/i.test(w.de);
  const verb = isVerb(it.w), noun = isNoun(it.w), num = isNum(it.w);
  const pool = [];
  for (const w of S.words) {
    const t = w[it.al], k = key(t);
    if (!k || seen.has(k) || key(w[it.ql]) === qk || variants(t).some(v => ok.has(v.toLowerCase()))) continue;
    seen.add(k);
    let sc = Math.random() * 2 - Math.abs(t.length - a.length) / 4;
    if (isVerb(w) === verb) sc += 2;
    if (isNoun(w) === noun) sc += 2;
    if (isNum(w) === num) sc += 2;
    if (t.includes(',') === plural) sc += 1;
    if (t[0]?.toLowerCase() === a[0]?.toLowerCase()) sc += 0.5;
    pool.push({ t, sc });
  }
  return shuffle(pool.sort((x, y) => y.sc - x.sc).slice(0, 8)).slice(0, 3).map(x => x.t);
}
const half = n => (Math.floor(n) || (n % 1 ? '' : 0)) + (n % 1 ? '½' : '');
// Übungsaufgaben aus Wörtern, Beispielsätzen, Wortfamilien und False Friends
function wordItems(list) {
  return list.map(w => {
    const dir = S.set.pdir === 'mix' ? (Math.random() < .5 ? 'de-en' : 'en-de') : S.set.pdir;
    const [ql, al] = dir === 'de-en' ? ['de', 'en'] : ['en', 'de'];
    return { w, ql, al, q: w[ql], a: w[al] };
  });
}
const gapItems = list => list.map(w => ({ w, e: exOf(w) })).filter(x => x.e?.gap && x.e.en.includes(x.e.gap))
  .map(({ w, e }) => ({ w, own: true, al: 'en', a: e.gap, q: e.en.replace(e.gap, '_____'), qde: e.de, ex: e, long: true, label: 'Welches Wort fehlt?', speak: e.en }));
const famItems = list => list.flatMap(w => famOf(w).map(f => ({ w, own: true, al: 'en', q: f.de, a: f.en, speak: f.en,
  label: `Was heißt auf Englisch … (verwandt mit „${w.en}“)` })));
const ffItems = () => ffList().map(f => ({ w: { en: f.en, de: f.de }, own: true, al: 'de', q: f.en, a: f.de, ff: f, speak: f.en,
  label: 'Was heißt das wirklich? Vorsicht, Falle!' }));
function buildItems(mode) {
  const words = selection().map(x => x.w);
  return mode === 'ff' ? ffItems() : mode === 'gap' ? gapItems(words) : mode === 'fam' ? famItems(words) : wordItems(words);
}
function ffOpts(it) {
  const out = [it.a, it.ff.trap], seen = new Set(out.map(key));
  const pool = shuffle([...ffList().map(f => f.de), ...S.words.map(w => w.de)]);
  for (const t of pool) { if (out.length >= 4) break; if (!seen.has(key(t))) { seen.add(key(t)); out.push(t); } }
  return out;
}
function renderPMenu() {
  document.querySelectorAll('#pdir button').forEach(b => b.classList.toggle('on', b.dataset.v === S.set.pdir));
  document.querySelectorAll('#pcount button').forEach(b => b.classList.toggle('on', +b.dataset.v === +S.set.pcount));
  const words = selection().map(x => x.w), n = words.length, [a, b] = range();
  $('pinfo').innerHTML = `Aus Wort Nr. ${a}–${b} (${n} Wörter${S.set.skipArch ? ', ohne Archiv' : ''}). <button class="lnk" id="pchange">Auswahl ändern</button>`;
  const show = (m, cnt, txt) => { const el = document.querySelector(`.mode[data-mode=${m}]`); el.hidden = !cnt; if (txt) el.querySelector('span').textContent = txt; };
  const g = gapItems(words).length, f = famItems(words).length, ff = ffList().length;
  show('gap', g, `${g} Beispielsätze: Welches Wort fehlt?`);
  show('fam', f, `${f} verwandte Wörter (help → helper)`);
  show('ff', ff);
}
document.querySelectorAll('#pdir button').forEach(b => b.onclick = () => { S.set.pdir = b.dataset.v; save(); renderPMenu(); });
document.querySelectorAll('#pcount button').forEach(b => b.onclick = () => { S.set.pcount = +b.dataset.v; save(); renderPMenu(); });
$('pinfo').addEventListener('click', e => { if (e.target.id === 'pchange') { document.querySelector('.tabs [data-tab=settings]').click(); $('selbox').open = true; } });
document.querySelectorAll('.mode').forEach(b => b.onclick = () => startPractice(b.dataset.mode));

function pview(v) {
  $('pmenu').hidden = v !== 'menu'; $('pgame').hidden = v !== 'game'; $('pres').hidden = v !== 'res';
  document.body.classList.toggle('ingame', v === 'game');
  scrollTo(0, 0);
}
const NAMES = { write: 'Schreiben', choice: '4 zur Auswahl', test: 'Vokabeltest', gap: 'Lückensätze', fam: 'Wortfamilien', ff: 'False Friends' };
const isChoice = m => m === 'choice' || m === 'ff';
function startPractice(mode, preset) {
  let items = preset ? preset.map(it => ({ ...it })) : shuffle(buildItems(mode));
  if (!items.length) return toast(mode === 'gap' ? 'Für diese Wörter gibt es noch keine Beispielsätze.' : mode === 'fam' ? 'Für diese Wörter gibt es noch keine Wortfamilien.'
    : S.set.skipArch ? 'Alle ausgewählten Wörter sind im Archiv.' : 'Keine Wörter ausgewählt.');
  if (mode === 'choice' && S.words.length < 4) return toast('Dafür braucht es mindestens 4 Wörter.');
  if (!preset && S.set.pcount) items = items.slice(0, S.set.pcount);
  Object.assign(P, { mode, items, queue: items.slice(), cur: null, answered: false, done: 0, n: 0, miss: new Set(), log: [], points: 0 });
  pview('game'); nextQ();
}
function progress() {
  const t = P.items.length, d = P.mode === 'test' ? P.n : P.done;
  $('pprog').firstChild.style.width = d / t * 100 + '%';
  $('pcnt').textContent = `${Math.min(P.mode === 'test' ? P.n + (P.answered ? 0 : 1) : P.done, t)}/${t}`;
}
function nextQ() {
  if (!P.queue.length) return finishPractice();
  const it = P.cur = P.queue.shift();
  P.answered = false;
  $('plabel').textContent = it.label || `Was heißt auf ${it.al === 'en' ? 'Englisch' : 'Deutsch'} …`;
  $('pq').innerHTML = esc(it.q) + (it.qde ? `<small>${esc(it.qde)}</small>` : '');
  $('pq').classList.toggle('long', !!it.long); replay($('pq'), 'pop');
  $('pfb').className = ''; $('pfb').innerHTML = '';
  $('pnext').hidden = true;
  const write = !isChoice(P.mode);
  $('pwrite').hidden = !write; $('pchoices').hidden = write;
  if (write) {
    $('pin').value = ''; $('pin').readOnly = false; $('pin').lang = it.al;
    $('pok').textContent = 'Prüfen'; $('pskip').hidden = false; $('pin').focus();
  } else {
    $('pchoices').innerHTML = shuffle(it.ff ? ffOpts(it) : [it.a, ...distractors(it)]).map(t => `<button type="button">${esc(t)}</button>`).join('');
    $('pchoices').querySelectorAll('button').forEach(b => b.onclick = () => choose(b));
  }
  progress();
}
const spk = (t, label) => `<button type="button" class="spk" data-say="${esc(t)}" aria-label="${label}">${ico('speaker')}</button>`;
function feedback(res, why, it) {
  const sol = `<b>${esc(it.a)}</b>`;
  let txt = res === 'ok' ? (splitAlts(it.a).length > 1 ? `Richtig! ${sol}` : 'Richtig!')
    : res === 'fast' ? (why === 'case' ? `Fast! Achte auf Groß- und Kleinschreibung: ${sol}` : `Fast! Richtig geschrieben: ${sol}`)
    : `Richtig ist: ${sol}`;
  if (it.ff && res !== 'ok') txt = `Vorsicht, False Friend! <b>${esc(it.ff.en)}</b> heißt ${sol}`;
  let extra = '';
  if (it.ff?.note) extra += `<div class="pnote">${esc(it.ff.note)}</div>`;
  const e = it.ex || exOf(it.w);
  if (e) extra += `<div class="pex"><span>${esc(e.en)}<small>${esc(e.de)}</small></span>${spk(e.en, 'Satz anhören')}</div>`;
  $('pfb').className = res === 'ok' ? 'ok' : res === 'fast' ? 'fast' : 'bad';
  $('pfb').innerHTML = (res === 'ok' ? ico('check') : '') + `<span>${txt}</span>` + (it.long ? '' : spk(it.speak || it.w.en, 'Englisch anhören')) + extra;
  replay($('pfb'), 'pop');
}
$('pfb').addEventListener('click', e => { const b = e.target.closest('[data-say]'); if (b) speakEn(b.dataset.say); });
function record(res, given) {
  const it = P.cur; P.answered = true; P.n++;
  if (P.mode === 'test') { P.points += res === 'ok' ? 1 : res === 'fast' ? .5 : 0; P.log.push({ it, given, res }); }
  else if (res === 'ok') { P.done++; if (!P.miss.has(it)) award(1); }
  else { P.miss.add(it); P.queue.push(it); } // kommt am Ende der Runde nochmal
  progress();
}
$('pwrite').addEventListener('submit', e => {
  e.preventDefault();
  if (P.answered) return nextQ();
  const v = $('pin').value.trim();
  if (!v) return $('pin').focus();
  const r = grade(v, P.cur);
  record(r.res, v);
  if (P.mode === 'test') return nextQ(); // im Test erst am Ende auflösen
  feedback(r.res, r.why, P.cur);
  $('pin').readOnly = true; $('pok').textContent = 'Weiter'; $('pskip').hidden = true;
  $('pin').focus();
});
$('pskip').onclick = () => {
  if (P.answered) return;
  record('wrong', '');
  if (P.mode === 'test') return nextQ();
  feedback('wrong', '', P.cur);
  $('pin').readOnly = true; $('pok').textContent = 'Weiter'; $('pskip').hidden = true; $('pin').focus();
};
function choose(b) {
  if (P.answered) return;
  const it = P.cur, good = b.textContent === it.a;
  $('pchoices').querySelectorAll('button').forEach(x => { x.disabled = true; if (x.textContent === it.a) x.classList.add('ok'); });
  if (!good) b.classList.add('bad');
  record(good ? 'ok' : 'wrong', b.textContent); feedback(good ? 'ok' : 'wrong', '', it);
  // automatisch weiter nur, wenn es nichts weiter zu lesen gibt
  if (good && !it.ff && !exOf(it.w)) setTimeout(() => { if (P.cur === it && P.answered && !$('pgame').hidden) nextQ(); }, 1100);
  else $('pnext').hidden = false;
}
$('pnext').onclick = () => nextQ();
$('pquit').onclick = () => {
  if (P.mode === 'test' && P.n && P.queue.length && !confirm('Test abbrechen?')) return;
  pview('menu'); renderPMenu();
};
async function speakEn(text) {
  try {
    if (!canPlay()) return TTS.sayDevice(text, 'en');
    player.src = unlockUrl; player.play().catch(() => {});
    await playParts([{ clip: await TTS.clip(text, 'en', cfg()) }]);
  } catch (e) { TTS.sayDevice(text, 'en'); }
}
function finishPractice() {
  pview('res');
  const rows = [], fix = [];
  const row = (it, given, note) => `<tr><td class="w"><span class="en">${esc(it.q)}</span>${given ? `<s>${esc(given)}</s>` : ''}<span class="ok">${esc(it.a)}</span>${note || ''}</td></tr>`;
  $('prtitle').textContent = NAMES[P.mode];
  if (P.mode === 'test') {
    const t = P.items.length, pct = P.points / t;
    $('prbig').textContent = `${half(P.points)} / ${t}`;
    $('prmsg').textContent = pct >= .9 ? 'Super! Das sitzt. 🌟' : pct >= .75 ? 'Gut gemacht!' : pct >= .5 ? 'Schon ordentlich – die Fehler nochmal üben.' : 'Weiter üben – das wird!';
    P.log.filter(l => l.res !== 'ok').forEach(l => { fix.push(l.it); rows.push(row(l.it, l.given, l.res === 'fast' ? ' <small>(½ Punkt)</small>' : '')); });
    award(5); if (pct >= .9) celebrate($('pres').querySelector('.pcard'));
  } else {
    const t = P.items.length, first = t - P.miss.size;
    $('prbig').textContent = 'Geschafft!';
    $('prmsg').textContent = `${first} von ${t} beim ersten Mal richtig · +3 Sterne`;
    P.items.filter(it => P.miss.has(it)).forEach(it => { fix.push(it); rows.push(row(it)); });
    award(3); if (!P.miss.size) celebrate($('pres').querySelector('.pcard'));
  }
  $('prh').hidden = $('prfix').hidden = !rows.length;
  $('prh').textContent = P.mode === 'test' ? 'Fehler' : 'Das übst du nochmal';
  $('prlist').innerHTML = rows.join('');
  P.fix = fix; P.last = P.mode;
}
$('prfix').onclick = () => startPractice(P.last === 'test' ? 'write' : P.last, P.fix);
$('pragain').onclick = () => startPractice(P.last);
$('prdone').onclick = () => { pview('menu'); renderPMenu(); };

// ================= Zusatzinhalte erstellen und prüfen (Entwickler-Bereich) =================
function renderX() {
  const c = { none: 0, new: 0, ok: 0, triv: 0 };
  S.words.forEach(w => c[xstate(w)]++);
  const chars = S.words.reduce((n, w) => n + (exOf(w)?.en.length || 0), 0);
  $('xinfo').textContent = `${S.words.length} Wörter: ${c.ok} Sätze freigegeben, ${c.new} warten auf Prüfung, ${c.triv} ohne Satz (einfach), ${c.none} noch nicht erstellt.` +
    (c.ok ? ` Die freigegebenen Sätze haben zusammen ca. ${chars.toLocaleString('de-DE')} Zeichen; vertont wird jeder nur einmal.` : '');
  if (!xBusy) { $('xgen').textContent = c.none ? `Für ${c.none} Wörter mit Claude erstellen` : 'Alle Wörter sind erstellt'; $('xgen').disabled = !c.none; }
  $('xnew').textContent = `Prüfen (${c.new})`; $('xnew').disabled = !c.new;
  $('xok').textContent = `Freigegeben (${c.ok})`; $('xok').disabled = !c.ok;
  $('xtriv').textContent = `Ohne Satz (${c.triv})`; $('xtriv').disabled = !c.triv;
  const fo = S.ff.filter(f => f.ok).length;
  $('ffinfo').textContent = S.ff.length ? `${S.ff.length} Vorschläge, davon ${fo} freigegeben.` : 'Noch keine Liste erstellt.';
  $('ffrev').disabled = !S.ff.length;
  if (!ffBusy) $('ffgen').textContent = S.ff.length ? 'Neue Liste mit Claude erstellen' : 'Liste mit Claude erstellen';
}
let xBusy = null, ffBusy = false;
const needClaude = () => { if (claudeKey) return true; alert('Dafür wird der Claude-Schlüssel gebraucht (Abschnitt „Foto-Import“).'); return false; };
$('xgen').onclick = async () => {
  if (xBusy) { xBusy.abort(); $('xgen').textContent = 'Wird beendet …'; $('xgen').disabled = true; return; }
  const todo = S.words.filter(w => xstate(w) === 'none');
  if (!todo.length || !needClaude()) return;
  xBusy = new AbortController(); $('xgen').textContent = 'Abbrechen';
  $('xstatus').textContent = `Claude arbeitet … 0 von ${todo.length} (dauert einige Minuten)`;
  try {
    const { result, error } = await Extras.sentences(todo.map(w => ({ id: w.id, en: w.en, de: w.de })), S.words, claudeKey,
      (d, t) => $('xstatus').textContent = `Claude arbeitet … ${d} von ${t}`, xBusy.signal);
    let n = 0, triv = 0;
    for (const w of todo) {
      const r = result.get(w.id);
      if (!r || xstate(w) !== 'none') continue; // inzwischen geändert → nächstes Mal
      n++; if (r.trivial) triv++;
      w.x = r.trivial ? { st: 'triv', src: xsrc(w) } : { st: 'new', src: xsrc(w), en: r.en, de: r.de, gap: r.gap, fam: r.fam };
    }
    save();
    $('xstatus').textContent = `Fertig: ${n} Wörter, davon ${triv} einfach (ohne Satz) und ${n - triv} zum Prüfen.` +
      (error ? ` Ein Teil hat nicht geklappt (${error.message}). Einfach nochmal tippen.` : n < todo.length ? ' Rest beim nächsten Mal.' : '');
  } catch (e) { $('xstatus').textContent = 'Fehler: ' + e.message; }
  finally { xBusy = null; renderX(); }
};

// Prüf-Dialog: new = Entwürfe, ok = Freigegebene, triv = ohne Satz, ff = False Friends
let xMode = null, xRows = [], xSkip = new Set();
const famText = f => (f || []).map(x => `${x.en} = ${x.de}`).join('\n');
const famParse = t => t.split('\n').map(l => l.split('=')).filter(p => p.length > 1).map(p => ({ en: p[0].trim(), de: p.slice(1).join('=').trim() })).filter(f => f.en && f.de);
function openX(mode, cont) {
  if (!cont) xSkip = new Set();
  xMode = mode;
  const all = mode === 'ff' ? S.ff : S.words.filter(w => xstate(w) === mode && !xSkip.has(w.id));
  xRows = mode === 'new' || mode === 'ok' ? all.slice(0, 20) : all;
  if (!xRows.length) { $('xdlg').close(); renderX(); return; }
  const left = S.words.filter(w => xstate(w) === 'new').length;
  $('xtitle').textContent = { new: 'Sätze prüfen', ok: 'Freigegebene Sätze', triv: 'Wörter ohne Satz', ff: 'False Friends prüfen' }[mode];
  $('xhint').textContent = {
    new: `${left} warten auf Prüfung, hier ${xRows.length}. Korrigiere, wo nötig. Mit Häkchen wird freigegeben, ohne Häkchen bleibt es in der Prüfliste. Das Lückenwort ist das Wort, das beim Üben im Satz fehlt.`,
    ok: 'Änderungen gelten ab dem nächsten „Für alle veröffentlichen“. Ohne Häkchen geht ein Satz zurück in die Prüfliste.',
    triv: 'Diese Wörter hat Claude als einfach eingestuft. „Doch Satz“ lässt Claude beim nächsten Erstellen einen Satz schreiben.',
    ff: 'Mit Häkchen bekommen die Kinder den Eintrag. „Nicht“ ist das deutsche Wort, mit dem man das englische leicht verwechselt.'
  }[mode];
  $('xsave').textContent = mode === 'new' ? 'Freigeben' : mode === 'triv' ? 'Fertig' : 'Speichern';
  const val = v => `value="${esc(v || '')}"`;
  $('xlist').innerHTML = xRows.map((r, i) => mode === 'triv'
    ? `<div class="xrow xline" data-i="${i}"><span><b>${esc(r.en)}</b> = ${esc(r.de)}</span><button type="button" class="sm xredo">Doch Satz</button></div>`
    : mode === 'ff'
    ? `<div class="xrow${r.ok === false && r.seen ? ' off' : ''}" data-i="${i}">
        <label class="xhead"><input type="checkbox" ${r.ok || !r.seen ? 'checked' : ''}> <input class="xen" ${val(r.en)} aria-label="Englisch" autocapitalize="off" spellcheck="false"></label>
        <div class="row2"><label class="xsm">heißt<input class="xde" ${val(r.de)}></label><label class="xsm">nicht<input class="xtrap" ${val(r.trap)}></label></div>
        <label class="xsm">Merksatz<input class="xnote" ${val(r.note)}></label></div>`
    : `<div class="xrow${mode === 'ok' ? '' : ''}" data-i="${i}">
        <label class="xhead"><input type="checkbox" checked> <span><b>${esc(r.en)}</b> = ${esc(r.de)}</span></label>
        <input class="xen" ${val(r.x.en)} aria-label="Satz Englisch" autocapitalize="off" spellcheck="false">
        <input class="xde" ${val(r.x.de)} aria-label="Satz Deutsch">
        <label class="xsm">Lückenwort<input class="xgap" ${val(r.x.gap)} autocapitalize="off" spellcheck="false"></label>
        <label class="xsm">Wortfamilie (eine Zeile pro Wort: Englisch = Deutsch, leer = keine)<textarea class="xfam" rows="${Math.max(1, (r.x.fam || []).length)}" spellcheck="false">${esc(famText(r.x.fam))}</textarea></label>
        <button type="button" class="sm xtriv">Einfach, kein Satz nötig</button></div>`).join('');
  $('xlist').scrollTop = 0;
  if (!$('xdlg').open) $('xdlg').showModal();
}
$('xnew').onclick = () => openX('new');
$('xok').onclick = () => openX('ok');
$('xtriv').onclick = () => openX('triv');
$('ffrev').onclick = () => openX('ff');
$('xclose').onclick = () => { $('xdlg').close(); renderX(); };
$('xlist').addEventListener('change', e => { const row = e.target.closest('.xrow'); if (row && e.target.type === 'checkbox') row.classList.toggle('off', !e.target.checked); });
$('xlist').addEventListener('click', e => {
  const row = e.target.closest('.xrow'); if (!row) return;
  const r = xRows[+row.dataset.i];
  if (e.target.closest('.xtriv')) { r.x = { st: 'triv', src: xsrc(r) }; row.remove(); save(); }
  else if (e.target.closest('.xredo')) { r.x = null; row.remove(); save(); }
});
$('xsave').onclick = () => {
  if (xMode === 'triv') { $('xdlg').close(); renderX(); return; }
  let ok = 0, noGap = 0;
  $('xlist').querySelectorAll('.xrow').forEach(row => {
    const r = xRows[+row.dataset.i], q = c => row.querySelector(c), on = q('input[type=checkbox]').checked;
    if (xMode === 'ff') {
      Object.assign(r, { en: q('.xen').value.trim(), de: q('.xde').value.trim(), trap: q('.xtrap').value.trim(), note: q('.xnote').value.trim(), ok: on, seen: true });
      if (on) ok++;
      return;
    }
    const en = q('.xen').value.trim(), de = q('.xde').value.trim();
    let gap = q('.xgap').value.trim();
    gap = Extras.wordAt(en, gap);
    if (en && !gap) noGap++;
    r.x = en ? { st: on ? 'ok' : 'new', src: xsrc(r), en, de, gap, fam: famParse(q('.xfam').value) } : { st: 'triv', src: xsrc(r) };
    if (on) ok++; else xSkip.add(r.id);
  });
  if (xMode === 'ff') S.ff = S.ff.filter(f => f.en && f.de && f.trap);
  save(); renderPMenu();
  toast(`${ok} freigegeben${noGap ? `, ${noGap} ohne Lückenwort (kein Lückensatz)` : ''}. Für die Kinder: „Für alle veröffentlichen“.`);
  if (xMode === 'new') openX('new', true); // gleich die nächsten 20
  else { $('xdlg').close(); renderX(); }
};
$('ffgen').onclick = async () => {
  if (ffBusy || !needClaude()) return;
  if (S.ff.length && !confirm('Die bisherige False-Friends-Liste wird ersetzt. Weiter?')) return;
  ffBusy = true; $('ffgen').disabled = true; $('ffgen').textContent = 'Claude arbeitet …';
  try {
    const items = await Extras.falseFriends(S.words, claudeKey);
    S.ff = items.map(f => ({ ...f, ok: false })); save();
    openX('ff');
  } catch (e) { alert('Fehler: ' + e.message); }
  finally { ffBusy = false; $('ffgen').disabled = false; renderX(); }
};

// ================= Start =================
load().then(() => {
  initSettings(); renderLists(); renderPMenu(); renderX(); bindSelection(); fillVoices(); renderStats(); greet();
  $('name').value = S.set.name; renderClassInfo(); renderPw(); applyDev();
  if (!S.set.name) $('namedlg').showModal();
  refreshShared(true);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderStats(); greet(); refreshShared(); } });
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Kommt eine neue Version an, einmal neu laden – aber nicht mitten im Abhören.
  const hadSW = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSW || reloaded) return;
    const go = () => { if (!sess && !live && !building) { reloaded = true; location.reload(); } else setTimeout(go, 5000); };
    go();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
})();
