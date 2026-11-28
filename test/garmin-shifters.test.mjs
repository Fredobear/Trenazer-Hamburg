import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpeedMatch } from '../docs/js/sim/speedMatch.js';
import { DemoTrainer } from '../docs/js/sim/demo.js';
import { DEFAULT_PARAMS, steadySpeed } from '../docs/js/sim/physics.js';
import { RideSession } from '../docs/js/sim/session.js';
import { ZwiftClick, ZwiftClickPair, parseZwiftMessage, RIDE_ON, REBOOT } from '../docs/js/ble/zwiftClick.js';

// ---------- Zgodność prędkości z zegarkiem Garmin ----------
const PARAMS = { ...DEFAULT_PARAMS, riderMass: 75, bikeMass: 9, cda: 0.25 };

/** Jazda z mocą ~200 W po płaskim: trenażer demo z modelem oporu różnym od fizyki aplikacji. */
function ride(aeroFactor, minutes = 12) {
  const t = new DemoTrainer();
  t.mode = 'native';
  t.aeroFactor = aeroFactor;
  t.targetPower = 200;
  const base = { cw: PARAMS.rho * PARAMS.cda, crr: PARAMS.crr };
  t.setNative({ ratio: 3.49, grade: 0, riderKg: 75, bikeKg: 9, ...base });
  const sm = new SpeedMatch();
  let last = null;
  t.addEventListener('data', (e) => { last = e.detail; });
  for (let i = 0; i < minutes * 240; i++) {
    t.tick();
    if (sm.sample({ dt: 0.25, ok: true, trainerKmh: last.speedKmh, power: last.power, grade: 0, params: PARAMS })) {
      t.setNative({ cw: base.cw * sm.scale, crr: base.crr * sm.scale });
    }
  }
  return { sm, trainerKmh: last.speedKmh, appKmh: steadySpeed(200, 0, PARAMS) * 3.6 };
}

test('Zgodność z zegarkiem: trenażer z lżejszym oporem powietrza (0,6×) – opór dopasowany, prędkości równe', () => {
  const { sm, trainerKmh, appKmh } = ride(0.6);
  assert.ok(sm.scale > 1.35 && sm.scale < 1.65, `współczynnik ${sm.scale}`);
  assert.ok(Math.abs(trainerKmh - appKmh) / appKmh < 0.03, `trenażer ${trainerKmh} vs aplikacja ${appKmh}`);
});

test('Zgodność z zegarkiem: trenażer zgodny z fizyką – bez korekty', () => {
  const { sm } = ride(1, 6);
  assert.ok(Math.abs(sm.scale - 1) < 0.05, `współczynnik ${sm.scale}`);
});

test('Zgodność z zegarkiem: pomija podjazdy/przerwy (ok = false) i bardzo zmienną moc', () => {
  const sm = new SpeedMatch();
  for (let i = 0; i < 400; i++) sm.sample({ dt: 0.25, ok: i % 30 !== 0, trainerKmh: 45, power: 200, params: PARAMS });
  assert.equal(sm.scale, 1); // okno 10 s nigdy się nie zapełnia
  for (let i = 0; i < 400; i++) sm.sample({ dt: 0.25, ok: true, trainerKmh: 45, power: i % 8 < 4 ? 60 : 400, params: PARAMS });
  assert.equal(sm.scale, 1);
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
      connect: async () => { device.gatt.connected = true; return server; },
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

test('Dwie manetki: obie połączone osobno; blokada lewej → restart 0x18, druga rozpoznana jako prawa', async () => {
  const { pair, clock } = await pairWithClock();
  const [a, b] = pair.units;
  const fa = await connectUnit(a, 'L');
  await connectUnit(b, 'P');
  assert.equal(pair.connectedCount, 2);
  assert.deepEqual(fa.writes[0], ['rx', Array.from(RIDE_ON)]);
  clock.t += 61000;
  fa.notify('async', status(true));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(a.side, 'left');
  assert.equal(b.side, 'right');
  assert.equal(a.lockable, true);
  assert.equal(a.renewing, true); // trwa restart – na ekranie nadal „połączona”
  assert.deepEqual(fa.writes.at(-1), ['rx', Array.from(REBOOT)]);
  assert.equal(ZwiftClickPair.unitState(a), 'on');
  assert.equal(a.displayName, 'Lewa manetka');
  assert.equal(b.displayName, 'Prawa manetka');
});

test('Lewa manetka: planowy restart po 50 s, gdy nie naciskasz; czeka, gdy prawa właśnie się odnawia', async () => {
  const { pair, clock } = await pairWithClock();
  const [a, b] = pair.units;
  const fa = await connectUnit(a, 'L');
  await connectUnit(b, 'P');
  a.lockable = true;
  a.setSide('left');
  clock.t += 30000;
  a.tick();
  assert.ok(!fa.writes.some(([, d]) => d[0] === 0x18)); // za wcześnie
  clock.t += 21000;
  fa.notify('async', buttons([8])); // naciśnięcie „−” tuż przed – nie przerywaj
  fa.notify('async', buttons([]));
  a.tick();
  assert.ok(!fa.writes.some(([, d]) => d[0] === 0x18));
  clock.t += 2000;
  b.renewing = true; // prawa właśnie odnawia połączenie
  a.tick();
  assert.ok(!fa.writes.some(([, d]) => d[0] === 0x18));
  b.renewing = false;
  a.tick();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(fa.writes.at(-1), ['rx', [0x18]]);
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
