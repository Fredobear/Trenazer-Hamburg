// Test „KICKR Bridge”: czy trenażer przekazuje aplikacji przyciski manetek Zwift Click v2, które sam trzyma
// (manetki połączone w Zwift przez trenażer). Jeśli tak, obie manetki mogłyby działać przez trenażer –
// bez osobnego połączenia z telefonem i bez blokady lewej. Formatu nikt nie opisał, więc test nagrywa
// wszystko, co trenażer przysyła w protokole Zwift, a zawodnik w tym czasie naciska kolejne przyciski.
import { bytesOf, toHex, readVarint } from '../ble/bytes.js';

export const BRIDGE_STEPS = [
  { key: 'base', text: 'Nie naciskaj niczego i nie pedałuj…', ms: 6000 },
  { key: 'minus', text: 'Naciśnij 3 razy „−” na LEWEJ manetce', ms: 8000, bits: [8] },
  { key: 'plus', text: 'Naciśnij 3 razy „+” na PRAWEJ manetce', ms: 8000, bits: [12] },
  { key: 'b', text: 'Naciśnij 3 razy „B” na PRAWEJ manetce', ms: 8000, bits: [5] },
  { key: 'arrows', text: 'Naciśnij po kolei strzałki na LEWEJ manetce (góra, dół, lewo, prawo)', ms: 9000, bits: [0, 1, 2, 3] },
  { key: 'quiet', text: 'Nie naciskaj niczego…', ms: 4000 },
];
const PRESS_STEPS = BRIDGE_STEPS.filter((s) => s.bits);

/**
 * Wartości varint w wiadomości protobuf, także w zagnieżdżonych wiadomościach (do 3 poziomów).
 * Zwraca liczby – szukamy wśród nich mapy bitów przycisków (jak w manetce: 32 bity, wciśnięty = 0).
 */
export function varintsDeep(bytes, start = 0, depth = 0, out = []) {
  let i = start;
  while (i < bytes.length) {
    const tag = readVarint(bytes, i);
    if (!tag || tag.value === 0) break;
    i = tag.next;
    const wire = tag.value % 8;
    if (wire === 0) {
      const v = readVarint(bytes, i);
      if (!v) break;
      out.push(v.value);
      i = v.next;
    } else if (wire === 2) {
      const len = readVarint(bytes, i);
      if (!len || len.next + len.value > bytes.length) break;
      if (depth < 3) varintsDeep(bytes.subarray(len.next, len.next + len.value), 0, depth + 1, out);
      i = len.next + len.value;
    } else if (wire === 5) i += 4;
    else if (wire === 1) i += 8;
    else break;
  }
  return out;
}

/** Wciśnięte przyciski z wartości wyglądającej jak mapa bitów manetki (górne 16 bitów = 1, wciśnięte bity = 0). */
export function pressedFromBitmap(v) {
  if (!(v >= 0xffff0000 && v <= 0xffffffff)) return null;
  const pressed = [];
  for (let bit = 0; bit < 16; bit++) if (Math.floor(v / 2 ** bit) % 2 === 0) pressed.push(bit);
  return pressed;
}

export class BridgeRecorder {
  constructor() {
    this.entries = [];
    this.step = null;
    this.lastByCh = new Map();
  }

  setStep(key) { this.step = key; }

  /** Wiadomość z trenażera (ch: 'async' | 'tx'). Identyczne kolejne wiadomości w tym samym kroku liczymy, nie powtarzamy. */
  record(ch, input, t = 0) {
    const b = bytesOf(input);
    const hex = toHex(b);
    const last = this.lastByCh.get(ch);
    if (last && last.hex === hex && last.step === this.step) { last.count++; return; }
    const e = { ch, hex, bytes: Uint8Array.from(b), type: b[0], step: this.step, t, count: 1 };
    this.entries.push(e);
    this.lastByCh.set(ch, e);
    if (this.entries.length > 4000) this.entries.shift();
  }

  /**
   * Ocena: 'buttons' – w krokach z naciśnięciami są mapy bitów z właściwymi przyciskami (da się zrobić obsługę),
   * 'activity' – przy naciśnięciach przychodzą nowe wiadomości, ale w nieznanym formacie, 'none' – nic nowego.
   */
  analyze() {
    const key = (e) => `${e.ch}|${e.hex}`;
    const baseline = new Set(this.entries.filter((e) => e.step === 'base').map(key));
    const quietNovel = this.entries.filter((e) => e.step === 'quiet' && !baseline.has(key(e))).length;
    const steps = {};
    let matched = 0, active = 0;
    for (const s of PRESS_STEPS) {
      const novel = this.entries.filter((e) => e.step === s.key && !baseline.has(key(e)));
      const pressed = new Set();
      for (const e of novel) {
        for (const start of [1, 0]) {
          for (const v of varintsDeep(e.bytes, start)) for (const bit of pressedFromBitmap(v) || []) pressed.add(bit);
        }
      }
      const hit = s.bits.some((bit) => pressed.has(bit));
      if (hit) matched++;
      if (novel.length) active++;
      steps[s.key] = { novel: novel.length, types: [...new Set(novel.map((e) => e.type))], pressed: [...pressed].sort((x, y) => x - y), hit };
    }
    const verdict = matched >= 2 ? 'buttons' : active >= 2 && active > quietNovel ? 'activity' : 'none';
    return { verdict, steps, baseline: baseline.size, quietNovel, total: this.entries.length };
  }

  /** Wiersze do dziennika (zwięźle: wiadomości tła raz, nowe z każdego kroku do 25 sztuk). */
  report(result = this.analyze()) {
    const lines = [`KICKR Bridge – wynik: ${result.verdict}; wiadomości: ${result.total}, tło: ${result.baseline}, po teście: ${result.quietNovel}`];
    const key = (e) => `${e.ch}|${e.hex}`;
    const base = this.entries.filter((e) => e.step === 'base');
    for (const e of base.slice(0, 15)) lines.push(`  tło ${e.ch} ×${e.count}: ${e.hex}`);
    const baseline = new Set(base.map(key));
    for (const s of PRESS_STEPS) {
      const r = result.steps[s.key];
      lines.push(`  krok „${s.key}”: nowych ${r.novel}, typy [${r.types.map((t) => t.toString(16)).join(' ')}], przyciski [${r.pressed.join(' ')}]${r.hit ? ' – ZGODNE' : ''}`);
      for (const e of this.entries.filter((x) => x.step === s.key && !baseline.has(key(x))).slice(0, 25)) {
        lines.push(`    ${e.ch} ×${e.count}: ${e.hex}`);
      }
    }
    return lines;
  }
}

export const VERDICT_TEXT = {
  buttons: 'Trenażer PRZEKAZUJE przyciski manetek – da się zrobić obsługę obu manetek przez trenażer. Skopiuj dziennik i wyślij Claude\'owi.',
  activity: 'Trenażer przysyła coś przy naciśnięciach, ale w nieznanym formacie. Skopiuj dziennik i wyślij Claude\'owi.',
  none: 'Trenażer nie przysłał niczego przy naciśnięciach. Sprawdź, czy w Zwift manetki były połączone przez trenażer (ikona trenażera) i czy Zwift jest zamknięty. Jeśli tak – KICKR Bridge nie przekazuje przycisków innym aplikacjom.',
};
