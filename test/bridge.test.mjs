import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BridgeRecorder, BRIDGE_STEPS, pressedFromBitmap, varintsDeep, VERDICT_TEXT } from '../docs/js/sim/bridgeTest.js';

/** Mapa bitów jak w manetce (wciśnięty = 0) zakodowana jako varint. */
function bitmapVarint(pressedBits) {
  let v = 2 ** 32 - 1;
  for (const b of pressedBits) v -= 2 ** b;
  const out = [];
  while (v >= 128) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
  return out;
}

const RIDING_IDLE = [0x03, 0x08, 0x00, 0x10, 0x00];

/** Przebieg testu: w każdym kroku trenażer przysyła tło, a w krokach z naciśnięciami – to, co zwraca press(bits). */
function simulate(press, { noise = false } = {}) {
  const rec = new BridgeRecorder();
  let n = 0;
  for (const st of BRIDGE_STEPS) {
    rec.setStep(st.key);
    for (let i = 0; i < 12; i++) {
      rec.record('async', noise ? [0x03, 0x08, (n++ % 100) + 1] : RIDING_IDLE);
      if (st.bits && i % 4 === 1) for (const m of press(st.bits) || []) rec.record('async', m);
    }
  }
  return rec;
}

test('Test KICKR Bridge: trenażer przekazuje przyciski jak manetka (0x23 + mapa bitów) → „buttons”', () => {
  const rec = simulate((bits) => [[0x23, 0x08, ...bitmapVarint([bits[0]])], [0x23, 0x08, ...bitmapVarint([])]]);
  const r = rec.analyze();
  assert.equal(r.verdict, 'buttons');
  assert.equal(r.steps.minus.hit, true);
  assert.equal(r.steps.plus.hit, true);
  assert.equal(r.steps.b.hit, true);
  assert.deepEqual(r.steps.minus.pressed, [8]);
  const lines = rec.report(r);
  assert.match(lines[0], /buttons/);
  assert.ok(lines.some((l) => l.includes('ZGODNE')));
});

test('Test KICKR Bridge: przyciski zagnieżdżone w innej wiadomości też wykryte', () => {
  // np. 0x42 { pole 3: { pole 1: mapa bitów } }
  const rec = simulate((bits) => {
    const inner = [0x08, ...bitmapVarint([bits[0]])];
    return [[0x42, 0x1a, inner.length, ...inner]];
  });
  assert.equal(rec.analyze().verdict, 'buttons');
});

test('Test KICKR Bridge: nowe wiadomości bez mapy bitów → „activity”; nic nowego → „none”', () => {
  const unknown = simulate((bits) => [[0x77, 0x01, bits[0]]]);
  assert.equal(unknown.analyze().verdict, 'activity');
  const nothing = simulate(() => []);
  const r = nothing.analyze();
  assert.equal(r.verdict, 'none');
  assert.equal(r.total, BRIDGE_STEPS.length); // identyczne wiadomości w kroku liczone, nie powtarzane
  // Zmienne dane jazdy (np. pedałowanie) we wszystkich krokach to nie jest „activity”.
  assert.equal(simulate(() => [], { noise: true }).analyze().verdict, 'none');
  assert.ok(VERDICT_TEXT.none && VERDICT_TEXT.buttons && VERDICT_TEXT.activity);
});

test('Test KICKR Bridge: mapa bitów i varinty w zagnieżdżonych polach', () => {
  assert.deepEqual(pressedFromBitmap(2 ** 32 - 1), []);
  assert.deepEqual(pressedFromBitmap(2 ** 32 - 1 - 2 ** 12), [12]);
  assert.equal(pressedFromBitmap(1234), null);
  const msg = Uint8Array.of(0x08, 0x05, 0x12, 0x02, 0x10, 0x07);
  assert.deepEqual(varintsDeep(msg), [5, 7]);
});
