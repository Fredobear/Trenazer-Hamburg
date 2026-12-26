import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listWorkouts, getWorkout, buildWorkout, fracAt, stepIndexAt, zoneIndex, zoneColor, WorkoutRun, CATEGORIES,
} from '../docs/js/sim/workouts.js';
import { ErgGovernor, ErgCheck } from '../docs/js/sim/erg.js';
import { powerTargetCommand, physicalCommand, simulationCommand } from '../docs/js/ble/zwiftHub.js';
import { FtmsTrainer, targetPowerPayload } from '../docs/js/ble/ftms.js';
import { DemoTrainer } from '../docs/js/sim/demo.js';
import { workoutSpark } from '../docs/js/ui/workoutChart.js';
import { fmtClock, fmtDur } from '../docs/js/ui/format.js';

const arr = (u) => Array.from(u);

test('Treningi mocy: 60 treningów w sześciu kategoriach, poprawne plany', () => {
  const all = listWorkouts();
  assert.equal(all.length, 60);
  assert.equal(CATEGORIES.length, 6);
  // Dla każdego coś: krótkie (do 40 min) i długie (od 2 h), poziomy 1–5.
  assert.ok(all.filter((w) => w.total <= 2400).length >= 6);
  assert.ok(all.filter((w) => w.total >= 7200).length >= 4);
  assert.deepEqual([...new Set(all.map((w) => w.lvl))].sort(), [1, 2, 3, 4, 5]);
  assert.equal(new Set(all.map((w) => w.id)).size, all.length);
  for (const c of CATEGORIES) assert.ok(all.filter((w) => w.cat === c.id).length >= 3, c.id);
  for (const w of all) {
    assert.ok(w.name && w.desc.length > 40, w.id);
    let t = 0;
    for (const s of w.steps) {
      assert.equal(s.start, t, `${w.id} krok ${s.i}`);
      assert.ok(s.dur > 0 && s.from > 0.3 && s.to > 0.3 && Math.max(s.from, s.to) <= 2.2, `${w.id} ${JSON.stringify(s)}`);
      assert.ok(s.name, `${w.id} – nazwa kroku ${s.i}`);
      if (s.cad) assert.ok(s.cad[0] < s.cad[1] && s.cad[0] >= 45 && s.cad[1] <= 120, `${w.id} kadencja`);
      t += s.dur;
    }
    assert.equal(w.total, t);
    assert.ok(w.tss > 10 && w.tss < 260, `${w.id} TSS ${w.tss}`);
    assert.ok(w.if > 0.45 && w.if < 1.05, `${w.id} IF ${w.if}`);
    assert.equal(w.steps[0].kind, 'wu', `${w.id} zaczyna się rozgrzewką`);
    assert.equal(w.steps.at(-1).kind, 'cd', `${w.id} kończy się schłodzeniem`);
    assert.ok(!(w.steps.at(-2).kind === 'rest' && !w.steps.at(-2).g), `${w.id}: przerwa tuż przed schłodzeniem`);
  }
});

test('Treningi mocy: długości i nazwy odcinków', () => {
  const min = (id) => getWorkout(id).total / 60;
  assert.equal(min('z2-60'), 60);
  assert.equal(min('z2-120'), 120);
  assert.equal(min('im-sim'), 180);
  assert.equal(min('ss-2x20'), 65);
  assert.equal(min('ftp-4x10'), 15 + 40 + 12 + 8);
  assert.equal(min('vo2-3030'), 15 + 24 + 10 + 8);
  assert.equal(min('opener'), 35);
  assert.deepEqual(getWorkout('ftp-4x10').steps.filter((s) => s.kind === 'work').map((s) => s.name), ['Próg 1/4', 'Próg 2/4', 'Próg 3/4', 'Próg 4/4']);
  const vo = getWorkout('vo2-3030');
  const work = vo.steps.filter((s) => s.kind === 'work');
  assert.equal(work.length, 24);
  assert.equal(work[0].name, 'Seria 1/3 · 1/8');
  assert.equal(work[23].name, 'Seria 3/3 · 8/8');
  assert.equal(vo.steps.find((s) => s.kind === 'rest' && s.g != null).name, 'Seria 1/3 · przerwa');
  assert.equal(getWorkout('ou-3x9').steps.find((s) => s.kind === 'work').name, 'Seria 1/3 · 1/6 · pod progiem');
  assert.equal(getWorkout('im-sim').steps.filter((s) => s.kind === 'work').map((s) => s.name).join(', '), 'Blok 1/3, Blok 2/3, Blok 3/3');
  assert.equal(getWorkout('cad-bursts').steps.find((s) => s.kind === 'work').name, '1/10 · szybko'); // jedna seria – bez numeru serii
  assert.equal(getWorkout('nie-ma'), null);
  // Test do odmowy: czas i TSS dla typowego przebiegu (do ~120% FTP), nie całej rampy.
  const ramp = getWorkout('ramp');
  assert.ok(ramp.typical < ramp.total && ramp.typical / 60 >= 20 && ramp.typical / 60 <= 25, `${ramp.typical / 60}`);
});

test('Plan: cel w czasie (rampa liniowa), strefy, IF i TSS', () => {
  const p = getWorkout('z2-60');
  assert.equal(stepIndexAt(p, 0), 0);
  assert.ok(Math.abs(fracAt(p, 0) - 0.45) < 1e-9);
  assert.ok(Math.abs(fracAt(p, 300) - 0.55) < 1e-9); // połowa rozgrzewki 45% → 65%
  assert.equal(stepIndexAt(p, 600), 1);
  assert.equal(fracAt(p, 600), 0.68);
  assert.equal(stepIndexAt(p, 1e9), p.steps.length - 1);
  assert.deepEqual([0.5, 0.68, 0.9, 1.0, 1.15, 1.3].map(zoneIndex), [0, 1, 2, 3, 4, 5]);
  assert.equal(zoneColor(0.68), '#4a9ce6');
  const flat = buildWorkout({ id: 'x', name: 'x', desc: 'x', steps: [{ dur: 3600, from: 0.75, to: 0.75, kind: 'steady' }] });
  assert.ok(Math.abs(flat.if - 0.75) < 1e-9);
  assert.ok(Math.abs(flat.tss - 56.25) < 1e-6);
});

test('Przebieg treningu: odcinki, średnie, intensywność ±2%, zapis i wznowienie', () => {
  const p = getWorkout('ss-2x20');
  const r = new WorkoutRun(p);
  const ftp = 250;
  let changes = 0;
  let prev = r.index;
  let ev = { done: false };
  while (!ev.done) {
    const target = Math.round(r.frac() * ftp);
    ev = r.update({ dt: 0.5, power: target, hr: 140, cadence: 90, targetW: target });
    if (r.index !== prev) { changes++; prev = r.index; }
  }
  assert.equal(changes, p.steps.length - 1);
  assert.equal(r.t, p.total);
  const rows = r.summary();
  assert.deepEqual(rows.map((x) => x.name), ['Sweet spot 1/2', 'Sweet spot 2/2']);
  for (const row of rows) {
    assert.ok(Math.abs(row.power - 225) < 1 && Math.abs(row.target - 225) < 1, JSON.stringify(row));
    assert.ok(Math.abs(row.time - 1200) < 1);
    assert.equal(Math.round(row.hr), 140);
    assert.equal(Math.round(row.cad), 90);
  }
  const r2 = new WorkoutRun(p);
  r2.t = 15 * 60; // w pierwszym interwale
  assert.equal(r2.frac(), 0.9);
  r2.setIntensity(r2.intensity + 0.02);
  assert.ok(Math.abs(r2.frac() - 0.918) < 1e-9);
  assert.equal(r2.setIntensity(5), 1.3);
  assert.equal(r2.setIntensity(0.1), 0.5);
  const copy = WorkoutRun.fromJSON(p, JSON.parse(JSON.stringify(r2.toJSON())));
  assert.equal(copy.t, r2.t);
  assert.equal(copy.intensity, 0.5);
  assert.equal(copy.plan, p);
});

test('Serie krótkich odcinków liczone razem w podsumowaniu (30/30: 3 wiersze)', () => {
  const p = getWorkout('vo2-3030');
  const r = new WorkoutRun(p);
  while (!r.done) {
    const target = Math.round(r.frac() * 200);
    r.update({ dt: 1, power: target, cadence: 95, targetW: target });
  }
  const rows = r.summary();
  assert.deepEqual(rows.map((x) => x.name), ['Seria 1/3', 'Seria 2/3', 'Seria 3/3']);
  assert.ok(Math.abs(rows[0].time - 240) < 1.5 && Math.abs(rows[0].power - 250) < 1, JSON.stringify(rows[0]));
});

test('Test FTP (rampa): odmowa → FTP = 75% najlepszej minuty, od razu schłodzenie; intensywność bez wpływu', () => {
  const p = getWorkout('ramp');
  const r = new WorkoutRun(p);
  r.setIntensity(1.2);
  assert.equal(r.scale, 1);
  const ftp = 250;
  let ev = {};
  for (let i = 0; i < 100000 && !ev.rampEnded && !ev.done; i++) {
    const target = Math.round(r.frac() * ftp);
    const ok = target <= 300; // zawodnik daje radę do 300 W, potem odmowa
    ev = r.update({ dt: 0.25, power: ok ? target : 150, cadence: ok ? 90 : 35, targetW: target });
  }
  assert.equal(ev.rampEnded, true);
  assert.deepEqual(r.result, { best60: 290, ftp: 218 });
  assert.equal(r.step.kind, 'cd');
  assert.equal(r.done, false);
  // Zakończenie ręczne w trakcie rampy też daje wynik.
  const r2 = new WorkoutRun(p);
  for (let i = 0; i < 4 * 60 * 9; i++) r2.update({ dt: 0.25, power: 200, cadence: 90, targetW: 200 });
  r2.finishRamp();
  assert.deepEqual(r2.result, { best60: 200, ftp: 150 });
});

test('ERG: łagodny start, ochrona przed „spiralą” przy niskiej kadencji', () => {
  const g = new ErgGovernor();
  g.reset(0);
  assert.equal(g.watts(0, 300, 90), 180); // 60%
  assert.equal(g.watts(3, 300, 90), 240);
  assert.equal(g.watts(6, 300, 90), 300);
  assert.equal(g.steady(6), false);
  assert.equal(g.steady(8), true);
  assert.equal(g.watts(5, 300, 0), 280); // tuż po starcie: czas na rozkręcenie, bez zmniejszania
  let w;
  for (let t = 20; t <= 23; t += 0.25) w = g.watts(t, 300, 30);
  assert.equal(g.relief, true);
  assert.equal(w, 150);
  for (let t = 24; t <= 26; t += 0.25) w = g.watts(t, 300, 80);
  assert.equal(g.relief, false);
  assert.ok(w >= 180 && w < 300, `${w}`);
  const g2 = new ErgGovernor();
  g2.reset(0);
  for (let t = 0; t <= 20; t += 0.25) w = g2.watts(t, 300, 20, { protect: false }); // test FTP – bez ochrony
  assert.equal(w, 300);
});

test('ERG: sprawdzenie, czy trenażer trzyma moc', () => {
  const c = new ErgCheck();
  let v = null;
  for (let t = 0; t < 30 && !v; t += 0.25) v = c.sample(t, 200, 200 + Math.sin(t) * 8, 90);
  assert.equal(v, 'ok');
  const c2 = new ErgCheck();
  v = null;
  for (let t = 0; t < 60 && !v; t += 0.25) v = c2.sample(t, 250, 130, 90); // trenażer ignoruje cel
  assert.equal(v, 'fail');
  const c3 = new ErgCheck();
  for (let t = 0; t < 60; t += 0.25) assert.equal(c3.sample(t, 250, 100, 40), null); // za niska kadencja
  for (let t = 60; t < 120; t += 0.25) assert.equal(c3.sample(t, 80, 150, 90), null); // za mały cel
});

test('ERG: polecenia bajt w bajt (protokół Zwift i FTMS)', () => {
  assert.deepEqual(arr(powerTargetCommand(250)), [0x04, 0x18, 0xfa, 0x01]);
  assert.deepEqual(arr(powerTargetCommand(100)), [0x04, 0x18, 0x64]);
  assert.deepEqual(arr(targetPowerPayload(250)), [0x05, 0xfa, 0x00]);
  assert.deepEqual(arr(targetPowerPayload(300)), [0x05, 0x2c, 0x01]);
});

function fakeNativeTrainer() {
  const t = new FtmsTrainer();
  const sent = [];
  t.hub = { rx: { writeValueWithoutResponse: async (d) => { sent.push(arr(d)); } } };
  t.state = 'on';
  t.mode = 'native';
  return { t, sent };
}
const settle = () => new Promise((r) => setTimeout(r, 120));

test('ERG przez protokół Zwift: moc zamiast nachylenia, potem z powrotem pełna symulacja', async () => {
  const { t, sent } = fakeNativeTrainer();
  const base = { ratio: 2.4, grade: 0, riderKg: 85, bikeKg: 8.31, cw: 0.3, crr: 0.004 };
  t.setNative(base);
  await settle();
  sent.length = 0;
  t.setErg(200);
  await settle();
  assert.deepEqual(sent, [arr(powerTargetCommand(200))]); // trenażer zna już masy – tylko moc
  sent.length = 0;
  t.setErg(201); // drobna zmiana – bez polecenia (ponowienie co 2 s)
  t.setErg(230);
  await settle();
  assert.deepEqual(sent, [arr(powerTargetCommand(230))]);
  sent.length = 0;
  t.setNative(base); // koniec ERG: pełna konfiguracja symulacji, jak po połączeniu
  await settle();
  assert.equal(t.erg, null);
  assert.equal(sent.length, 4);
  assert.deepEqual(sent[1], arr(simulationCommand({ wind: 0, grade: 0, cw: 0.3, crr: 0.004 })));
  // Świeże połączenie prosto w ERG: najpierw masy i przełożenie, potem moc.
  const f = fakeNativeTrainer();
  f.t.native = base;
  f.t.setErg(150);
  await settle();
  assert.deepEqual(f.sent, [arr(physicalCommand({ ratio: 2.4, bikeKg: 8.31, riderKg: 85 })), arr(powerTargetCommand(150))]);
});

test('Trenażer: zapisy nie dochodzą od kilku sekund → ponowne połączenie (najwyżej raz na minutę)', () => {
  const t = new FtmsTrainer();
  let recovered = 0;
  t.recover = () => { recovered++; };
  const err = new Error('2');
  const b = new Uint8Array([0x04, 0x22, 0x02, 0x10, 0x00]);
  t.onWriteFail(err, b, 0);
  t.onWriteFail(err, b, 2000);
  assert.equal(recovered, 0);
  t.onWriteFail(err, b, 4000); // trzeci błąd po 4 s – połączenie zerwane po cichu
  assert.equal(recovered, 1);
  for (let k = 1; k <= 5; k++) t.onWriteFail(err, b, 4000 + k * 2000);
  assert.equal(recovered, 1); // kolejna próba dopiero po minucie
  t.onWriteFail(err, b, 70000);
  assert.equal(recovered, 2);
});

test('Połączenie „wisi”: recover rozłącza, a gdy przeglądarka nie zgłosi rozłączenia – obsługuje je samo', async () => {
  const t = new FtmsTrainer();
  let disconnects = 0;
  let handled = 0;
  t.device = { gatt: { connected: true, disconnect() { disconnects++; } } };
  t.state = 'on';
  t.handleDisconnect = () => { handled++; t.state = 'off'; };
  t.recover('test');
  assert.equal(disconnects, 1);
  await new Promise((r) => setTimeout(r, 1600));
  assert.equal(handled, 1);
});

test('Demo: w trybie ERG moc = zadana, kadencja dąży do zalecanej', () => {
  const d = new DemoTrainer();
  d.mode = 'native';
  d.setErg(260);
  d.cadenceHint = 60;
  let last = null;
  d.addEventListener('data', (e) => { last = e.detail; });
  for (let i = 0; i < 80; i++) d.tick();
  assert.ok(Math.abs(last.power - 260) <= 6, `${last.power}`);
  assert.ok(Math.abs(last.cadence - 60) <= 3, `${last.cadence}`);
  d.setNative({ grade: 0 });
  assert.equal(d.erg, null);
});

test('Miniatura treningu i formatowanie czasu', () => {
  const svg = workoutSpark(getWorkout('vo2-5x4'));
  assert.match(svg, /^<svg class="wspark"/);
  // Sąsiednie kolumny o tej samej mocy są jednym prostokątem; razem pokrywają całą szerokość.
  const widths = [...svg.matchAll(/width="([\d.]+)" height/g)].map((m) => Number(m[1]) - 0.2);
  assert.ok(widths.length >= 10 && widths.length <= 46, `${widths.length}`);
  assert.ok(Math.abs(widths.reduce((x, y) => x + y, 0) - 92) < 0.5);
  assert.equal(fmtClock(75), '1:15');
  assert.equal(fmtClock(3725), '1:02:05');
  assert.equal(fmtDur(45 * 60), '45 min');
  assert.equal(fmtDur(65 * 60), '1:05 h');
});
