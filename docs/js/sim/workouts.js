// Treningi mocy pod IRONMAN – trenażer sam trzyma zadaną moc (tryb ERG), zawodnik tylko kręci.
// Tu: budowa planu z definicji (workoutDefs.js) – czasy i nazwy odcinków, IF i TSS – oraz przebieg treningu:
// postęp, intensywność, średnie na odcinkach, wynik testu FTP.
import { DEFS } from './workoutDefs.js';

export { CATEGORIES } from './workoutDefs.js';

/** Strefy mocy (Coggan): górna granica jako ułamek FTP. Kolory rozróżnialne także przy daltonizmie. */
export const ZONES = [
  { max: 0.55, name: 'Z1 regeneracja', color: '#5b6f7b' },
  { max: 0.75, name: 'Z2 wytrzymałość', color: '#4a9ce6' },
  { max: 0.9, name: 'Z3 tempo', color: '#2fa57c' },
  { max: 1.05, name: 'Z4 próg', color: '#dcbc4c' },
  { max: 1.2, name: 'Z5 VO2max', color: '#e0722c' },
  { max: Infinity, name: 'Z6 beztlenowa', color: '#c4365f' },
];

export function zoneIndex(f) {
  for (let i = 0; i < ZONES.length; i++) if (f <= ZONES[i].max + 1e-9) return i;
  return ZONES.length - 1;
}
export const zoneColor = (f) => ZONES[zoneIndex(f)].color;

const KIND_NAME = { wu: 'Rozgrzewka', cd: 'Schłodzenie', rest: 'Przerwa', steady: 'Jazda równa', work: 'Interwał' };

/** Statystyki planu: NP jako ułamek FTP (= IF), TSS, czas [s]. Średnia krocząca 30 s jak przy NP. */
function planStats(steps) {
  const fr = [];
  for (const s of steps) for (let k = 0; k < s.dur; k++) fr.push(s.from + (s.to - s.from) * ((k + 0.5) / s.dur));
  let sum = 0, acc = 0, n = 0;
  for (let i = 0; i < fr.length; i++) {
    sum += fr[i];
    if (i >= 30) sum -= fr[i - 30];
    if (i >= 29) { acc += (sum / 30) ** 4; n++; }
  }
  const np = n ? (acc / n) ** 0.25 : 0;
  return { dur: fr.length, np, tss: (fr.length / 3600) * np * np * 100 };
}

/** Plan treningu: odcinki z czasem startu i nazwą, długość, IF i TSS. */
export function buildWorkout(def) {
  let t = 0;
  const steps = def.steps.map((s, i) => {
    const st = {
      i, start: t, dur: s.dur, from: s.from, to: s.to, kind: s.kind || 'steady',
      cad: s.cad || null, text: s.text || '', remind: s.remind || null, g: s.g ?? null, label: s.label || '',
    };
    t += s.dur;
    return st;
  });
  // Nazwy: serie krótkich odcinków („Seria 2/3 · 5/8”), interwały numerowane w obrębie nazwy („Próg 2/4”).
  const groups = [...new Set(steps.filter((s) => s.g != null).map((s) => s.g))];
  const count = new Map();
  for (const s of steps) {
    if (s.kind === 'work' && s.g == null) {
      const n = s.label || KIND_NAME.work;
      count.set(n, (count.get(n) || 0) + 1);
    }
  }
  const seen = new Map();
  let ramp = 0;
  for (const s of steps) {
    if (s.g != null) {
      const inSet = steps.filter((x) => x.g === s.g && x.kind === 'work');
      s.set = groups.length > 1 ? `Seria ${groups.indexOf(s.g) + 1}/${groups.length}` : 'Seria';
      const pre = groups.length > 1 ? `${s.set} · ` : '';
      s.name = s.kind === 'work'
        ? `${pre}${inSet.indexOf(s) + 1}/${inSet.length}${s.label ? ` · ${s.label}` : ''}`
        : `${pre}przerwa`;
    } else if (s.kind === 'work') {
      const n = s.label || KIND_NAME.work;
      const k = (seen.get(n) || 0) + 1;
      seen.set(n, k);
      s.name = count.get(n) > 1 ? `${n} ${k}/${count.get(n)}` : n;
    } else if (s.kind === 'ramp') {
      s.name = `Stopień ${++ramp}`;
    } else {
      s.name = s.label || KIND_NAME[s.kind] || 'Jazda';
    }
  }
  // Test do odmowy: statystyki dla typowego przebiegu (koniec rampy ok. 120% FTP).
  const st = planStats(def.test === 'ramp' ? steps.filter((s) => s.kind !== 'ramp' || s.from <= 1.2) : steps);
  return {
    id: def.id, cat: def.cat, lvl: def.lvl || 1, name: def.name, desc: def.desc, test: def.test || null,
    steps, total: t, typical: st.dur, if: st.np, tss: st.tss,
    max: Math.max(...steps.map((s) => Math.max(s.from, s.to))),
  };
}

const cache = new Map();
/** Gotowy plan treningu (albo null). */
export function getWorkout(id) {
  if (!cache.has(id)) {
    const def = DEFS.find((d) => d.id === id);
    if (!def) return null;
    cache.set(id, buildWorkout(def));
  }
  return cache.get(id);
}
export const listWorkouts = () => DEFS.map((d) => getWorkout(d.id));

/** Indeks odcinka w chwili t [s] od startu treningu. */
export function stepIndexAt(plan, t) {
  const s = plan.steps;
  let lo = 0, hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].start <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Cel w chwili t jako ułamek FTP (bez intensywności). */
export function fracAt(plan, t) {
  const s = plan.steps[stepIndexAt(plan, t)];
  const x = Math.max(0, Math.min(1, (t - s.start) / s.dur));
  return s.from + (s.to - s.from) * x;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * Przebieg treningu: czas, intensywność (przyciski −/+ zmieniają cele o 2%, poza testem), średnie
 * na każdym odcinku do podsumowania, najlepsza minuta i wynik testu FTP (rampa).
 */
export class WorkoutRun {
  constructor(plan) {
    this.plan = plan;
    this.t = 0; // czas treningu [s]
    this.intensity = 1;
    this.base = 1; // intensywność na starcie (dopasowana do formy)
    this.user = 0; // suma zmian przyciskami −/+
    this.coach = 0; // suma zmian automatycznych (tętno, kadencja)
    this.relief = 0; // ile razy opór trzeba było zmniejszyć przez za niską kadencję
    this.stats = {}; // { [indeks odcinka]: { t, e, te, ne, hr, hrT, cad, cadT } } – czas, energia, energia celu i planu, tętno, kadencja
    this.bins = []; // średnia moc w kolejnych sekundach (ostatnie 60)
    this.acc = { e: 0, t: 0 };
    this.best60 = 0;
    this.failFor = 0;
    this.rampEnded = false;
    this.result = null; // test: { best60, ftp }
  }

  get done() { return this.t >= this.plan.total - 1e-6; }
  get index() { return stepIndexAt(this.plan, this.t); }
  get step() { return this.plan.steps[this.index]; }
  get next() { return this.plan.steps[this.index + 1] || null; }
  /** Sekundy do końca bieżącego odcinka. */
  get left() { const s = this.step; return Math.max(0, s.start + s.dur - this.t); }
  /** Mnożnik celów: intensywność, w teście zawsze 100%. */
  get scale() { return this.plan.test ? 1 : this.intensity; }

  /** Cel jako ułamek FTP (z intensywnością) w chwili t. */
  frac(t = this.t) { return fracAt(this.plan, t) * this.scale; }

  setIntensity(x) {
    this.intensity = clamp(Math.round(x * 100) / 100, 0.5, 1.3);
    return this.intensity;
  }

  /** Intensywność na start treningu (np. 1,02 przy świeżych nogach). */
  begin(x) {
    this.base = this.setIntensity(x);
    return this.base;
  }

  /** Zmiana w trakcie: who = 'user' (przyciski) albo 'coach' (automat). Zwraca true, gdy intensywność się zmieniła. */
  adjust(delta, who = 'user') {
    const before = this.intensity;
    const d = Math.round((this.setIntensity(before + delta) - before) * 100) / 100;
    this[who] = Math.round((this[who] + d) * 100) / 100;
    return d !== 0;
  }

  /** Średnia moc w bieżącym odcinku (albo null na jego początku). */
  stepAvg() {
    const st = this.stats[this.index];
    return st && st.t >= 3 ? st.e / st.t : null;
  }

  /**
   * Krok czasu dt [s] w trakcie jazdy. targetW – cel w tej chwili [W] (do porównania w podsumowaniu).
   * Zwraca { done, rampEnded }: koniec treningu i koniec rampy w teście FTP.
   */
  update({ dt, power = 0, hr = 0, cadence = 0, targetW = 0 }) {
    const ev = { done: false, rampEnded: false };
    if (this.done || !(dt > 0)) { ev.done = this.done; return ev; }
    const st = (this.stats[this.index] ||= { t: 0, e: 0, te: 0, ne: 0, hr: 0, hrT: 0, cad: 0, cadT: 0 });
    st.t += dt;
    st.e += power * dt;
    st.te += targetW * dt;
    st.ne += (targetW / this.scale) * dt;
    if (hr > 0) { st.hr += hr * dt; st.hrT += dt; }
    if (cadence > 0) { st.cad += cadence * dt; st.cadT += dt; }
    this.binPower(power, dt);
    const wasEnded = this.rampEnded;
    if (!(this.plan.test === 'ramp' && !this.rampEnded && this.rampCheck(dt, power, cadence, targetW))) {
      this.t = Math.min(this.plan.total, this.t + dt);
    }
    // Rampa przejechana do końca (bez odmowy) – też wynik.
    if (this.plan.test === 'ramp' && !this.rampEnded && this.step.kind === 'cd') this.finishRamp();
    ev.rampEnded = !wasEnded && this.rampEnded;
    ev.done = this.done;
    return ev;
  }

  /** Test: kadencja < 50 albo moc < 70% celu przez 5 s (po pierwszej minucie rampy) = odmowa → schłodzenie. */
  rampCheck(dt, power, cadence, targetW) {
    if (this.step.kind !== 'ramp') return false;
    const bad = cadence < 50 || (targetW > 0 && power < 0.7 * targetW);
    this.failFor = bad ? this.failFor + dt : Math.max(0, this.failFor - 2 * dt);
    const first = this.plan.steps.find((x) => x.kind === 'ramp');
    if (this.failFor < 5 || this.t - first.start < 60) return false;
    this.finishRamp();
    const cd = this.plan.steps.find((x) => x.kind === 'cd' && x.start > first.start);
    this.t = cd ? cd.start : this.plan.total;
    return true;
  }

  /** Wynik testu: FTP = 75% najlepszej minuty. */
  finishRamp() {
    this.rampEnded = true;
    const best = Math.round(this.best60);
    this.result = best > 0 ? { best60: best, ftp: Math.round(best * 0.75) } : null;
  }

  /** Najlepsza minuta: średnia z 60 kolejnych sekund. */
  binPower(power, dt) {
    this.acc.e += power * dt;
    this.acc.t += dt;
    if (this.acc.t < 1) return;
    this.bins.push(this.acc.e / this.acc.t);
    this.acc = { e: 0, t: 0 };
    if (this.bins.length > 60) this.bins.shift();
    if (this.bins.length === 60) {
      const avg = this.bins.reduce((a, b) => a + b, 0) / 60;
      if (avg > this.best60) this.best60 = avg;
    }
  }

  /** Odcinki do podsumowania: interwały (serie krótkich odcinków razem) i jazda równa. */
  summary() {
    const rows = [];
    const byKey = new Map();
    for (const s of this.plan.steps) {
      if (s.kind !== 'work' && s.kind !== 'steady') continue;
      const st = this.stats[s.i];
      if (!st || st.t < 5) continue;
      const key = s.g != null ? `g:${s.g}` : `s:${s.i}`;
      let r = byKey.get(key);
      if (!r) {
        r = { name: s.g != null ? s.set : s.name, t: 0, e: 0, te: 0, hr: 0, hrT: 0, cad: 0, cadT: 0 };
        byKey.set(key, r);
        rows.push(r);
      }
      for (const k of ['t', 'e', 'te', 'hr', 'hrT', 'cad', 'cadT']) r[k] += st[k];
    }
    return rows.map((r) => ({
      name: r.name, time: r.t, target: r.te / r.t, power: r.e / r.t,
      hr: r.hrT ? r.hr / r.hrT : 0, cad: r.cadT ? r.cad / r.cadT : 0,
    }));
  }

  /**
   * Najważniejsza część treningu – interwały od 84% FTP: ile sekund zaplanowano i zrobiono, z jaką intensywnością
   * (level: cel / plan) i jak dokładnie (comp: moc / cel; tylko odcinki ≥ 90 s, bo w krótszych trenażer
   * nie zdąży dojść do celu). Null, gdy trening nie ma takich odcinków.
   */
  keyWork() {
    const key = this.plan.steps.filter((s) => s.kind === 'work' && (s.from + s.to) / 2 >= 0.84);
    if (!key.length || this.plan.test) return null;
    let plan = 0, done = 0, te = 0, ne = 0, e = 0, le = 0;
    for (const s of key) {
      plan += s.dur;
      const st = this.stats[s.i];
      if (!st) continue;
      done += Math.min(st.t, s.dur);
      te += st.te;
      ne += st.ne || st.te;
      if (s.dur >= 90) { e += st.e; le += st.te; }
    }
    const r = (x) => Math.round(x * 1000) / 1000;
    return { plan, done: Math.round(done), level: ne ? r(te / ne) : 1, comp: le ? r(e / le) : 1 };
  }

  toJSON() {
    const { plan, ...rest } = this;
    return { ...rest, id: plan.id };
  }

  static fromJSON(plan, obj) {
    const r = new WorkoutRun(plan);
    for (const k of Object.keys(r)) if (k !== 'plan' && obj?.[k] !== undefined) r[k] = obj[k];
    return r;
  }
}
