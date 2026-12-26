import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RideRecorder, MeanMax, distances, heartDrift, splits, MAX_POINTS } from '../docs/js/sim/recorder.js';
import { RideStore, bestOf, previousSimilar, MAX_SERIES } from '../docs/js/rides.js';
import { Route } from '../docs/js/sim/route.js';
import { encodeLine, decodeLine, trackShape, cumulative } from '../docs/js/sim/routeMath.js';
import {
  analyze, loadSeries, fitHr, hrAt, hrModel, hrMaxOf, trackFtp, outcome, dayForm, recommend, aerobicTrend, weeks, ftpEvidence,
} from '../docs/js/sim/fitness.js';
import { Coach, COACH_MIN, COACH_MAX, heartDriftAllowance } from '../docs/js/sim/coach.js';
import { project, fitView, tilesFor, shapeThumb } from '../docs/js/ui/map.js';
import { axisStep, zonesHtml } from '../docs/js/ui/charts.js';
import { rideTime, DEFAULT_PARAMS } from '../docs/js/sim/physics.js';
import { titleOf } from '../docs/js/ui/text.js';
import { fmt } from '../docs/js/ui/format.js';
import { getWorkout, WorkoutRun, ZONES } from '../docs/js/sim/workouts.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-26T18:00:00');
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≠ ${b} ±${tol}`);

// ---------- Nagrywanie przebiegu ----------
function ride(rec, secs, f, { dt = 0.25, d0 = 0 } = {}) {
  let d = d0;
  for (let t = 0; t < secs - 1e-9; t += dt) {
    const x = f(t);
    d += (x.speed ?? 8) * dt;
    rec.add({ dt, power: x.p, hr: x.h ?? 0, cadence: x.c ?? 90, distance: d, speed: x.speed ?? 8, target: x.w ?? 0 });
  }
  return d;
}

test('Przebieg: równe odcinki czasu, łączenie przy długiej jeździe, dystans się zgadza', () => {
  const r = new RideRecorder({ ftp: 200 });
  const d = ride(r, 5400, () => ({ p: 200, h: 150 }));
  const s = r.series(d);
  assert.equal(s.step, 10); // 90 min to za dużo punktów co 5 s
  assert.ok(s.p.length < MAX_POINTS);
  near(s.p.length * s.step, 5400, 10, 'czas');
  near(distances(s).at(-1), 43200, 5, 'dystans');
  assert.ok(s.p.every((x) => x === 200) && s.h.every((x) => x === 150) && s.c.every((x) => x === 90));
  assert.equal(s.w, undefined);
  assert.ok(JSON.stringify(s).length < 12000, `${JSON.stringify(s).length} znaków`);
});

test('Przebieg: najlepsze moce z okna ruchomego, pauza przerywa okno', () => {
  const r = new RideRecorder({ ftp: 200 });
  ride(r, 3000, (t) => ({ p: t >= 600 && t < 1800 ? 250 : 150 }));
  const b = r.summary().best;
  near(b[1200], 250, 2, '20 min');
  near(b[300], 250, 1, '5 min');
  near(b[60], 250, 1, '1 min');
  assert.equal(b[3600], undefined); // jazda krótsza niż godzina
  const m = new MeanMax(60);
  m.add(300, 40);
  m.clear(); // pauza
  m.add(300, 40);
  assert.equal(m.best, 0);
  m.add(300, 20);
  assert.equal(m.best, 300);
});

test('Przebieg: strefy mocy, punkty moc–tętno, zapis i wznowienie w trakcie', () => {
  const r = new RideRecorder({ ftp: 200, workout: true });
  const f = () => ({ p: 140, h: 138, w: 140 });
  const d = ride(r, 1200, f);
  const copy = RideRecorder.fromJSON(JSON.parse(JSON.stringify(r)));
  const d2 = ride(copy, 1200, f, { d0: d });
  const s = copy.summary();
  near(s.zones[1], 2400, 3, 'Z2');
  assert.equal(s.zones.reduce((a, b) => a + b, 0) - s.zones[1], 0);
  assert.ok(s.hrp.length >= 10, `${s.hrp.length}`);
  assert.deepEqual(s.hrp[0], [140, 138]);
  near(s.best[1200], 140, 1);
  const series = copy.series(d2);
  near(series.p.length * series.step, 2400, 6);
  assert.equal(series.w.length, series.p.length);
  assert.ok(series.w.every((x) => x === 140));
  // Interwały (zmiany mocy) nie dają punktów „równej” jazdy.
  const v = new RideRecorder({ ftp: 200 });
  ride(v, 1800, (t) => ({ p: Math.floor(t / 60) % 2 ? 230 : 100, h: 150 }));
  assert.equal(v.summary().hrp.length, 0);
});

test('Dryf tętna i odcinki co 5 km', () => {
  const r = new RideRecorder({ ftp: 200 });
  const d = ride(r, 4800, (t) => ({ p: 160, h: 140 + (t / 4800) * 12, speed: 10 }));
  const s = r.series(d);
  const drift = heartDrift(s);
  assert.ok(drift > 2 && drift < 5, `${drift}`);
  const sp = splits(s, 5000);
  assert.equal(sp.length, 10); // 9 pełnych i końcówka 3 km
  near(sp[0].time, 500, 1);
  near(sp[0].speed * 3.6, 36, 0.1);
  near(sp[0].power, 160, 1);
  near(sp.at(-1).to - sp.at(-1).from, 3000, 60);
  const short = new RideRecorder();
  assert.equal(heartDrift(short.series(ride(short, 900, () => ({ p: 160, h: 140 })))), null);
});

// ---------- Magazyn jazd ----------
function memory(limit = Infinity) {
  const m = new Map();
  return {
    m,
    load: (k, f) => (m.has(k) ? JSON.parse(m.get(k)) : f),
    save: (k, v) => {
      const s = JSON.stringify(v);
      let size = s.length;
      for (const [kk, x] of m) if (kk !== k) size += x.length;
      if (size > limit) return false;
      m.set(k, s);
      return true;
    },
    remove: (k) => m.delete(k),
  };
}

test('Jazdy: historia z poprzedniej wersji dostaje id, zapis, ocena, usuwanie', () => {
  const store = memory();
  store.save('history', [{ date: '2026-12-02T10:00:00Z', distance: 1000 }, { date: '2026-12-01T10:00:00Z', distance: 2000 }, { date: '2026-12-01T10:00:00Z', distance: 3000 }]);
  const s = new RideStore(store);
  const ids = s.list().map((e) => e.id);
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(new RideStore(store).list().map((e) => e.id), ids); // id są trwałe
  const e = s.add({ date: '2026-12-03T10:00:00Z', distance: 5000 }, { step: 5, p: [1, 2] });
  assert.equal(s.list()[0].id, e.id);
  assert.deepEqual(s.series(e.id).p, [1, 2]);
  s.update(e.id, { rpe: 2 });
  assert.equal(new RideStore(store).get(e.id).rpe, 2);
  assert.equal(s.remove(e.id), true);
  assert.equal(s.series(e.id), null);
  assert.equal(s.list().length, 3);
});

test('Jazdy: mało miejsca – znikają przebiegi najstarszych, jazdy zostają', () => {
  const s = new RideStore(memory(9000));
  const series = { step: 5, p: new Array(400).fill(200) };
  for (let i = 0; i < 12; i++) s.add({ date: new Date(NOW + i * DAY).toISOString(), distance: i }, series);
  assert.equal(s.list().length, 12);
  assert.ok(s.series(s.list()[0].id), 'najnowsza ma przebieg');
  assert.equal(s.series(s.list().at(-1).id), null);
  assert.equal(s.full, false);
  const tiny = new RideStore(memory(200));
  tiny.add({ date: new Date(NOW).toISOString(), distance: 1, route: 'x'.repeat(300) }, series);
  assert.equal(tiny.full, true); // aplikacja ostrzega, że jazda nie zapisze się na stałe
  const big = new RideStore(memory());
  for (let i = 0; i < MAX_SERIES + 5; i++) big.add({ date: new Date(NOW).toISOString() }, { step: 5, p: [1] });
  assert.equal(big.list().filter((x) => x.s).length, MAX_SERIES);
});

test('Rekordy i poprzednia podobna jazda', () => {
  const rides = [
    { id: 'c', date: '2026-12-20', routeId: 'hamburg', distance: 31000, best: { 60: 300, 1200: 220 } },
    { id: 'b', date: '2026-12-10', routeId: 'hamburg', distance: 30000, best: { 60: 310 } },
    { id: 'a', date: '2026-12-05', routeId: 'hamburg', distance: 88000, best: { 60: 500 }, demo: true },
  ];
  assert.deepEqual(bestOf(rides, 'c'), { 60: 310 });
  assert.equal(previousSimilar(rides, rides[0]).id, 'b');
  assert.equal(previousSimilar(rides, rides[1]), null);
});

// ---------- Kształt trasy ----------
test('Kształt trasy: kodowanie bez strat (1 m), miejsce na mapie, przewyższenie do dowolnego punktu', () => {
  const pts = [{ lat: 53.55, lon: 10 }, { lat: 53.5512, lon: 10.0031 }, { lat: 53.5401, lon: 9.9811 }, { lat: -33.8568, lon: 151.2153 }];
  decodeLine(encodeLine(pts)).forEach((p, i) => { near(p.lat, pts[i].lat, 1e-5); near(p.lon, pts[i].lon, 1e-5); });
  const line = Array.from({ length: 500 }, (_, i) => ({ lat: 53.5 + i * 0.001, lon: 10 }));
  const sh = trackShape(line);
  near(cumulative(decodeLine(sh.line)).at(-1), cumulative(line).at(-1), 5);
  const data = JSON.parse(fs.readFileSync(new URL('../docs/route/hamburg.json', import.meta.url), 'utf8'));
  const r = new Route(data);
  assert.ok(r.shape.length > 800 && r.shape.length <= 1300);
  near(cumulative(r.shape).at(-1), r.lapLength, 0.01 * r.lapLength, 'długość linii');
  const a = r.posAt(0), b = r.posAt(r.lapLength + 1);
  near(a.lat, b.lat, 0.001); // druga pętla zaczyna się tam, gdzie pierwsza
  near(r.climbedTo(r.total).up, r.totalGain, 2);
  near(r.climbedTo(r.lapLength + 10000).up, r.stats.gain + r.climbedTo(10000).up, 1);
  assert.equal(r.climbedTo(0).up, 0);
  assert.equal(new Route({ step: 25, ele: [1, 2, 3] }).posAt(10), null);
});

// ---------- Mapa i wykresy ----------
test('Mapa: odwzorowanie jak w kafelkach OSM, cała trasa w polu, ostre kafelki bez zbędnych', () => {
  // Hamburg Hbf w powiększeniu 12: kafelek 2161/1323 (wzór z dokumentacji OSM).
  const q = project({ lat: 53.5526, lon: 10.0067 });
  assert.equal(Math.floor((q.x / 256) * 4096), 2161);
  assert.equal(Math.floor((q.y / 256) * 4096), 1323);
  const r = new Route(JSON.parse(fs.readFileSync(new URL('../docs/route/hamburg.json', import.meta.url), 'utf8')));
  for (const [w, h] of [[390, 380], [844, 390], [360, 200], [1200, 480]]) {
    const pad = { t: 40, r: 30, b: 90, l: 30 };
    const v = fitView(r.shape, w, h, pad);
    for (const p of r.shape) {
      const m = project(p);
      const x = m.x * v.scale + v.ox, y = m.y * v.scale + v.oy;
      assert.ok(x >= pad.l - 1 && x <= w - pad.r + 1 && y >= pad.t - 1 && y <= h - pad.b + 1, `${w}×${h}: ${x},${y}`);
    }
    const tiles = tilesFor(v, w, h);
    assert.ok(tiles.length >= 4 && tiles.length <= 60, `${tiles.length} kafelków`);
    assert.ok(tiles[0].size > 128 - 1e-6 && tiles[0].size <= 256 + 1e-6, `${tiles[0].size}`);
    assert.ok(tiles.every((t) => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.url)));
    // Kafelki zakrywają całe pole.
    assert.ok(Math.min(...tiles.map((t) => t.left)) <= 0 && Math.max(...tiles.map((t) => t.left + t.size)) >= w);
    assert.ok(Math.min(...tiles.map((t) => t.top)) <= 0 && Math.max(...tiles.map((t) => t.top + t.size)) >= h);
  }
  assert.match(shapeThumb(r, { done: 100000 }), /t-done/);
  assert.equal(shapeThumb(new Route({ step: 25, ele: [1, 2] })), '');
});

test('Wykresy i teksty: podziałka, strefy, nazwy tras, zero bez minusa, prognoza czasu', () => {
  assert.equal(axisStep(31700, [1000, 2000, 5000, 10000, 20000], 5), 10000);
  assert.equal(axisStep(12000, [1000, 2000, 5000, 10000], 5), 5000);
  assert.equal((zonesHtml([60, 120, 0, 0, 0, 0], ZONES).match(/class="zone( none)?"/g) || []).length, 6);
  assert.equal(zonesHtml([0, 0, 0, 0, 0, 0], ZONES), '');
  assert.equal(titleOf('IRONMAN Hamburg 2026 – trasa rowerowa'), 'IRONMAN Hamburg 2026');
  assert.equal(titleOf('Kraków – Zakopane'), 'Kraków – Zakopane');
  assert.equal(fmt(-0.2), '0');
  assert.equal(fmt(-0), '0');
  assert.equal(fmt(-3), '−3');
  const r = new Route(JSON.parse(fs.readFileSync(new URL('../docs/route/hamburg.json', import.meta.url), 'utf8')));
  const h = rideTime(r, 157, { ...DEFAULT_PARAMS, riderMass: 93, bikeMass: 9 }) / 3600;
  assert.ok(h > 5.2 && h < 5.7, `${h}`); // jazda z 28.11: 157 W → ok. 32 km/h
});

// ---------- Analiza formy ----------
let seq = 0;
const roadRide = (daysAgo, o = {}) => ({
  id: `r${seq++}`, date: new Date(NOW - daysAgo * DAY).toISOString(), route: 'IRONMAN Hamburg', routeId: 'hamburg',
  distance: 31000, movingTime: 3600, avgPower: 150, np: 152, avgHr: 144, hrMax: 172, ...o,
});
const workoutRide = (daysAgo, id, o = {}) => {
  const w = getWorkout(id);
  const ftp = o.ftp ?? 200;
  const key = w.steps.filter((s) => s.kind === 'work' && s.from >= 0.84).reduce((s, x) => s + x.dur, 0);
  return {
    id: `w${seq++}`, date: new Date(NOW - daysAgo * DAY).toISOString(), kind: 'workout', workoutId: id, route: w.name, ftp,
    movingTime: w.total, elapsed: w.total, avgPower: w.if * ftp * 0.95, np: w.if * ftp, tss: w.tss, avgHr: 145, hrMax: 178,
    ...(key ? { key: { plan: key, done: key, level: 1, comp: 1 } } : {}), hrp: [], ...o,
  };
};

test('Obciążenie: regularny trening daje równowagę, blok – zmęczenie, odpoczynek – świeżość', () => {
  const daily = Array.from({ length: 60 }, (_, i) => roadRide(60 - i, { tss: 50 }));
  const s = loadSeries(daily, { ftp: 200, now: NOW });
  near(s.fit, 50, 1);
  near(s.form, 0, 2);
  assert.equal(s.days.length, 61);
  // Nowy użytkownik: trzy jazdy w pierwszym tygodniu to nie przetrenowanie.
  const start = [roadRide(6, { tss: 60 }), roadRide(4, { tss: 60 }), roadRide(1, { tss: 60 })];
  const fs1 = dayForm({ rides: start, load: loadSeries(start, { ftp: 200, now: NOW }), ftp: 200, now: NOW });
  assert.ok(['ready', 'fresh', 'tired'].includes(fs1.key), fs1.key);
  assert.ok(fs1.factor >= 0.97, `${fs1.factor}`);
  // Ciężki tydzień po spokojnym miesiącu.
  const base = Array.from({ length: 12 }, (_, i) => roadRide(45 - i * 3, { tss: 40 }));
  const block = [...base, ...[6, 5, 4, 3, 2, 1].map((d) => roadRide(d, { tss: 140 }))];
  const f2 = dayForm({ rides: block, load: loadSeries(block, { ftp: 200, now: NOW }), ftp: 200, now: NOW });
  assert.equal(f2.key, 'spent');
  assert.ok(f2.factor <= 0.94);
  // Tydzień lżej po regularnym treningu.
  const taper = [...Array.from({ length: 40 }, (_, i) => roadRide(47 - i, { tss: 60 })), roadRide(3, { tss: 25 })];
  const f3 = dayForm({ rides: taper, load: loadSeries(taper, { ftp: 200, now: NOW }), ftp: 200, now: NOW });
  assert.equal(f3.key, 'fresh');
  assert.ok(f3.factor > 1 && f3.factor <= 1.04);
  // Przerwa i samopoczucie.
  const gap = [roadRide(30, {}), roadRide(25, {})];
  const f4 = dayForm({ rides: gap, load: loadSeries(gap, { ftp: 200, now: NOW }), ftp: 200, now: NOW });
  assert.equal(f4.key, 'break');
  assert.equal(f4.factor, 0.92);
  const f5 = dayForm({ rides: taper, load: loadSeries(taper, { ftp: 200, now: NOW }), ftp: 200, feel: 'tired', now: NOW });
  assert.ok(f5.factor < f3.factor);
  assert.equal(dayForm({ rides: [], load: null, ftp: 200, now: NOW }).factor, 1);
});

test('Tętno przy danej mocy: dopasowanie, jazda ciągle z tą samą mocą, za mało danych', () => {
  const pts = [0.55, 0.65, 0.75, 0.85, 0.95].map((f) => ({ f, h: 70 + 100 * f, w: 1 }));
  const m = fitHr(pts);
  near(hrAt(m, 0.75), 145, 1);
  near(m.B, 97, 5);
  // Same jazdy na 75% FTP: nachylenie typowe, poziom z danych.
  const one = fitHr([{ f: 0.75, h: 150, w: 3 }, { f: 0.76, h: 151, w: 3 }]);
  near(one.B, 95, 3);
  near(hrAt(one, 0.75), 150, 1);
  assert.equal(hrModel([roadRide(1)], { ftp: 200, now: NOW }), null);
  assert.equal(hrModel([roadRide(1), roadRide(3)], { ftp: 200, now: NOW }).rides, 2);
  assert.equal(hrMaxOf([roadRide(1, { hrMax: 209 }), roadRide(2, { hrMax: 181 }), roadRide(3, { hrMax: 178 })]), 181); // skok pasa pominięty
});

test('FTP: dowód mocy podnosi od razu, spokojne jazdy nic nie zmieniają', () => {
  assert.equal(trackFtp([roadRide(5), roadRide(3), roadRide(1)], { ftp: 200, now: NOW }).ftp, 200);
  const r = trackFtp([roadRide(3, { best: { 300: 250, 1200: 224 } })], { ftp: 200, now: NOW });
  assert.equal(r.ftp, 213); // 95% z 224 W
  assert.equal(r.changes.length, 1);
  assert.match(r.changes[0].why, /20 minut/);
  // Ogromny skok (np. źle skalibrowany trenażer) – najwyżej +8% na jazdę.
  assert.equal(trackFtp([roadRide(3, { best: { 1200: 400 } })], { ftp: 200, now: NOW }).ftp, 216);
  // Stara jazda bez najlepszych mocy: godzina z NP 230 W przy FTP 200.
  near(trackFtp([roadRide(3, { np: 230, avgPower: 226 })], { ftp: 200, now: NOW }).ftp, 216, 1);
  // Jazdy sprzed ustawienia FTP już są w nim uwzględnione.
  assert.equal(trackFtp([roadRide(3, { best: { 1200: 260 } })], { ftp: 200, at: NOW - DAY, now: NOW }).ftp, 200);
  assert.equal(ftpEvidence(roadRide(1, { movingTime: 1200 })), null);
});

test('FTP: udane treningi podnoszą powoli, nieudane obniżają, ocena się liczy', () => {
  assert.equal(outcome(workoutRide(1, 'ftp-4x10')), 'ok');
  assert.equal(outcome(workoutRide(1, 'ftp-4x10', { rpe: 1 })), 'easy');
  assert.equal(outcome(workoutRide(1, 'ftp-4x10', { rpe: 3 })), 'hard');
  assert.equal(outcome(workoutRide(1, 'ftp-4x10', { rpe: 4 })), 'fail');
  assert.equal(outcome(workoutRide(1, 'ftp-4x10', { key: { plan: 2400, done: 2400, level: 0.94, comp: 1 } })), 'over');
  assert.equal(outcome(workoutRide(1, 'ftp-4x10', { key: { plan: 2400, done: 1200, level: 1, comp: 1 } })), 'cut');
  assert.equal(outcome(workoutRide(1, 'z2-60')), null);
  assert.equal(outcome(workoutRide(1, 'ramp')), null);
  const run = (list) => trackFtp(list, { ftp: 200, now: NOW });
  const ok = run([20, 15, 10, 5].map((d) => workoutRide(d, 'ftp-4x10')));
  assert.ok(ok.ftp > 203 && ok.ftp <= 207, `${ok.ftp}`);
  const easyWeek = run([6, 5, 4, 3, 2, 1].map((d) => workoutRide(d, 'ftp-4x10', { rpe: 1 })));
  assert.ok(easyWeek.ftp <= 209, `limit +4% na tydzień: ${easyWeek.ftp}`);
  const bad = run([8, 5, 2].map((d) => workoutRide(d, 'ftp-4x10', { rpe: 4 })));
  assert.ok(bad.ftp >= 186 && bad.ftp <= 190, `${bad.ftp}`);
  assert.match(bad.changes[0].why, /Próg 4×10/);
  // Starszy zapis treningu bez pola key – z tabeli odcinków.
  const legacy = workoutRide(2, 'ss-2x20', { key: undefined, intensity: 0.9, groups: [
    { name: 'Sweet spot 1/2', time: 1200, target: 162, power: 161 }, { name: 'Sweet spot 2/2', time: 1200, target: 162, power: 160 }] });
  assert.equal(outcome(legacy), 'fail');
});

test('FTP: to samo tętno przy coraz niższym wysiłku – rośnie; wyższe tętno samo nie obniża', () => {
  const at = (d, h) => roadRide(d, { ftp: 200, hrp: [[150, h], [152, h], [148, h]] });
  const before = [40, 37, 34].map((d) => at(d, 146));
  const better = trackFtp([...before, ...[20, 16, 12, 8, 4].map((d) => at(d, 138))], { ftp: 200, now: NOW });
  assert.ok(better.ftp > 201 && better.ftp <= 208, `${better.ftp}`);
  assert.match(better.changes[0].why, /tętno niższe/);
  const worse = trackFtp([...before, ...[20, 16, 12, 8, 4].map((d) => at(d, 156))], { ftp: 200, now: NOW });
  assert.equal(worse.ftp, 200);
  const t = aerobicTrend([...before, ...[20, 16, 12, 8, 4].map((d) => at(d, 138))], { ftp: 200, now: NOW });
  assert.equal(t.hr, 140);
  assert.ok(t.watts - t.before > 10, JSON.stringify(t));
});

test('Propozycja na dziś: zawsze istniejący trening, dopasowany do formy', () => {
  const now = Date.parse('2026-12-23T18:00:00'); // środa
  const shift = (list) => list.map((e) => ({ ...e, date: new Date(Date.parse(e.date) - 3 * DAY).toISOString() }));
  const rec = (list, o = {}) => {
    const a = analyze(list, { ftp: 200, now, ...o });
    const r = recommend({ rides: list, form: a.form, ftp: a.ftp, now, ...o });
    assert.ok(getWorkout(r.id), r.id);
    assert.ok(r.why.length > 10);
    return getWorkout(r.id);
  };
  assert.equal(rec([], { ftpKnown: false }).id, 'ramp');
  assert.ok(rec([]).total <= 5400);
  assert.ok(rec(shift([roadRide(3), roadRide(1, { np: 185, avgPower: 180, tss: 86 })])).if <= 0.7, 'po mocnym dniu lekko');
  const block = [...Array.from({ length: 12 }, (_, i) => roadRide(45 - i * 3, { tss: 40 })), ...[5, 4, 3, 2, 1].map((d) => roadRide(d, { tss: 160 }))];
  assert.equal(rec(shift(block)).cat, 'test');
  const speed = shift([workoutRide(12, 'im-3x20'), workoutRide(9, 'str-3x15'), workoutRide(5, 'im-4x15')]);
  assert.equal(rec(speed).cat, 'predkosc'); // tej kategorii jeszcze nie było
});

test('Cała analiza: prawdopodobna historia zawodnika, tygodnie, demo pominięte', () => {
  const list = [
    roadRide(28, { avgPower: 157, np: 161, avgHr: 147 }), roadRide(26, { avgPower: 155, np: 160, avgHr: 148 }),
    roadRide(20, { avgPower: 158, np: 162, avgHr: 146 }), workoutRide(14, 'ss-2x20', { rpe: 2 }), workoutRide(9, 'im-3x20'),
    roadRide(4, { avgPower: 160, np: 164, avgHr: 145, gain: 120 }), roadRide(2, { demo: true, np: 400, avgPower: 400 }),
  ];
  const a = analyze(list, { ftp: 200, now: NOW });
  assert.equal(a.rides, 6);
  assert.ok(a.ftp >= 200 && a.ftp <= 206, `${a.ftp}`);
  assert.ok(a.model && a.model.sd < 10);
  assert.ok(a.factor >= 0.9 && a.factor <= 1.04);
  assert.equal(analyze(list, { ftp: 200, adapt: false, now: NOW }).factor, 1);
  const w = weeks(list, { ftp: 200, now: NOW });
  assert.equal(w.length, 8);
  assert.equal(w.at(-1).rides, 1);
  assert.equal(w.at(-1).gain, 120);
  assert.equal(w.reduce((s, x) => s + x.rides, 0), 6);
  const empty = analyze([], { ftp: 200, now: NOW });
  assert.deepEqual([empty.ftp, empty.factor, empty.load, empty.model], [200, 1, null, null]);
});

// ---------- Dopasowanie w trakcie treningu ----------
const MODEL = { A: 72, B: 95, sd: 3, rides: 5 };
/** Trening z trenerem; hr/cad – funkcje (ułamek FTP, czas, intensywność). Zwraca zmiany i przebieg. */
function coached(id, { hr, cad = (s) => (s.cad ? (s.cad[0] + s.cad[1]) / 2 : 90), model = MODEL, onTick = () => {}, hrMax = 185 }) {
  const run = new WorkoutRun(getWorkout(id));
  const coach = new Coach({ model, hrMax });
  const log = [];
  const ftp = 200;
  while (!run.done) {
    const frac = run.frac();
    const target = Math.round(frac * ftp);
    onTick(run, coach);
    const planned = (frac * (run.intensity - run.coach)) / run.intensity;
    const c = coach.update({ t: run.t, dt: 0.5, step: run.step, planned, hr: hr(frac, run.t, run.step), cadence: cad(run.step, run.t, run), power: target, target, applied: run.coach });
    if (c && run.adjust(c.delta, 'coach')) log.push({ t: run.t, ...c, sum: run.coach });
    run.update({ dt: 0.5, power: target, hr: 140, cadence: 90, targetW: target });
  }
  return { run, log };
}

test('Trener: zwykłe tętno (z naturalnym dryfem) nic nie zmienia', () => {
  for (const id of ['z2-120', 'ss-3x20', 'im-sim', 'vo2-3030', 'ftp-4x10']) {
    const { log } = coached(id, { hr: (f, t) => MODEL.A + MODEL.B * f + heartDriftAllowance(t) + 4 * Math.sin(t / 200) });
    assert.deepEqual(log, [], id);
  }
});

test('Trener: tętno za wysokie – zmniejsza tylko tyle, żeby wróciło w pobliże planu; najwyżej −12%', () => {
  // Gorący dzień: tętno o 11 wyższe przy każdej mocy. Wystarczy zejść o kilka procent, nie do limitu.
  const { log, run } = coached('ss-3x20', { hr: (f, t) => 72 + 95 * f + 11 + heartDriftAllowance(t) });
  assert.ok(log.length >= 1 && log.every((x) => x.delta < 0 && x.why === 'hr-high'), JSON.stringify(log));
  for (let i = 1; i < log.length; i++) assert.ok(log[i].t - log[i - 1].t >= 120); // czas na reakcję tętna
  assert.ok(run.coach <= -0.02 && run.coach >= -0.06, `${run.coach}`);
  const extreme = coached('ss-3x20', { hr: () => 183 });
  assert.equal(extreme.run.coach, COACH_MIN);
});

test('Trener: tętno wraca do normy – oddaje zabrane waty, ale nie więcej', () => {
  const { log, run } = coached('z2-120', { hr: (f, t) => 72 + 95 * f + (t < 1800 ? 14 : 0) + heartDriftAllowance(t) });
  const down = log.filter((x) => x.why === 'hr-high').reduce((s, x) => s + x.delta, 0);
  const back = log.filter((x) => x.why === 'hr-back');
  assert.ok(down <= -0.04, `${down}`);
  assert.ok(back.length >= 3 && back.every((x) => x.delta === 0.01));
  assert.ok(run.coach <= 0 && run.coach >= -0.03, `${run.coach}`);
  assert.ok(!log.some((x) => x.why === 'hr-low'));
});

test('Trener: tętno niskie – dodaje powoli po rozgrzewce, najwyżej +5%; po zmniejszeniu ręcznym już nie', () => {
  const low = (f, t) => 72 + 95 * f - 13 + heartDriftAllowance(t);
  const { log, run } = coached('z2-120', { hr: low });
  assert.ok(log.length >= 2 && log.every((x) => x.delta === 0.01), JSON.stringify(log.slice(0, 3)));
  assert.ok(log[0].t >= 900);
  assert.ok(run.coach <= COACH_MAX + 1e-9);
  let done = false;
  const after = coached('z2-120', { hr: low, onTick: (r, c) => { if (!done && r.t > 700) { done = true; r.adjust(-0.02, 'user'); c.onUser(r.t, -1); } } });
  assert.deepEqual(after.log, []);
  assert.equal(after.run.user, -0.02);
});

test('Trener: spada kadencja – −3%; koniec „spirali” – −5%; bez modelu tętna działa sama kadencja', () => {
  const { log } = coached('ftp-4x10', {
    model: null, hr: () => 190,
    cad: (s, t, r) => (s.kind === 'work' && t - s.start > 300 && r.coach > -0.05 ? 68 : 90),
  });
  assert.ok(log.length >= 1 && log.every((x) => x.why === 'cadence' && x.delta === -0.03), JSON.stringify(log));
  let done = false;
  const relief = coached('ftp-4x10', { hr: (f) => 72 + 95 * f, onTick: (r, c) => { if (!done && r.t > 1000) { done = true; c.onRelief(); } } });
  assert.deepEqual(relief.log.map((x) => [x.why, x.delta]), [['relief', -0.05]]);
  // Odcinki siłowe: 60 obr./min jest zalecane, więc nie jest „spadkiem”.
  assert.deepEqual(coached('str-3x15', { hr: (f) => 72 + 95 * f }).log, []);
});
