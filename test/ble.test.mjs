import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIndoorBikeData, simPayload } from '../docs/js/ble/ftms.js';
import { parseHeartRate } from '../docs/js/ble/hrm.js';
import { parseZwiftMessage, shiftButtons } from '../docs/js/ble/zwiftClick.js';
import { readVarint, protoVarints, uuid16 } from '../docs/js/ble/bytes.js';

test('FTMS Indoor Bike Data: prędkość, kadencja, moc (typowa ramka KICKR)', () => {
  // flagi 0x0044: bit0=0 (prędkość jest), bit2 kadencja, bit6 moc
  const b = new Uint8Array([0x44, 0x00, 0xd0, 0x07, 0xb4, 0x00, 0xc8, 0x00]);
  const d = parseIndoorBikeData(b);
  assert.equal(d.speedKmh, 20.0); // 2000 × 0,01
  assert.equal(d.cadence, 90); // 180 × 0,5
  assert.equal(d.power, 200);
});

test('FTMS Indoor Bike Data: bit „More Data” = brak prędkości, ujemna moc, tętno', () => {
  // flagi: bit0=1, bit6 (moc), bit9 (tętno) → 0x0241
  const b = new Uint8Array([0x41, 0x02, 0xf6, 0xff, 0x8c]);
  const d = parseIndoorBikeData(b);
  assert.equal(d.speedKmh, undefined);
  assert.equal(d.power, -10);
  assert.equal(d.heartRate, 140);
});

test('FTMS Indoor Bike Data: ucięta ramka nie rzuca wyjątku', () => {
  assert.doesNotThrow(() => parseIndoorBikeData(new Uint8Array([0x44, 0x00, 0xd0])));
});

test('FTMS: ramka symulacji 0x11 (nachylenie, Crr, Cw)', () => {
  const p = simPayload({ windSpeed: 0, grade: 3.25, crr: 0.004, cw: 0.51 });
  assert.deepEqual(Array.from(p), [0x11, 0x00, 0x00, 0x45, 0x01, 40, 51]); // 325 = 0x0145
  const neg = simPayload({ grade: -2.5 });
  assert.equal(new DataView(neg.buffer).getInt16(3, true), -250);
});

test('Tętno: format 8- i 16-bitowy', () => {
  assert.equal(parseHeartRate(new Uint8Array([0x00, 72])), 72);
  assert.equal(parseHeartRate(new Uint8Array([0x01, 0x2c, 0x01])), 300);
});

test('varint/protobuf: mapa bitów 0xFFFFFFFF', () => {
  const r = readVarint(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0x0f]), 0);
  assert.equal(r.value, 2 ** 32 - 1);
  const f = protoVarints(new Uint8Array([0x08, 0x96, 0x01, 0x10, 0x05]));
  assert.equal(f.get(1), 150);
  assert.equal(f.get(2), 5);
});

function buttonsMessage(pressedBits) {
  let bitmap = 2 ** 32 - 1;
  for (const b of pressedBits) bitmap -= 2 ** b; // wciśnięty = bit wyzerowany
  const bytes = [0x23, 0x08];
  let v = bitmap;
  while (v >= 128) { bytes.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  bytes.push(v);
  return new Uint8Array(bytes);
}

test('Zwift Click v2: spoczynek, „+” i „B”', () => {
  const idle = parseZwiftMessage(buttonsMessage([]));
  assert.equal(idle.type, 'buttons');
  assert.deepEqual(shiftButtons(idle.bitmap), { up: false, down: false });
  assert.deepEqual(shiftButtons(parseZwiftMessage(buttonsMessage([12])).bitmap), { up: true, down: false });
  assert.deepEqual(shiftButtons(parseZwiftMessage(buttonsMessage([5])).bitmap), { up: false, down: true });
  assert.deepEqual(shiftButtons(parseZwiftMessage(buttonsMessage([8])).bitmap), { up: false, down: true });
});

test('Zwift Click v2: bateria, prośba o odblokowanie, wiadomości ignorowane', () => {
  assert.deepEqual(parseZwiftMessage(new Uint8Array([0x19, 0x10, 0x64])), { type: 'battery', level: 100 });
  assert.equal(parseZwiftMessage(new Uint8Array([0xff, 0x03, 0x01, 0x02])).type, 'unlock');
  assert.equal(parseZwiftMessage(new Uint8Array([0x15, 0x01])).type, 'ignore');
  assert.equal(parseZwiftMessage(new Uint8Array([0x2a, 0x08, 0x01])).type, 'ignore');
});

test('UUID 16-bit → 128-bit', () => {
  assert.equal(uuid16(0x1826), '00001826-0000-1000-8000-00805f9b34fb');
  assert.equal(uuid16(0xfc82), '0000fc82-0000-1000-8000-00805f9b34fb');
});
