// Sprachausgabe: ElevenLabs mit Zwischenspeicher (IndexedDB) und Gerätestimme als Notlösung.
const TTS = (() => {
  const FORMAT = 'mp3_22050_32';
  const API = 'https://api.elevenlabs.io/v1';

  // ---------- Text fürs Vorlesen aufbereiten ----------
  const EINS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf',
    'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
  const ZEHN = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
  function zahl(n) {
    if (n < 20) return EINS[n];
    if (n < 100) { const e = n % 10; return (e ? (e === 1 ? 'ein' : EINS[e]) + 'und' : '') + ZEHN[Math.floor(n / 10)]; }
    if (n < 1000) { const h = Math.floor(n / 100), r = n % 100; return (h === 1 ? 'ein' : EINS[h]) + 'hundert' + (r ? zahl(r) : ''); }
    if (n < 1e6) { const t = Math.floor(n / 1000), r = n % 1000; return (t === 1 ? 'ein' : zahl(t)) + 'tausend' + (r ? zahl(r) : ''); }
    return String(n);
  }
  function speakText(text, lang) {
    let s = text
      .replace(/[()\[\]]/g, '')          // „(to) look“ → „to look“
      .replace(/\s*\/\s*/g, ', ')         // „yes / no“ → „yes, no“
      .replace(/…|\.\.\./g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (lang === 'en') {
      s = s.replace(/\bPE\b/g, 'P. E.').replace(/\bRE\b/g, 'R. E.');
    } else {
      s = s.replace(/\d+/g, d => zahl(+d));
    }
    return s;
  }

  // ---------- Zwischenspeicher ----------
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open('vokabel-audio', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clips');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function idb(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('clips', mode), st = tx.objectStore('clips');
      const r = fn(st);
      tx.oncomplete = () => res(r && r.result);
      tx.onerror = () => rej(tx.error);
    });
  }
  const cacheGet = k => idb('readonly', s => s.get(k));
  const cachePut = (k, v) => idb('readwrite', s => s.put(v, k));
  const cacheDel = k => idb('readwrite', s => s.delete(k));
  const cacheClear = () => idb('readwrite', s => s.clear());
  const cacheCount = () => idb('readonly', s => s.count());

  // ---------- ElevenLabs ----------
  const supportsLang = m => /v2_5|flash|turbo|v3/.test(m);

  function clipKey(text, lang, cfg) {
    const v = cfg[lang];
    return [FORMAT, v.voice, v.model, v.speed, lang, speakText(text, lang)].join('|');
  }

  async function request(path, key, opts = {}) {
    const r = await fetch(API + path, { ...opts, headers: { 'xi-api-key': key, ...(opts.headers || {}) } });
    if (!r.ok) {
      let msg = 'Fehler ' + r.status;
      try { const j = await r.json(); msg = j.detail?.message || j.detail?.status || (typeof j.detail === 'string' ? j.detail : msg); } catch (e) {}
      const err = new Error(msg); err.status = r.status; throw err;
    }
    return r;
  }

  async function synth(text, lang, cfg) {
    const v = cfg[lang];
    const body = { text: speakText(text, lang), model_id: v.model,
      voice_settings: { stability: 0.6, similarity_boost: 0.8, speed: v.speed } };
    if (supportsLang(v.model)) body.language_code = lang;
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await request(`/text-to-speech/${encodeURIComponent(v.voice)}?output_format=${FORMAT}`, cfg.key, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body: JSON.stringify(body)
        });
        return new Uint8Array(await r.arrayBuffer());
      } catch (e) {
        if ((e.status === 429 || e.status >= 500) && attempt < 4) { await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); continue; }
        throw e;
      }
    }
  }

  // Gemeinsame Aufnahmen der Klasse: alle Clips liegen gebündelt in wenigen Dateien (klasse/audio/*.dat).
  // cfg.audio ist das Verzeichnis aus liste.json: Name → [Bündel, Start, Länge]. Name = Kurz-Hash des Clip-Schlüssels.
  const PACK = 'klasse/audio/';
  const nopack = msg => { const e = new Error(msg); e.code = 'NOPACK'; return e; };
  const bundles = new Map(); // Bündel → Promise (jedes Bündel wird nur einmal geladen)
  async function packName(text, lang, cfg) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clipKey(text, lang, cfg)));
    return [...new Uint8Array(h)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('') + '.mp3';
  }
  function loadBundle(file, index) {
    if (!bundles.has(file)) bundles.set(file, (async () => {
      let r;
      try { r = await fetch(PACK + file); } catch (e) { throw nopack('Keine Internetverbindung'); }
      if (!r.ok) throw nopack('Aufnahmen nicht gefunden');
      const all = await r.arrayBuffer();
      // alle Clips dieses Bündels einzeln auf dem Gerät speichern
      for (const [name, [f, off, len]] of Object.entries(index)) if (f === file) await cachePut('pack|' + name, all.slice(off, off + len));
    })().catch(e => { bundles.delete(file); throw e; }));
    return bundles.get(file);
  }
  async function fromPack(text, lang, cfg) {
    const name = await packName(text, lang, cfg), ent = cfg.audio?.[name];
    if (!ent) throw nopack(`Für „${text}“ gibt es noch keine Aufnahme.`);
    let b = await cacheGet('pack|' + name);
    if (!b) { await loadBundle(ent[0], cfg.audio); b = await cacheGet('pack|' + name); }
    if (!b) throw nopack(`Für „${text}“ gibt es noch keine Aufnahme.`);
    return new Uint8Array(b);
  }
  // Rohdaten eines gespeicherten Clips (zum Veröffentlichen)
  async function bytes(text, lang, cfg) { return cacheGet(clipKey(text, lang, cfg)); }

  // Liefert den Clip (aus dem Speicher, neu erzeugt oder aus der Klassen-Sammlung) als zerlegte MP3.
  const parsed = new Map();
  async function clip(text, lang, cfg, { fresh = false } = {}) {
    const k = clipKey(text, lang, cfg);
    if (!fresh && parsed.has(k)) return parsed.get(k);
    let bytes = fresh ? null : await cacheGet(k);
    if (!bytes) {
      if (cfg.key) {
        bytes = await synth(text, lang, cfg);
        await cachePut(k, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      } else bytes = await fromPack(text, lang, cfg); // liegt schon unter „pack|…“ gespeichert
    }
    const p = MP3.parse(bytes);
    parsed.set(k, p);
    return p;
  }
  async function has(text, lang, cfg) {
    const k = clipKey(text, lang, cfg);
    if (parsed.has(k) || await cacheGet(k)) return true;
    return !cfg.key && !!(await cacheGet('pack|' + await packName(text, lang, cfg)));
  }
  async function forget(text, lang, cfg) {
    const k = clipKey(text, lang, cfg);
    parsed.delete(k);
    await cacheDel(k);
  }

  // Lädt viele Clips mit begrenzter Parallelität. jobs: [{text, lang}]
  // skipMissing: fehlende Klassen-Aufnahmen nicht als Fehler werten, sondern zurückgeben.
  async function ensureAll(jobs, cfg, onProgress, signal, { skipMissing = false } = {}) {
    let done = 0, idx = 0, failed = null;
    const total = jobs.length, missing = [];
    async function worker() {
      while (idx < jobs.length && !failed) {
        if (signal?.aborted) throw new DOMException('abgebrochen', 'AbortError');
        const j = jobs[idx++];
        try { await clip(j.text, j.lang, cfg); }
        catch (e) { if (skipMissing && e.code === 'NOPACK') missing.push(j); else { failed = e; throw e; } }
        onProgress?.(++done, total);
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    return missing;
  }

  async function voices(key) {
    const r = await request('/voices', key);
    const j = await r.json();
    return (j.voices || []).map(v => ({ id: v.voice_id, name: v.name, labels: v.labels || {}, category: v.category }));
  }
  async function quota(key) {
    const r = await request('/user/subscription', key);
    const j = await r.json();
    return { used: j.character_count, limit: j.character_limit, reset: j.next_character_count_reset_unix, tier: j.tier };
  }
  const MODELS = [
    { id: 'eleven_multilingual_v2', name: 'Multilingual v2 – beste Qualität' },
    { id: 'eleven_turbo_v2_5', name: 'Turbo v2.5 – Sprache fest eingestellt, halber Preis' },
    { id: 'eleven_flash_v2_5', name: 'Flash v2.5 – schnell, halber Preis' }
  ];

  // ---------- Gerätestimme (ohne Schlüssel) ----------
  const synthApi = window.speechSynthesis;
  function deviceVoice(lang) {
    const list = synthApi ? synthApi.getVoices() : [];
    const want = lang === 'de' ? /^de[-_]DE/i : /^en[-_]GB/i, any = lang === 'de' ? /^de/i : /^en/i;
    const score = v => (/premium/i.test(v.name) ? 20 : 0) + (/enhanced|erweitert|neural|natural/i.test(v.name) ? 10 : 0) + (want.test(v.lang) ? 5 : 0);
    return list.filter(v => any.test(v.lang)).sort((a, b) => score(b) - score(a))[0];
  }
  function sayDevice(text, lang) {
    return new Promise(res => {
      if (!synthApi) return res();
      const u = new SpeechSynthesisUtterance(speakText(text, lang));
      u.lang = lang === 'de' ? 'de-DE' : 'en-GB';
      u.rate = lang === 'de' ? 0.95 : 0.85;
      const v = deviceVoice(lang); if (v) { u.voice = v; u.lang = v.lang; }
      u.onend = u.onerror = res;
      synthApi.speak(u);
    });
  }
  function stopDevice() { synthApi && synthApi.cancel(); }

  return { speakText, clip, has, packName, bytes, forget, ensureAll, voices, quota, MODELS, cacheClear, cacheCount, sayDevice, stopDevice, hasDevice: !!synthApi };
})();
