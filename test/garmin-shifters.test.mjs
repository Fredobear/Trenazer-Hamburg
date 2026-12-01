import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GarminSpeedSync, transformNative } from '../docs/js/sim/garminSpeed.js';
import { DemoTrainer } from '../docs/js/sim/demo.js';
import { DEFAULT_PARAMS, BikePhysics } from '../docs/js/sim/physics.js';
import { GEAR_RATIOS, WHEEL } from '../docs/js/sim/gears.js';
import { RideSession } from '../docs/js/sim/session.js';
import { ZwiftClick, ZwiftClickPair, parseZwiftMessage, RIDE_ON } from '../docs/js/ble/zwiftClick.js';

// ---------- Ta sama prędkość w zegarku Garmin (bez zmiany oporu) ----------
// Parametry z jazdy użytkownika: 93 kg + 9 kg, pozycja czasowa.
const PARAMS = { ...DEFAULT_PARAMS, riderMass: 93, bikeMass: 9, cda: 0.25 };
const BASE = { grade: 0, crr: PARAMS.crr, cw: PARAMS.rho * PARAMS.cda };

test('Przeliczenie dla zegarka: ten sam opór na korbie przy każdej kadencji, prędkość trenażera ×k', () => {
  for (const k of [0.55, 0.82, 1.3]) {
    for (const grade of [-6, 0, 4, 12]) {
      for (const cadence of [60, 90, 110]) {
        const plain = new DemoTrainer();
        plain.mode = 'native';
        plain.aeroFactor = 0.6;
        plain.cadence = cadence;
        plain.setNative({ ratio: 3.49, riderKg: 93, bikeKg: 9, ...BASE, grade });
        const moved = new DemoTrainer();
        moved.mode = 'native';
        moved.aeroFactor = 0.6;
        moved.cadence = cadence;
        moved.setNative({ riderKg: 93, bikeKg: 9, ...transformNative({ ratio: 3.49, ...BASE, grade }, k) });
        const a = plain.load(), b = moved.load();
        assert.ok(Math.abs(b.need - a.need) <= Math.max(0.05, 1e-3 * Math.abs(a.need)), `k ${k}, ${grade}%, ${cadence} rpm: ${a.need} vs ${b.need}`);
        assert.ok(Math.abs(b.v - k * a.v) < 1e-9);
      }
    }
  }
  assert.deepEqual(transformNative({ ratio: 2.4, grade: 3, crr: 0.004, cw: 0.3 }, 1), { ratio: 2.4, grade: 3, crr: 0.004, cw: 0.3 });
});

/**
 * Jazda ~157 W po płaskim z biegiem zmienianym co 8 s; trenażer demo liczy prędkość z przełożenia,
 * opór powietrza ma lżejszy niż fizyka aplikacji (jak KICKR w pierwszej jeździe). Drugi, identyczny trenażer
 * jedzie bez przeliczenia – do porównania odczucia jazdy (kadencji).
 */
function ride({ minutes = 6, physicalSpeed = false, enabled = true } = {}) {
  const mk = () => {
    const t = new DemoTrainer();
    t.mode = 'native';
    t.aeroFactor = 0.6;
    t.targetPower = 157;
    return t;
  };
  const synced = mk();
  const plain = mk();
  const sync = new GarminSpeedSync();
  const bike = new BikePhysics(PARAMS);
  let gear = 15;
  const send = () => {
    synced.setNative({ riderKg: 93, bikeKg: 9, ...transformNative({ ratio: GEAR_RATIOS[gear], ...BASE }, sync.k) });
    plain.setNative({ riderKg: 93, bikeKg: 9, ratio: GEAR_RATIOS[gear], ...BASE });
  };
  send();
  let last = null;
  let sumT = 0, sumA = 0, n = 0;
  synced.addEventListener('data', (e) => { last = e.detail; });
  for (let i = 0; i < minutes * 240; i++) {
    const t = i * 250;
    if (i % 32 === 31) { // zmiana biegu co 8 s: 15 ↔ 16
      const ng = gear === 15 ? 16 : 15;
      sync.onShift(t, GEAR_RATIOS[gear] * sync.k, GEAR_RATIOS[ng] * sync.k);
      gear = ng;
      send();
    }
    synced.tick();
    plain.tick();
    bike.step(last.power, 0, 0.25);
    // Trenażer, który podaje prędkość z fizycznego przełożenia (niezależnie od biegu wirtualnego).
    const kmh = physicalSpeed ? (synced.cadence / 60) * 3.3 * WHEEL * 3.6 : last.speedKmh;
    if (sync.sample({ t, dt: 0.25, cadence: last.cadence, trainerKmh: kmh, sentRatio: GEAR_RATIOS[gear] * sync.k, appSpeed: bike.v, enabled })) send();
    if (i >= minutes * 120) { sumT += last.speedKmh; sumA += bike.v * 3.6; n++; } // średnie z drugiej połowy jazdy
  }
  return { sync, synced, plain, trainerKmh: sumT / n, appKmh: sumA / n };
}

test('Zegarek: trenażer liczy prędkość z przełożenia → potwierdzone przy zmianach biegów, prędkość = aplikacja, jazda bez zmian', () => {
  const { sync, synced, plain, trainerKmh, appKmh } = ride();
  assert.equal(sync.status, 'ok');
  assert.ok(sync.k > 0.75 && sync.k < 0.92, `k ${sync.k}`);
  assert.ok(Math.abs(trainerKmh - appKmh) / appKmh < 0.04, `trenażer ${trainerKmh} vs aplikacja ${appKmh}`);
  assert.ok(Math.abs(synced.cadence - plain.cadence) < 0.5, `kadencja ${synced.cadence} vs ${plain.cadence}`); // ta sama jazda
  assert.ok(plain.load().v * 3.6 > appKmh * 1.1); // bez przeliczenia trenażer (i zegarek) zawyża prędkość
});

test('Zegarek: trenażer podaje prędkość z fizycznego przełożenia → „niemożliwe”, bez żadnych zmian', () => {
  const { sync } = ride({ minutes: 2, physicalSpeed: true });
  assert.equal(sync.status, 'no');
  assert.equal(sync.k, 1);
});

test('Zegarek: wyłączone w ustawieniach → przełożenie bez zmian', () => {
  const { sync } = ride({ minutes: 2, enabled: false });
  assert.equal(sync.status, 'ok');
  assert.equal(sync.k, 1);
});

test('Sesja: dystans według trenażera (tyle zapisze zegarek) liczony obok dystansu aplikacji', () => {
  const s = new RideSession();
  s.start();
  for (let i = 0; i < 40; i++) s.update({ dt: 0.25, power: 200, speed: 9, trainerSpeed: 10.8 });
  assert.equal(Math.round(s.distance), 90);
  assert.equal(Math.round(s.trainerDistance), 108);
  assert.equal(RideSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON()))).trainerDistance, s.trainerDistance);
});

// ---------- Manetki Zwift Click v2 ----------
const CH = {
  async: '00000002-19ca-4651-86e5-fa29dcdd09d1',
  rx: '00000003-19ca-4651-86e5-fa29dcdd09d1',
  tx: '00000004-19ca-4651-86e5-fa29dcdd09d1',
};

/** Atrapa manetki (Web Bluetooth): zapisuje polecenia, pozwala wysłać powiadomienia i zerwać łączność. */
function fakeClick(id) {
  const writes = [];
  const devListeners = [];
  const ch = {};
  for (const [k, uuid] of Object.entries(CH)) {
    const listeners = [];
    ch[k] = {
      uuid,
      listeners,
      properties: { writeWithoutResponse: true, notify: true },
      startNotifications: async () => {},
      addEventListener: (_t, h) => listeners.push(h),
      removeEventListener: (_t, h) => { const i = listeners.indexOf(h); if (i >= 0) listeners.splice(i, 1); },
      writeValueWithoutResponse: async (d) => { writes.push([k, Array.from(d)]); },
    };
  }
  const svc = { getCharacteristic: async (u) => Object.values(ch).find((c) => c.uuid === u) };
  const server = { getPrimaryService: async () => svc };
  const device = {
    id,
    name: 'Zwift Click',
    gatt: {
      connected: false,
      connect: async () => {
        if (device.offline) throw new Error('urządzenie niedostępne');
        device.gatt.connected = true;
        return server;
      },
      disconnect: () => {
        if (!device.gatt.connected) return;
        device.gatt.connected = false;
        for (const h of devListeners) h();
      },
    },
    addEventListener: (_t, h) => devListeners.push(h),
    removeEventListener: (_t, h) => { const i = devListeners.indexOf(h); if (i >= 0) devListeners.splice(i, 1); },
  };
  const notify = (k, bytes) => { for (const h of [...ch[k].listeners]) h({ target: { value: new DataView(Uint8Array.from(bytes).buffer) } }); };
  return { device, writes, notify };
}

function buttons(pressedBits) {
  let bitmap = 2 ** 32 - 1;
  for (const b of pressedBits) bitmap -= 2 ** b;
  const bytes = [0x23, 0x08];
  let v = bitmap;
  while (v >= 128) { bytes.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  bytes.push(v);
  return bytes;
}
const status = (locked) => [0xff, 0x05, 0x00, 0xea, 0x05, 0x02, 0x10, locked ? 1 : 0];
const memStore = () => { const m = new Map(); return { m, load: (k, fb) => (m.has(k) ? m.get(k) : fb), save: (k, v) => { m.set(k, structuredClone(v)); return true; } }; };

async function pairWithClock() {
  const clock = { t: 100000 };
  const store = memStore();
  const pair = new ZwiftClickPair({ now: () => clock.t, store });
  for (const u of pair.units) clearInterval(u.timer); // czas sterowany ręcznie
  return { pair, clock, store };
}

async function connectUnit(u, id) {
  const f = fakeClick(id);
  u.attach(f.device);
  await u.connect();
  return f;
}

test('Zwift Click v2: stan blokady lewej manetki (ff 05 00 ea 05 …)', () => {
  assert.deepEqual(parseZwiftMessage(Uint8Array.from(status(true))), { type: 'status', locked: true });
  assert.deepEqual(parseZwiftMessage(Uint8Array.from(status(false))), { type: 'status', locked: false });
  assert.equal(parseZwiftMessage(Uint8Array.from([0xff, 0x05, 0x00, 0xea, 0x05, 0x00])).locked, false);
  assert.equal(parseZwiftMessage(Uint8Array.from([0xff, 0x05, 0x01])).type, 'ignore');
});

test('Dwie manetki: blokada lewej → zostaje połączona, bez restartu ani rozłączenia; widać stan „zablokowana”', async () => {
  const { pair, clock } = await pairWithClock();
  const [a, b] = pair.units;
  const fa = await connectUnit(a, 'L');
  await connectUnit(b, 'P');
  const locks = [];
  a.addEventListener('locked', (e) => locks.push(e.detail));
  assert.equal(pair.connectedCount, 2);
  assert.deepEqual(fa.writes[0], ['rx', Array.from(RIDE_ON)]);
  clock.t += 61000;
  fa.notify('async', status(true));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(a.side, 'left');
  assert.equal(b.side, 'right');
  assert.equal(a.locked, true);
  assert.deepEqual(locks, [true]);
  assert.equal(a.renewing, false);
  assert.equal(fa.device.gatt.connected, true); // nadal połączona
  assert.ok(!fa.writes.some(([, d]) => d.length === 1)); // żadnego polecenia restartu
  assert.equal(a.displayName, 'Lewa manetka');
  assert.equal(b.displayName, 'Prawa manetka');
  // Po odblokowaniu (np. w aplikacji Zwift) przyciski znów dochodzą – stan wraca do normalnego.
  fa.notify('async', buttons([8]));
  assert.equal(a.locked, false);
  assert.deepEqual(locks, [true, false]);
});

test('Lewa manetka: nigdy nie rozłączana ani restartowana – także po wielu minutach i blokadach', async () => {
  const { pair, clock, store } = await pairWithClock();
  const [a, b] = pair.units;
  const fa = await connectUnit(a, 'L');
  await connectUnit(b, 'P');
  a.setSide('left');
  a.keepAliveOk = false; // nawet gdyby aplikacja uznała, że zasypia
  store.save('click.renew', { L: true });
  for (let m = 0; m < 10; m++) {
    clock.t += 60000;
    if (m % 2) fa.notify('async', status(true));
    for (let i = 0; i < 5; i++) a.tick();
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fa.device.gatt.connected, true);
  assert.equal(a.renewing, false);
  assert.ok(!fa.writes.some(([, d]) => d.length === 1));
  a.renew(); // także wywołane wprost – nic nie robi
  assert.equal(fa.device.gatt.connected, true);
});

test('Manetki: podtrzymanie „RideOn” co 3 s', async () => {
  const { pair } = await pairWithClock();
  const f = await connectUnit(pair.units[0], 'P');
  const rideOns = () => f.writes.filter(([k, d]) => k === 'rx' && d.length === 6).length;
  assert.equal(rideOns(), 1);
  for (let i = 0; i < 9; i++) pair.units[0].tick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rideOns(), 4);
});

test('Prawa manetka: zasnęła mimo podtrzymania → zapamiętane, potem odnawianie co 50 s bez naciśnięć', async () => {
  const { pair, clock, store } = await pairWithClock();
  const u = pair.units[0];
  const f = await connectUnit(u, 'P1');
  clock.t += 60000;
  f.device.gatt.disconnect(); // sama zerwała łączność po 60 s bez naciśnięć
  assert.equal(u.keepAliveOk, false);
  assert.equal(store.load('click.renew', {}).P1, true);
  await new Promise((r) => setTimeout(r, 650)); // automatyczne ponowne połączenie
  assert.equal(u.state, 'on');
  clock.t += 51000;
  u.tick();
  assert.equal(u.renewing, true);
  assert.equal(f.device.gatt.connected, false); // odnawia: rozłącz i połącz
  // Ta sama manetka w kolejnej jeździe: od razu tryb odnawiania.
  const again = new ZwiftClick(1, { store, now: () => clock.t });
  clearInterval(again.timer);
  again.attach(fakeClick('P1').device);
  assert.equal(again.keepAliveOk, false);
});

test('Prawa manetka: gdy po odnowieniu nie wróci w 8 s – ostrzeżenie i koniec odnowień w tej jeździe', async () => {
  const { pair, clock } = await pairWithClock();
  const u = pair.units[0];
  const warnings = [];
  pair.addEventListener('warning', (e) => warnings.push(e.detail));
  const f = await connectUnit(u, 'P2');
  u.keepAliveOk = false;
  clock.t += 51000;
  f.device.offline = true; // po rozłączeniu już nie wraca (np. przejęta przez inne urządzenie)
  u.tick();
  assert.equal(u.renewing, true);
  clock.t += 9000;
  u.tick();
  assert.equal(u.renewing, false);
  assert.equal(u.noRenew, true);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /nie wróciła/);
  // Wróciła (np. po naciśnięciu przycisku) – ale odnowień już nie ma.
  f.device.offline = false;
  await u.connect();
  assert.equal(u.state, 'on');
  clock.t += 60000;
  u.tick();
  assert.equal(u.renewing, false);
  assert.equal(f.device.gatt.connected, true);
  u.disconnect();
});

test('Dwie manetki: ta sama zmiana od obu (lewa przekazuje prawą) liczy się raz, szybkie podwójne naciśnięcie dwa razy', async () => {
  const { pair, clock } = await pairWithClock();
  const shifts = [];
  pair.addEventListener('shift', (e) => shifts.push(e.detail));
  const [a, b] = pair.units;
  const fa = await connectUnit(a, 'L');
  const fb = await connectUnit(b, 'P');
  fb.notify('async', buttons([12])); // „+” na prawej
  clock.t += 40;
  fa.notify('async', buttons([12])); // to samo przez lewą
  clock.t += 60;
  fb.notify('async', buttons([]));
  fa.notify('async', buttons([]));
  assert.deepEqual(shifts, [1]);
  clock.t += 120; // drugie naciśnięcie 220 ms po pierwszym
  fb.notify('async', buttons([12]));
  clock.t += 30;
  fa.notify('async', buttons([12]));
  assert.deepEqual(shifts, [1, 1]);
  clock.t += 500;
  fa.notify('async', buttons([]));
  fb.notify('async', buttons([]));
  fa.notify('async', buttons([8])); // „−” na lewej
  assert.deepEqual(shifts, [1, 1, -1]);
  assert.equal(a.side, 'left'); // przycisk, który ma tylko lewa
});

test('Manetka: nie można drugi raz wybrać tej samej', async () => {
  const { pair } = await pairWithClock();
  const f = await connectUnit(pair.units[0], 'L');
  const had = Object.getOwnPropertyDescriptor(globalThis.navigator, 'bluetooth');
  Object.defineProperty(globalThis.navigator, 'bluetooth', { value: { requestDevice: async () => f.device }, configurable: true });
  try {
    await assert.rejects(pair.units[1].choose(), /już połączona/);
  } finally {
    if (had) Object.defineProperty(globalThis.navigator, 'bluetooth', had); else delete globalThis.navigator.bluetooth;
  }
});
