import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIndoorBikeData, simPayload, FtmsTrainer } from '../docs/js/ble/ftms.js';
import { parseHeartRate } from '../docs/js/ble/hrm.js';
import { parseZwiftMessage, shiftButtons, isTrainerName } from '../docs/js/ble/zwiftClick.js';
import { readVarint, protoVarints, uuid16 } from '../docs/js/ble/bytes.js';
import {
  physicalCommand, simulationCommand, parseHubMessage, varint, zigzag, HELLO, STATUS_REQUEST,
} from '../docs/js/ble/zwiftHub.js';
import { GEAR_RATIOS } from '../docs/js/sim/gears.js';

const hex = (s) => Uint8Array.from(s.replace(/\s+/g, '').match(/../g).map((x) => parseInt(x, 16)));
const arr = (u) => Array.from(u);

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

// Wzorce: komunikaty, które Zwift wysyła do trenażera z natywnymi biegami (zapis z projektu qdomyos-zwift).
test('Natywne biegi: polecenia bajt w bajt jak w Zwift', () => {
  assert.deepEqual(arr(HELLO), arr(hex('52 69 64 65 4f 6e 02 01')));
  assert.deepEqual(arr(physicalCommand({ ratio: 2.4 })), arr(hex('04 2a 04 10 c0 bb 01')));
  assert.deepEqual(arr(physicalCommand({ ratio: 2.4, bikeKg: 8.31, riderKg: 85 })), arr(hex('04 2a 0a 10 c0 bb 01 20 bf 06 28 b4 42')));
  assert.deepEqual(arr(simulationCommand({ wind: 0, grade: 1.73, cw: 0.51, crr: 0.004 })), arr(hex('04 22 0b 08 00 10 da 02 18 ec 27 20 90 03')));
  assert.deepEqual(arr(simulationCommand({ grade: -0.85 })), arr(hex('04 22 03 10 a9 01')));
  assert.deepEqual(arr(simulationCommand({ grade: 0 })), arr(hex('04 22 02 10 00')));
  assert.deepEqual(arr(physicalCommand({ ratio: 0.75 })), arr(hex('04 2a 03 10 cc 3a'))); // bieg 1
  assert.deepEqual(arr(STATUS_REQUEST), arr(hex('00 08 88 04')));
  assert.deepEqual(varint(300), [0xac, 0x02]);
  assert.deepEqual([0, -1, 1, -2, 2].map(zigzag), [0, 1, 2, 3, 4]);
});

test('Natywne biegi: wszystkie 24 przełożenia kodują się poprawnie', () => {
  for (const r of GEAR_RATIOS) {
    const b = physicalCommand({ ratio: r });
    assert.equal(b[0], 0x04);
    assert.equal(b[1], 0x2a);
    assert.equal(b[2], b.length - 3);
    assert.equal(b[3], 0x10);
    assert.equal(readVarint(b, 4).value, Math.round(r * 10000));
  }
});

test('Natywne biegi: odpowiedzi trenażera', () => {
  assert.equal(parseHubMessage(hex('52 69 64 65 4f 6e 02 00')).type, 'rideOn');
  assert.deepEqual(parseHubMessage(hex('3c 08 88 04 12 06 0a 04 40 c0 bb 01')), { type: 'gear', ratio: 2.4 });
  assert.deepEqual(parseHubMessage(hex('3c 08 88 04 12 05 0a 03 40 cc 3a')), { type: 'gear', ratio: 0.75 });
  const ride = parseHubMessage(hex('03 08 c8 01 10 5a 18 d0 0f 20 00'));
  assert.deepEqual(ride, { type: 'riding', power: 200, cadence: 90, speedX100: 2000, hr: 0 });
  assert.deepEqual(parseHubMessage(hex('2a 08 03 12 0d 22 0b 52 49 44 45 5f 4f 4e 28 32 29 00')), { type: 'text', text: 'RIDE_ON(2)' });
  // Informacja o urządzeniu (KICKR CORE): nazwa i numer seryjny trafiają do dziennika.
  const info = parseHubMessage(hex('3c 08 00 12 32 0a 30 08 80 04 12 04 05 00 05 01 1a 0b 4b 49 43 4b 52 20 43 4f 52 45 00 ' +
    '32 0f 34 30 32 34 31 38 30 30 39 38 34 00 00 00 00 3a 01 31 42 04 08 01 10 14'));
  assert.equal(info.type, 'info');
  assert.ok(info.text.startsWith('KICKR CORE / 40241800984'), info.text);
  assert.doesNotThrow(() => parseHubMessage(hex('3c 08 88 04 12 7f')));
  assert.equal(parseHubMessage(new Uint8Array([])).type, 'empty');
});

/** Trenażer z atrapą Bluetooth: zapisuje, co aplikacja wysłała do usługi natywnych biegów. */
function fakeNativeTrainer() {
  const t = new FtmsTrainer();
  const sent = [];
  t.hub = { rx: { writeValueWithoutResponse: async (d) => { sent.push(arr(d)); } } };
  t.state = 'on';
  t.mode = 'native';
  return { t, sent };
}
const settle = () => new Promise((r) => setTimeout(r, 120));

test('Natywne biegi: pełna konfiguracja, potem tylko zmiany – bieg idzie od razu', async () => {
  const { t, sent } = fakeNativeTrainer();
  const base = { ratio: 2.4, grade: 0, riderKg: 85, bikeKg: 8.31, cw: 0.3, crr: 0.004 };
  t.setNative(base);
  await settle();
  assert.deepEqual(sent, [
    arr(hex('04 2a 0a 10 c0 bb 01 20 bf 06 28 b4 42')),
    arr(simulationCommand({ wind: 0, grade: 0, cw: 0.3, crr: 0.004 })),
    arr(hex('04 2a 04 10 c0 bb 01')),
    arr(hex('00 08 88 04')),
  ]);
  sent.length = 0;
  t.setNative({ ratio: 5.49 }); // zmiana biegu
  await settle();
  assert.deepEqual(sent, [arr(physicalCommand({ ratio: 5.49 }))]);
  sent.length = 0;
  t.setNative({ grade: 0.02 }); // zmiana poniżej progu – nic
  t.setNative({ grade: 3.2 });
  await settle();
  assert.deepEqual(sent, [arr(simulationCommand({ grade: 3.2 }))]);
  sent.length = 0;
  t.setNative({ riderKg: 80 }); // zmiana masy – pełne PhysicalParam z bieżącym biegiem
  await settle();
  assert.deepEqual(sent, [arr(physicalCommand({ ratio: 5.49, bikeKg: 8.31, riderKg: 80 }))]);
});

test('Natywne biegi: szybkie zmiany biegu – trenażer dostaje najnowszy', async () => {
  const { t, sent } = fakeNativeTrainer();
  t.setNative({ ratio: 2.4, grade: 0, riderKg: 75, bikeKg: 9, cw: 0.3, crr: 0.004 });
  await settle();
  sent.length = 0;
  for (const r of [2.61, 2.82, 3.03, 3.24]) t.setNative({ ratio: r });
  await settle();
  assert.deepEqual(sent.at(-1), arr(physicalCommand({ ratio: 3.24 })));
  assert.ok(sent.length <= 4);
});

test('Natywne biegi: odpowiedź trenażera z przełożeniem i uzgodnienie', () => {
  const { t } = fakeNativeTrainer();
  t.onHub(hex('52 69 64 65 4f 6e 02 00'));
  assert.equal(t.hubHello, true);
  t.onHub(hex('3c 08 88 04 12 06 0a 04 40 f4 ac 03'));
  assert.equal(t.ackRatio, 5.49);
});

test('Manetka: trenażer nie może zostać wybrany jako manetka', () => {
  assert.equal(isTrainerName('KICKR CORE 2 1A2B'), true);
  assert.equal(isTrainerName('Zwift Hub'), true);
  assert.equal(isTrainerName('Zwift Click'), false);
  assert.equal(isTrainerName(''), false);
});

test('UUID 16-bit → 128-bit', () => {
  assert.equal(uuid16(0x1826), '00001826-0000-1000-8000-00805f9b34fb');
  assert.equal(uuid16(0xfc82), '0000fc82-0000-1000-8000-00805f9b34fb');
});
