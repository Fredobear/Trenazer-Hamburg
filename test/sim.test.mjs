import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BikePhysics, DEFAULT_PARAMS, steadySpeed, resistance } from '../docs/js/sim/physics.js';
import { GEAR_RATIOS, GEAR_COUNT, DEFAULT_GEAR, clampGear, speedForCadence } from '../docs/js/sim/gears.js';
import { DemoTrainer } from '../docs/js/sim/demo.js';
import { TrainerControl, TRAINER_ASSUMED_MASS } from '../docs/js/sim/trainerControl.js';
import { RideSession } from '../docs/js/sim/session.js';
import { Route } from '../docs/js/sim/route.js';
import { parseGpx, routeFromPoints, splitLaps, detectCorners, cornerSpeed } from '../docs/js/sim/routeMath.js';

const P = { ...DEFAULT_PARAMS, riderMass: 75, bikeMass: 9, cda: 0.25 };

test('Fizyka: 200 W na płaskim w pozycji czasowej ≈ 37 km/h', () => {
  const v = steadySpeed(200, 0, P) * 3.6;
  assert.ok(v > 35.5 && v < 38.5, `v = ${v}`);
});

test('Fizyka: symulacja dochodzi do prędkości ustalonej', () => {
  const b = new BikePhysics(P);
  for (let i = 0; i < 1200; i++) b.step(200, 0, 0.25);
  assert.ok(Math.abs(b.v - steadySpeed(200, 0, P)) < 0.05);
});

test('Fizyka: zjazd rusza z miejsca bez mocy, podjazd bez mocy stoi', () => {
  const down = new BikePhysics(P);
  down.step(0, -0.05, 5);
  assert.ok(down.v > 2, `zjazd v=${down.v}`);
  const up = new BikePhysics(P);
  up.step(0, 0.05, 5);
  assert.equal(up.v, 0);
});

test('Fizyka: ograniczenie prędkości przed nawrotem hamuje', () => {
  const b = new BikePhysics(P);
  b.v = 12;
  b.step(250, 0, 2, 5);
  assert.ok(b.v <= 12 - 5 && b.v >= 5);
});

test('Biegi: 24 przełożenia jak w Zwift (0,75 … 5,49), bieg 12 = 2,40', () => {
  assert.equal(GEAR_COUNT, 24);
  assert.equal(GEAR_RATIOS[0], 0.75);
  assert.equal(GEAR_RATIOS[DEFAULT_GEAR], 2.4);
  assert.equal(GEAR_RATIOS[23], 5.49);
  assert.equal(clampGear(99), 23);
  assert.equal(clampGear(-3), 0);
  assert.equal(clampGear('x'), 0);
  for (let i = 1; i < GEAR_COUNT; i++) assert.ok(GEAR_RATIOS[i] > GEAR_RATIOS[i - 1]);
  assert.ok(Math.abs(speedForCadence(90, 3.0) * 3.6 - 34.1) < 0.2);
});

test('Sterowanie trenażerem: kalibracja przełożenia i parametry przy k = 1', () => {
  const c = new TrainerControl();
  for (let i = 0; i < 100; i++) c.observe(90, speedForCadence(90, 3.0) * 3.6);
  assert.ok(Math.abs(c.rpEff - 3.0) < 0.01);
  const p = c.compute({ grade: 0, gearRatio: 3.0, params: P });
  assert.ok(Math.abs(p.k - 1) < 0.01);
  assert.ok(Math.abs(p.cw - P.rho * P.cda) < 0.011); // Cw jak ANT+ FE-C: siła = ½·Cw·v²
  assert.ok(Math.abs(p.grade - 100 * (84 / TRAINER_ASSUMED_MASS) * P.crr) < 0.02);
});

test('Sterowanie trenażerem: cięższy bieg = większy opór, moc zgodna z modelem', () => {
  const c = new TrainerControl();
  for (let i = 0; i < 100; i++) c.observe(90, speedForCadence(90, 3.0) * 3.6);
  const hard = c.compute({ grade: 0.03, gearRatio: 4.0, params: P });
  const easy = c.compute({ grade: 0.03, gearRatio: 2.0, params: P });
  assert.ok(hard.cw > easy.cw && hard.grade > easy.grade);
  // Moc na trenażerze (przy jego prędkości) = moc w świecie wirtualnym (przy prędkości ×k).
  const vt = speedForCadence(90, 3.0);
  const pTrainer = (TRAINER_ASSUMED_MASS * 9.80665 * Math.sin(Math.atan(hard.grade / 100)) + 0.5 * hard.cw * vt * vt) * vt;
  const vv = vt * hard.k;
  const pVirtual = resistance(vv, 0.03, P) * vv;
  assert.ok(Math.abs(pTrainer - pVirtual) / pVirtual < 0.03, `${pTrainer} vs ${pVirtual}`);
});

test('Sesja: średnie, NP przy stałej mocy, międzyczas pętli', () => {
  const s = new RideSession();
  s.start();
  for (let i = 0; i < 400; i++) s.update({ dt: 0.25, power: 200, hr: 140, cadence: 90, speed: 10 });
  assert.equal(Math.round(s.avgPower), 200);
  assert.equal(Math.round(s.np), 200);
  assert.equal(Math.round(s.avgHr), 140);
  assert.equal(Math.round(s.avgSpeed * 3.6), 36);
  assert.equal(Math.round(s.distance), 1000);
  s.markLap();
  assert.equal(s.laps.length, 1);
  assert.equal(Math.round(s.laps[0].time), 100);
  s.pause();
  s.update({ dt: 10, power: 300, speed: 10 });
  assert.equal(Math.round(s.distance), 1000);
  const copy = RideSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
  assert.equal(Math.round(copy.avgPower), 200);
});

test('Trasa IRONMAN Hamburg (oficjalny GPX): 2 × 88,5 km, podjazd do Altony, agrafka', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../docs/route/hamburg.json', import.meta.url), 'utf8'));
  const r = new Route(data);
  assert.equal(r.laps, 2);
  assert.ok(Math.abs(r.lapLength - 88524) < 30, `lap ${r.lapLength}`);
  assert.ok(Math.abs(r.total - 177048) < 60, `total ${r.total}`);
  assert.equal(data.track, undefined); // publikujemy sam profil, bez współrzędnych
  assert.equal(r.lapIndex(r.lapLength + 10), 1);
  assert.ok(Math.abs(r.eleAt(10) - r.eleAt(r.lapLength + 10)) < 0.01);
  for (let d = 0; d < r.total; d += 100) assert.ok(Math.abs(r.gradeAt(d)) <= 0.15);
  const climb = r.nextClimb(3500);
  assert.ok(climb && climb.in < 1500 && climb.grade > 0.025, JSON.stringify(climb));
  // Ostre zakręty: kilkadziesiąt na pętlę, najwolniejszy to agrafka przy ~87,5 km.
  assert.ok(r.slow.length >= 15 && r.slow.length <= 40, `zakrętów ${r.slow.length}`);
  const hairpin = r.slow.reduce((a, b) => (b.vmax < a.vmax ? b : a));
  assert.ok(Math.abs(hairpin.d - 87480) < 150 && hairpin.vmax <= 20 && hairpin.deg >= 150, JSON.stringify(hairpin));
  assert.ok(r.speedCap(hairpin.d) <= hairpin.vmax / 3.6 + 0.01, `cap ${r.speedCap(hairpin.d)}`);
  assert.ok(r.speedCap(hairpin.d - 100) > r.speedCap(hairpin.d));
  assert.equal(r.speedCap(45000), Infinity); // długa prosta bez zakrętów
  const next = r.nextSlow(2300);
  assert.ok(next && Math.abs(next.dist - 200) < 30 && next.vmax < 35, JSON.stringify(next));
  assert.equal(r.nextSlow(r.lapLength + 2300).d, next.d); // druga pętla – te same zakręty
});

test('Zakręty: kąt → bezpieczna prędkość, wykrycie na śladzie', () => {
  assert.ok(Math.abs(cornerSpeed(90) - 29.7) < 0.5);
  assert.ok(cornerSpeed(180) < 17 && cornerSpeed(120) < 25 && cornerSpeed(60) > 40);
  const N = 1 / 111195; // stopień szerokości na metr
  const E = N / Math.cos((53.5 * Math.PI) / 180);
  const at = (n, e) => ({ lat: 53.5 + n * N, lon: 10 + e * E });
  // 500 m na północ, potem 500 m na wschód: jeden zakręt 90° → ~30 km/h
  const right = [at(0, 0), at(250, 0), at(500, 0), at(500, 250), at(500, 500)];
  const c1 = detectCorners(right);
  assert.equal(c1.length, 1);
  assert.ok(Math.abs(c1[0].d - 500) < 15 && Math.abs(c1[0].vmax - 30) <= 2, JSON.stringify(c1));
  // Nawrót: 500 m na północ, 12 m w bok i z powrotem → ~16–18 km/h
  const uturn = [at(0, 0), at(500, 0), at(500, 12), at(0, 12)];
  const c2 = detectCorners(uturn);
  assert.equal(c2.length, 1);
  assert.ok(c2[0].vmax <= 18 && c2[0].deg >= 160, JSON.stringify(c2));
  // Łagodny łuk 90° o promieniu 200 m – bez hamowania
  const arc = [];
  for (let i = 0; i <= 60; i++) { const a = (i / 60) * (Math.PI / 2); arc.push(at(200 * Math.sin(a), 200 - 200 * Math.cos(a))); }
  assert.deepEqual(detectCorners([at(-300, 0), ...arc, at(200, 500)]), []);
});

test('Zakręty: przy końcu pętli widać zakręt z początku następnej, na mecie już nie', () => {
  const r = new Route({ laps: 2, step: 25, ele: new Array(41).fill(5), slow: [{ d: 100, vmax: 20, deg: 100 }] });
  assert.equal(r.lapLength, 1000);
  assert.equal(Math.round(r.nextSlow(800).dist), 300);
  assert.ok(r.speedCap(980) < Infinity);
  assert.equal(r.nextSlow(1800), null); // ostatnia pętla: za metą nie ma zakrętu
  assert.equal(r.speedCap(1960), Infinity);
});

test('GPX: wczytanie pliku z wysokościami', () => {
  let pts = '';
  // ~11,1 m między punktami: 0,3 m w górę na punkt ≈ 2,7% przez pierwszą połowę, potem zjazd.
  for (let i = 0; i <= 200; i++) pts += `<trkpt lat="${53.5 + i * 0.0001}" lon="10.0"><ele>${(i < 100 ? i * 0.3 : 30 - (i - 100) * 0.2).toFixed(2)}</ele></trkpt>`;
  const xml = `<?xml version="1.0"?><gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`;
  const parsed = parseGpx(xml);
  assert.equal(parsed.length, 201);
  const route = routeFromPoints(parsed, { name: 'Test', laps: 2 });
  const r = new Route(route);
  assert.equal(r.laps, 2);
  assert.ok(r.lapLength > 2200 && r.lapLength < 2250);
  assert.ok(r.gradeAt(500) > 0.02);
  assert.throws(() => routeFromPoints([{ lat: 1, lon: 1, ele: NaN }]));
});

test('GPX z dwiema identycznymi pętlami: wykrycie i podział', () => {
  // Pętla ~1,6 km po kwadracie, zapisana dwa razy w jednym śladzie.
  const loop = [];
  for (let i = 0; i < 40; i++) loop.push({ lat: 53.5 + (i < 10 ? i : i < 20 ? 10 : i < 30 ? 30 - i : 0) * 0.0004, lon: 10 + (i < 10 ? 0 : i < 20 ? i - 10 : i < 30 ? 10 : 40 - i) * 0.0006, ele: 5 + (i % 20) * 0.2 });
  const twice = [...loop, ...loop, loop[0]];
  const s = splitLaps(twice);
  assert.equal(s.laps, 2);
  assert.ok(s.lapPoints.length >= 40 && s.lapPoints.length <= 42);
  const route = routeFromPoints(twice, { laps: 1 });
  assert.equal(route.laps, 2); // wykryte automatycznie, mimo laps: 1
  assert.equal(splitLaps(loop.slice(0, 25)).laps, 1); // ślad bez powtórzeń
});

const OFFICIAL = new URL('../tools/source/IMHH26_Bike_v0.2_2Runden.gpx', import.meta.url);
test('Oficjalny GPX (jeśli jest lokalnie): wykrycie 2 pętli', { skip: !fs.existsSync(OFFICIAL) }, () => {
  const s = splitLaps(parseGpx(fs.readFileSync(OFFICIAL, 'utf8')));
  assert.equal(s.laps, 2);
});

test('Demo z natywnymi biegami: cięższy bieg = większa moc przy tej samej kadencji, potem niższa kadencja', () => {
  const d = new DemoTrainer();
  d.mode = 'native';
  d.cadence = 90;
  d.setNative({ ratio: 2.4, grade: 0 });
  const easy = d.load().need;
  d.setNative({ ratio: 4.24 });
  const hard = d.load().need;
  assert.ok(hard > 2.5 * easy, `${easy} → ${hard}`);
  assert.equal(d.ackRatio, 4.24);
  for (let i = 0; i < 200; i++) d.tick();
  assert.ok(d.cadence < 90, `kadencja ${d.cadence}`);
  assert.ok(Math.abs(d.load().need - d.targetPower) < 25);
});
