import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BikePhysics, DEFAULT_PARAMS, steadySpeed, resistance } from '../docs/js/sim/physics.js';
import { GEAR_RATIOS, GEAR_COUNT, speedForCadence } from '../docs/js/sim/gears.js';
import { TrainerControl, TRAINER_ASSUMED_MASS } from '../docs/js/sim/trainerControl.js';
import { RideSession } from '../docs/js/sim/session.js';
import { Route } from '../docs/js/sim/route.js';
import { parseGpx, routeFromPoints, splitLaps } from '../docs/js/sim/routeMath.js';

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

test('Biegi: 24 przełożenia od 1,0 do 4,8, rosnące', () => {
  assert.equal(GEAR_RATIOS.length, GEAR_COUNT);
  assert.ok(Math.abs(GEAR_RATIOS[0] - 1.0) < 1e-9 && Math.abs(GEAR_RATIOS[23] - 4.8) < 1e-9);
  for (let i = 1; i < GEAR_COUNT; i++) assert.ok(GEAR_RATIOS[i] > GEAR_RATIOS[i - 1]);
  assert.ok(Math.abs(speedForCadence(90, 3.0) * 3.6 - 34.1) < 0.2);
});

test('Sterowanie trenażerem: kalibracja przełożenia i parametry przy k = 1', () => {
  const c = new TrainerControl();
  for (let i = 0; i < 100; i++) c.observe(90, speedForCadence(90, 3.0) * 3.6);
  assert.ok(Math.abs(c.rpEff - 3.0) < 0.01);
  const p = c.compute({ grade: 0, gearRatio: 3.0, params: P });
  assert.ok(Math.abs(p.k - 1) < 0.01);
  assert.ok(Math.abs(p.cw - 0.5 * P.rho * P.cda) < 0.011);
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
  const pTrainer = (TRAINER_ASSUMED_MASS * 9.80665 * Math.sin(Math.atan(hard.grade / 100)) + hard.cw * vt * vt) * vt;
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
  const turn = r.slow[0].d;
  assert.ok(r.speedCap(turn) <= 18 / 3.6 + 0.01, `cap ${r.speedCap(turn)}`);
  assert.ok(r.speedCap(turn - 100) > r.speedCap(turn));
  assert.equal(r.speedCap(turn - 1000), Infinity);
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
