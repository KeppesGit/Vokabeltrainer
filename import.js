// Foto-Import: Heftseiten fotografieren, Claude liest die Vokabeln aus, Kontrolle vor dem Übernehmen.
const PhotoImport = (() => {
  const API = 'https://api.anthropic.com/v1/messages';
  const MODEL = 'claude-opus-5-5';

  const SYSTEM = `Du liest Englisch-Vokabeln aus Fotos eines handgeschriebenen deutschen Schul-Vokabelhefts.
Das Heft hat zwei Spalten: links „Vokabel“ (Englisch), rechts „Deutsch“. Manchmal gibt es eine dritte Spalte mit Beispielsätzen; die ignorierst du.

Regeln:
- Gib jede Vokabelzeile in der Reihenfolge von oben nach unten zurück (bei mehreren Fotos: Foto für Foto).
- Überschriften, Seitenzahlen, Datumsangaben, Lehrer-Notizen und durchgestrichene Einträge lässt du weg.
- Englisch so übernehmen, wie es im Heft steht, inklusive Mehrzahl oder Zusätzen (z. B. „mouse, mice“, „(to) look“, „yes / no“). Britische Schreibweise beibehalten (colour, Maths).
- Mehrere deutsche Bedeutungen mit „, “ trennen.
- Offensichtliche Rechtschreibfehler im Deutschen korrigierst du (z. B. „Eichhörchen“ → „Eichhörnchen“). Im Englischen korrigierst du nur eindeutige Abschreibfehler.
- Fehlt eine deutsche Übersetzung, ergänzt du eine passende.
- Im Feld „hinweis“ steht leer "" wenn nichts geändert wurde; sonst kurz, was du geändert hast, z. B. „Heft: Eichhörchen“ oder „Übersetzung ergänzt“ oder „schlecht lesbar“.
- Wenn auf den Fotos keine Vokabeln zu sehen sind, gib eine leere Liste zurück.`;

  const SCHEMA = {
    type: 'object',
    properties: {
      words: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            en: { type: 'string', description: 'Englisch, wie im Heft' },
            de: { type: 'string', description: 'Deutsch, ggf. korrigiert' },
            hinweis: { type: 'string', description: 'Leer oder kurze Notiz zur Änderung' }
          },
          required: ['en', 'de', 'hinweis'],
          additionalProperties: false
        }
      }
    },
    required: ['words'],
    additionalProperties: false
  };

  // Foto verkleinern (lange Seite max. 1600 px) und als JPEG-Base64 liefern.
  async function toJpeg(file) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Foto konnte nicht gelesen werden')); i.src = URL.createObjectURL(file); });
    }
    const w = src.width, h = src.height, s = Math.min(1, 1600 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }

  async function recognize(files, key, onStatus) {
    const content = [];
    for (let i = 0; i < files.length; i++) {
      onStatus?.(`Foto ${i + 1} von ${files.length} wird vorbereitet …`);
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await toJpeg(files[i]) } });
    }
    content.push({ type: 'text', text: files.length > 1 ? `Hier sind ${files.length} Heftseiten. Lies alle Vokabeln aus.` : 'Lies alle Vokabeln von dieser Heftseite aus.' });
    onStatus?.('Claude liest die Vokabeln … (dauert meist 20–60 Sekunden)');
    const r = await fetch(API, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        messages: [{ role: 'user', content }],
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
        fallbacks: 'default'
      })
    });
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('Unerwartete Antwort (' + r.status + ')'); }
    if (!r.ok) {
      const msg = j?.error?.message || ('Fehler ' + r.status);
      if (r.status === 401) throw new Error('Der Claude-Schlüssel wurde abgelehnt. Bitte in den Einstellungen prüfen.');
      if (r.status === 400 && /credit|balance/i.test(msg)) throw new Error('Kein Guthaben mehr im Claude-Konto.');
      throw new Error(msg);
    }
    if (j.stop_reason === 'refusal') throw new Error('Claude hat das Foto nicht ausgewertet. Bitte ein anderes Foto versuchen.');
    if (j.stop_reason === 'max_tokens') throw new Error('Zu viele Wörter auf einmal. Bitte weniger Fotos gleichzeitig nehmen.');
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('Die Antwort konnte nicht gelesen werden.'); }
    if (!Array.isArray(data.words)) throw new Error('Die Antwort konnte nicht gelesen werden.');
    return data.words
      .map(w => ({ en: String(w.en || '').trim(), de: String(w.de || '').trim(), hinweis: String(w.hinweis || '').trim() }))
      .filter(w => w.en && w.de);
  }

  return { recognize };
})();
