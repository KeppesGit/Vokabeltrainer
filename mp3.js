// MP3-Werkzeuge: Frames zerlegen, Stille erzeugen, Clips zu einer Datei zusammensetzen.
// Alle Clips kommen im selben Format (mp3_22050_32), daher lassen sich die Frames direkt aneinanderhängen.
const MP3 = (() => {
  const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

  function header(b, i) {
    if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    if (ver === 1 || layer !== 1) return null; // nur Layer III
    const bri = (b[i + 2] >> 4) & 15, sri = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (bri === 0 || bri === 15 || sri === 3) return null;
    const kbps = (ver === 3 ? BR1 : BR2)[bri], sr = SR[ver][sri];
    const spf = ver === 3 ? 1152 : 576;
    const len = Math.floor((spf / 8) * kbps * 1000 / sr) + pad;
    const mono = ((b[i + 3] >> 6) & 3) === 3;
    const side = ver === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    const crc = !(b[i + 1] & 1);
    return { len, spf, sr, side, crc };
  }

  function isInfoFrame(b, i, h) {
    const o = i + 4 + (h.crc ? 2 : 0) + h.side;
    const tag = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    const vbri = String.fromCharCode(b[i + 36], b[i + 37], b[i + 38], b[i + 39]);
    return tag === 'Xing' || tag === 'Info' || vbri === 'VBRI';
  }

  // Zerlegt eine MP3-Datei in ihre Audio-Frames (ohne ID3- und Info-Frames).
  function parse(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let i = 0;
    if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) { // "ID3"
      const size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9];
      i = 10 + size + ((b[5] & 0x10) ? 10 : 0);
    }
    const frames = [];
    let fmt = null;
    while (i < b.length - 4) {
      const h = header(b, i);
      if (!h || h.len < 8 || i + h.len > b.length) {
        if (b[i] === 0x54 && b[i + 1] === 0x41 && b[i + 2] === 0x47) break; // "TAG" (ID3v1)
        i++; continue;
      }
      // Vorlage aus dem ersten ECHTEN Audio-Frame – der Info-Frame davor hat oft eine andere Bitrate
      if (frames.length === 0 && isInfoFrame(b, i, h)) { i += h.len; continue; }
      if (!fmt) fmt = { spf: h.spf, sr: h.sr, head: b.slice(i, i + 4) };
      if (h.sr === fmt.sr && h.spf === fmt.spf) frames.push(b.subarray(i, i + h.len));
      i += h.len;
    }
    if (!fmt || !frames.length) throw new Error('Keine MP3-Daten erkannt');
    return { frames, spf: fmt.spf, sr: fmt.sr, head: fmt.head, dur: frames.length * fmt.spf / fmt.sr };
  }

  // Ein stiller Frame im selben Format wie "head" (Header ohne CRC, Rest Nullen); pad = mit Füll-Byte.
  const silentCache = new Map();
  function silentFrame(head, pad = 0) {
    const k = head.join(',') + '|' + pad;
    if (silentCache.has(k)) return silentCache.get(k);
    const h4 = Uint8Array.from(head);
    h4[1] |= 1;      // kein CRC
    h4[2] = pad ? h4[2] | 2 : h4[2] & ~2;
    const h = header(h4, 0);
    const f = new Uint8Array(h.len);
    f.set(h4, 0);
    silentCache.set(k, f);
    return f;
  }
  // Bytes pro Frame wie beim Encoder (z. B. 104,49 → abwechselnd 104 und 105), damit die Bytes genau zur Dauer passen
  function frameBytes(head) {
    const ver = (head[1] >> 3) & 3, bri = (head[2] >> 4) & 15, sr = header(Uint8Array.from(head), 0).sr;
    const kbps = (ver === 3 ? BR1 : BR2)[bri], spf = ver === 3 ? 1152 : 576;
    return (spf / 8) * kbps * 1000 / sr;
  }

  // Baut eine Datei aus Teilen: {clip} oder {silence: Sekunden}. Liefert Blob und Startzeiten der Teile.
  function build(parts) {
    const first = parts.find(p => p.clip);
    if (!first) throw new Error('Nichts zum Abspielen');
    const { head, spf, sr } = first.clip;
    const sil = [silentFrame(head, 0), silentFrame(head, 1)], exact = frameBytes(head);
    let acc = 0; // Rest-Bruchteil für das Füll-Byte
    const chunks = [], times = [];
    let t = 0;
    for (const p of parts) {
      times.push(t);
      if (p.clip) {
        if (p.clip.sr !== sr || p.clip.spf !== spf) throw new Error('Audioformate passen nicht zusammen');
        chunks.push(...p.clip.frames);
        t += p.clip.dur;
      } else {
        const n = Math.max(0, Math.round(p.silence * sr / spf));
        for (let j = 0; j < n; j++) { acc += exact - Math.floor(exact); const pad = acc >= 1 ? 1 : 0; acc -= pad; chunks.push(sil[pad]); }
        t += n * spf / sr;
      }
    }
    times.push(t);
    return { blob: new Blob(chunks, { type: 'audio/mpeg' }), times, duration: t };
  }

  // Ganz kurze stille MP3, um die Audiowiedergabe auf dem iPhone im Tipp-Moment freizuschalten.
  function unlockBlob() {
    const f = silentFrame(new Uint8Array([0xFF, 0xF3, 0x40, 0xC4])); // MPEG-2, 22,05 kHz, 32 kbit/s, mono
    return new Blob(Array(10).fill(f), { type: 'audio/mpeg' });
  }

  return { parse, build, unlockBlob, header };
})();
