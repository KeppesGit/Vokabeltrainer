// Zusatzinhalte per Claude: Beispielsätze, Wortfamilien, False Friends. Alles wird vor dem Veröffentlichen geprüft.
const Extras = (() => {
  const API = 'https://api.anthropic.com/v1/messages';
  const MODEL = 'claude-opus-5-5';

  const ROLE = `Du erstellst Lernmaterial für Kinder in der 5. Klasse (Gymnasium in Deutschland, erstes Lernjahr Englisch, britisches Englisch). Die Kinder sind etwa 10 Jahre alt.`;

  const SYS_EX = `${ROLE}

Für jede Vokabel, die du bekommst, lieferst du:

1. trivial: true, wenn ein Beispielsatz einem Kind nichts bringt, weil das Wort eindeutig, konkret und leicht ist: Zahlen, Wochentage, Monate, Farben, einfache Tiere und Gegenstände mit genau einer Bedeutung (dog, chair, pencil), Länder und Sprachen, Internationalismen (computer, pizza, hamster). NICHT trivial sind: Verben, Wörter mit mehreren Bedeutungen, Präpositionen, Pronomen, Adjektive, Fragewörter, Redewendungen und Wendungen aus mehreren Wörtern, Wörter, die man leicht verwechselt. Im Zweifel: nicht trivial.
   Bei trivial = true sind satz_en, satz_de und luecke leer ("") und familie ist eine leere Liste.

2. satz_en: ein kurzer, natürlicher englischer Beispielsatz (höchstens 8 Wörter), der die Bedeutung klar macht.
   - Nur sehr einfacher Wortschatz: Wörter aus der mitgelieferten Klassen-Wortliste und allereinfachster Grundwortschatz (I, you, my, is, are, the, a, and, very, …).
   - Zeiten: simple present, present progressive, Imperativ, can. Keine Nebensätze.
   - Kindgerechte Themen: Schule, Familie, Freunde, Tiere, Freizeit, Essen, Zuhause.
   - Bei mehreren Bedeutungen die häufigste, die zur deutschen Übersetzung passt.
   - Britische Schreibweise (colour, favourite, Mum).

3. satz_de: natürliche deutsche Übersetzung des Satzes.

4. luecke: das Vokabelwort genau so, wie es im Satz steht (z. B. „looks“ in „She looks happy.“). Es muss Zeichen für Zeichen in satz_en vorkommen. Bei Wendungen aus mehreren Wörtern die ganze Wendung („in the middle“).

5. familie: 0 bis 3 eng verwandte Wörter derselben Wortfamilie, die ein Fünftklässler kennen und gebrauchen kann (help → helper = Helfer, helpful = hilfsbereit; teach → teacher = Lehrer/Lehrerin). Nur echte Ableitungen mit gleichem Wortstamm, keine Synonyme, keine Wörter, die schon als eigene Vokabel in der Klassen-Wortliste stehen, keine schwierigen Wörter. Wenn es nichts Passendes gibt: leere Liste. Englisch in "en" (Verben mit „to“), Deutsch in "de".

Gib zu jeder Vokabel ihre id unverändert zurück.`;

  const SCHEMA_EX = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            trivial: { type: 'boolean' },
            satz_en: { type: 'string' },
            satz_de: { type: 'string' },
            luecke: { type: 'string' },
            familie: { type: 'array', items: { type: 'object', properties: { en: { type: 'string' }, de: { type: 'string' } }, required: ['en', 'de'], additionalProperties: false } }
          },
          required: ['id', 'trivial', 'satz_en', 'satz_de', 'luecke', 'familie'],
          additionalProperties: false
        }
      }
    },
    required: ['items'],
    additionalProperties: false
  };

  const SYS_FF = `${ROLE}

Erstelle eine Liste mit 25 bis 35 „False Friends“: englische Wörter, die wie ein deutsches Wort aussehen oder klingen, aber etwas anderes bedeuten (become ≠ bekommen, gift ≠ Gift, chef ≠ Chef).
- Nimm vor allem Wörter, die in der mitgelieferten Klassen-Wortliste stehen oder die Kinder in der 5. und 6. Klasse bald lernen.
- Keine Wörter, die für Kinder unpassend sind.
- en: das englische Wort (Verben mit „to“).
- falle: das deutsche Wort, mit dem man es verwechselt.
- de: die richtige deutsche Bedeutung (kurz, bei mehreren Bedeutungen mit „, “ getrennt).
- hinweis: ein kurzer, kindgerechter Merksatz, z. B. „‚bekommen‘ heißt auf Englisch ‚to get‘.“
- „de“ und „falle“ müssen verschieden sein.`;

  const SCHEMA_FF = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { en: { type: 'string' }, falle: { type: 'string' }, de: { type: 'string' }, hinweis: { type: 'string' } },
          required: ['en', 'falle', 'de', 'hinweis'],
          additionalProperties: false
        }
      }
    },
    required: ['items'],
    additionalProperties: false
  };

  async function ask(key, system, listText, user, schema) {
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
        // Anweisungen + Klassen-Wortliste bleiben gleich → werden zwischengespeichert (günstiger ab dem 2. Aufruf)
        system: [{ type: 'text', text: system }, { type: 'text', text: 'Klassen-Wortliste (Englisch = Deutsch):\n' + listText, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
        output_config: { format: { type: 'json_schema', schema } },
        fallbacks: 'default'
      })
    });
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('Unerwartete Antwort (' + r.status + ')'); }
    if (!r.ok) {
      const msg = j?.error?.message || ('Fehler ' + r.status);
      if (r.status === 401) throw new Error('Der Claude-Schlüssel wurde abgelehnt. Bitte im Abschnitt „Foto-Import“ prüfen.');
      if (r.status === 400 && /credit|balance/i.test(msg)) throw new Error('Kein Guthaben mehr im Claude-Konto.');
      throw new Error(msg);
    }
    if (j.stop_reason === 'refusal') throw new Error('Claude hat die Anfrage abgelehnt.');
    if (j.stop_reason === 'max_tokens') throw new Error('Die Antwort war zu lang.');
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    try { return JSON.parse(text); } catch (e) { throw new Error('Die Antwort konnte nicht gelesen werden.'); }
  }

  const listText = all => all.map(w => `${w.en} = ${w.de}`).join('\n');
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

  // Lücke im Satz finden (ohne Groß/klein) und auf ganze Wörter ausdehnen: „teach“ in „teaches“ → „teaches“
  const isL = c => !!c && /[\p{L}\p{N}'’-]/u.test(c);
  function wordAt(sentence, gap) {
    const t = clean(gap);
    if (!t) return '';
    let i = sentence.toLowerCase().indexOf(t.toLowerCase());
    if (i < 0) return '';
    let j = i + t.length;
    while (i > 0 && isL(sentence[i - 1])) i--;
    while (j < sentence.length && isL(sentence[j])) j++;
    return sentence.slice(i, j).replace(/['’-]+$/, '');
  }
  function fixGap(sentence, gap, word) {
    for (const g of [gap, word.replace(/^\(?to\)? /i, ''), word]) { const r = wordAt(sentence, g); if (r) return r; }
    return '';
  }

  // words: [{id, en, de}] (nur die zu erstellenden), all: ganze Liste für den Wortschatz
  async function sentences(words, all, key, onStatus, signal) {
    const lt = listText(all), out = new Map();
    const chunks = [];
    for (let i = 0; i < words.length; i += 40) chunks.push(words.slice(i, i + 40));
    let done = 0, idx = 0, failed = null;
    async function worker() {
      while (idx < chunks.length && !failed) {
        if (signal?.aborted) return;
        const ch = chunks[idx++];
        const user = 'Erstelle das Material für diese Vokabeln:\n' + ch.map(w => `id ${w.id}: ${w.en} = ${w.de}`).join('\n');
        let data;
        try { data = await ask(key, SYS_EX, lt, user, SCHEMA_EX); } catch (e) { failed = e; return; }
        for (const it of data.items || []) {
          const w = ch.find(x => x.id === it.id);
          if (!w) continue;
          const en = clean(it.satz_en), triv = !!it.trivial || !en;
          out.set(w.id, triv ? { trivial: true } : {
            trivial: false, en, de: clean(it.satz_de), gap: fixGap(en, it.luecke, w.en),
            fam: (it.familie || []).map(f => ({ en: clean(f.en), de: clean(f.de) })).filter(f => f.en && f.de).slice(0, 3)
          });
        }
        done += ch.length;
        onStatus?.(Math.min(done, words.length), words.length);
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (failed && !out.size) throw failed;
    return { result: out, error: failed };
  }

  async function falseFriends(all, key) {
    const data = await ask(key, SYS_FF, listText(all), 'Erstelle die False-Friends-Liste.', SCHEMA_FF);
    return (data.items || []).map(f => ({ en: clean(f.en), trap: clean(f.falle), de: clean(f.de), note: clean(f.hinweis) }))
      .filter(f => f.en && f.trap && f.de && f.trap.toLowerCase() !== f.de.toLowerCase());
  }

  return { sentences, falseFriends, wordAt };
})();
