// Nagrywanie przebiegu jazdy – do podsumowania (mapa, wykresy, strefy, najlepsze moce) i analizy formy.
// Przebieg to średnie z równych odcinków czasu: na początku co 5 s, a gdy punktów robi się za dużo,
// sąsiednie są łączone i odcinek się podwaja. Zapis kilkugodzinnej jazdy zajmuje więc tyle co godzinnej.
import { ZONES, zoneIndex } from './workouts.js';

export const WINDOWS = [5, 60, 300, 1200, 3600]; // najlepsza średnia moc: 5 s, 1, 5, 20 i 60 minut
export const MAX_POINTS = 720;
const STEP = 5;

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** Najlepsza średnia moc w oknie `win` sekund (dokładność 1/60 okna, dla ≤ 60 s co sekundę). */
export class MeanMax {
  constructor(win) {
    this.n = Math.min(win, 60);
    this.bin = win / this.n;
    this.best = 0;
    this.clear();
  }

  /** Zaczyna liczyć od nowa (np. po pauzie – okno musi być ciągłe); najlepszy wynik zostaje. */
  clear() {
    this.ring = [];
    this.e = 0;
    this.t = 0;
  }

  add(power, dt) {
    while (dt > 1e-9) {
      const h = Math.min(dt, this.bin - this.t);
      this.e += power * h;
      this.t += h;
      dt -= h;
      if (this.t < this.bin - 1e-6) continue;
      this.ring.push(Math.round((this.e / this.bin) * 10) / 10);
      this.e = 0;
      this.t = 0;
      if (this.ring.length > this.n) this.ring.shift();
      if (this.ring.length === this.n) this.best = Math.max(this.best, mean(this.ring));
    }
  }
}

const emptyBucket = () => ({ t: 0, e: 0, h: 0, ht: 0, c: 0, ct: 0, w: 0 });
const emptySegment = () => ({ t: 0, e: 0, h: 0, ht: 0, ct: 0 });
const pairMean = (a, b) => (a && b ? Math.round((a + b) / 2) : a || b); // zero = brak danych

export class RideRecorder {
  /** ftp – FTP w dniu jazdy (strefy mocy); d0, t0 – dystans i czas, od których zaczyna się nagranie. */
  constructor({ ftp = 200, workout = false, d0 = 0, t0 = 0 } = {}) {
    this.ftp = ftp;
    this.workout = workout;
    this.d0 = d0;
    this.t0 = t0;
    this.t = 0;
    this.step = STEP;
    this.p = []; // średnia moc [W]
    this.h = []; // średnie tętno (0 = brak)
    this.c = []; // średnia kadencja podczas kręcenia (0 = bez kręcenia)
    this.d = []; // dystans na końcu odcinka [m]
    this.w = []; // cel [W] – tylko w treningu mocy
    this.cur = emptyBucket();
    this.best = WINDOWS.map((w) => new MeanMax(w));
    this.zones = ZONES.map(() => 0); // sekundy w strefach mocy
    this.sec = { t: 0, e: 0 };
    this.hrp = []; // [moc, tętno] z równych trzyminutowych odcinków – do modelu „tętno przy danej mocy”
    this.seg = emptySegment();
    this.run = [];
    this.vmax = 0; // m/s
  }

  add({ dt, power = 0, hr = 0, cadence = 0, distance = 0, speed = 0, target = 0 }) {
    if (!(dt > 0)) return;
    this.t += dt;
    if (speed > this.vmax) this.vmax = speed;
    for (const b of this.best) b.add(power, dt);
    this.addZone(power, dt);
    this.addHrPoint(power, hr, cadence, dt);
    let rest = dt;
    while (rest > 1e-9) {
      const h = Math.min(rest, this.step - this.cur.t);
      const c = this.cur;
      c.t += h;
      c.e += power * h;
      c.w += target * h;
      if (hr > 0) { c.h += hr * h; c.ht += h; }
      if (cadence > 0) { c.c += cadence * h; c.ct += h; }
      rest -= h;
      if (c.t >= this.step - 1e-6) this.push(distance);
    }
  }

  push(distance) {
    const c = this.cur;
    this.p.push(Math.round(c.e / c.t));
    this.h.push(c.ht ? Math.round(c.h / c.ht) : 0);
    this.c.push(c.ct ? Math.round(c.c / c.ct) : 0);
    this.d.push(Math.round(distance));
    if (this.workout) this.w.push(Math.round(c.w / c.t));
    this.cur = emptyBucket();
    if (this.p.length >= MAX_POINTS) this.halve();
  }

  /** Łączy sąsiednie odcinki po dwa – odcinek dwa razy dłuższy, punktów o połowę mniej. */
  halve() {
    const n = Math.floor(this.p.length / 2);
    const pick = (a, f) => Array.from({ length: n }, (_, i) => f(a[2 * i], a[2 * i + 1]));
    this.p = pick(this.p, (a, b) => Math.round((a + b) / 2));
    this.h = pick(this.h, pairMean);
    this.c = pick(this.c, pairMean);
    this.d = pick(this.d, (_a, b) => b);
    if (this.workout) this.w = pick(this.w, (a, b) => Math.round((a + b) / 2));
    this.step *= 2;
  }

  addZone(power, dt) {
    const s = this.sec;
    s.e += power * dt;
    s.t += dt;
    if (s.t < 1) return;
    this.zones[zoneIndex(s.e / s.t / this.ftp)] += s.t;
    this.sec = { t: 0, e: 0 };
  }

  /**
   * Punkty „moc–tętno”: sześć kolejnych 30-sekundowych odcinków o równej mocy (±8%), tętno z ostatniej minuty.
   * Bez pierwszych 5 minut (organizm się rozkręca) i po 75. minucie (tętno rośnie samo od zmęczenia i ciepła).
   */
  addHrPoint(power, hr, cadence, dt) {
    const s = this.seg;
    s.t += dt;
    s.e += power * dt;
    if (hr > 0) { s.h += hr * dt; s.ht += dt; }
    if (cadence > 40) s.ct += dt;
    if (s.t < 30) return;
    const x = { p: s.e / s.t, h: s.ht >= 20 ? s.h / s.ht : 0 };
    const pedalling = s.ct >= 25 && x.p >= 0.3 * this.ftp;
    this.seg = emptySegment();
    const at = this.t0 + this.t;
    if (!pedalling || at < 330 || at > 4500) { this.run = []; return; }
    const m = this.run.length ? mean(this.run.map((r) => r.p)) : x.p;
    if (Math.abs(x.p - m) > 0.08 * m) this.run = [];
    this.run.push(x);
    if (this.run.length < 6) return;
    const last = this.run.slice(-2).map((r) => r.h).filter((v) => v > 0);
    if (last.length === 2) this.hrp.push([Math.round(mean(this.run.map((r) => r.p))), Math.round(mean(last))]);
    this.run = [];
  }

  /** Przerwa w jeździe (pauza): najlepsze moce i równe odcinki liczą się tylko bez przerw. */
  gap() {
    for (const b of this.best) b.clear();
    this.seg = emptySegment();
    this.run = [];
  }

  /** Skrót do historii jazd. */
  summary() {
    const best = {};
    WINDOWS.forEach((w, i) => { if (this.best[i].best > 0) best[w] = Math.round(this.best[i].best); });
    return { best, zones: this.zones.map(Math.round), hrp: this.hrp, vmax: Math.round(this.vmax * 100) / 100 };
  }

  /** Przebieg do wykresów i mapy: d jako przyrosty [m]; ostatni, niepełny odcinek też się liczy. */
  series(distance) {
    if (this.cur.t >= Math.min(2, this.step / 2)) {
      if (distance == null) distance = this.d.at(-1) ?? this.d0;
      this.push(distance);
    }
    let prev = this.d0;
    const d = this.d.map((x) => { const dx = x - prev; prev = x; return dx; });
    return { step: this.step, d0: Math.round(this.d0), t0: Math.round(this.t0), p: this.p, h: this.h, c: this.c, d, ...(this.workout ? { w: this.w } : {}) };
  }

  toJSON() {
    const o = { ...this };
    o.best = this.best.map((b) => ({ ring: b.ring, e: b.e, t: b.t, best: b.best }));
    return o;
  }

  static fromJSON(obj) {
    const r = new RideRecorder({ ftp: obj?.ftp, workout: obj?.workout, d0: obj?.d0, t0: obj?.t0 });
    if (!obj) return r;
    for (const k of Object.keys(r)) if (k !== 'best' && obj[k] !== undefined) r[k] = obj[k];
    r.best.forEach((b, i) => Object.assign(b, obj.best?.[i]));
    return r;
  }
}

/** Dystans [m] na końcu każdego odcinka przebiegu. */
export function distances(series) {
  let x = series.d0 || 0;
  return series.d.map((dx) => (x += dx));
}

/**
 * Dryf tętna [%]: o ile spadła moc na uderzenie serca w drugiej połowie równej jazdy (bez pierwszych 10 minut).
 * Do 5% = dobra wytrzymałość. Null, gdy jazda jest za krótka, nierówna albo brakuje tętna.
 */
export function heartDrift(series, { skip = 600, minTime = 2400 } = {}) {
  if (!series) return null;
  const from = Math.ceil(skip / series.step);
  const idx = [];
  for (let i = from; i < series.p.length; i++) if (series.h[i] > 0 && series.p[i] > 0) idx.push(i);
  if (idx.length * series.step < minTime || idx.length < 0.9 * (series.p.length - from)) return null;
  const mid = Math.floor(idx.length / 2);
  const part = (a) => ({ p: mean(a.map((i) => series.p[i])), h: mean(a.map((i) => series.h[i])) });
  const a = part(idx.slice(0, mid)), b = part(idx.slice(mid));
  if (Math.abs(a.p - b.p) > 0.12 * a.p) return null; // druga połowa z inną mocą – porównanie nic nie mówi
  return ((a.p / a.h - b.p / b.h) / (a.p / a.h)) * 100;
}

/** Odcinki co `len` metrów: czas, prędkość, moc, tętno (tabela w podsumowaniu). */
export function splits(series, len) {
  const out = [];
  const ds = distances(series);
  let s = { from: series.d0 || 0, t: 0, e: 0, h: 0, ht: 0 };
  let prev = series.d0 || 0;
  const close = (to) => {
    if (s.t > 0 && to > s.from) out.push({ from: s.from, to, time: s.t, speed: (to - s.from) / s.t, power: s.e / s.t, hr: s.ht ? s.h / s.ht : 0 });
    s = { from: to, t: 0, e: 0, h: 0, ht: 0 };
  };
  for (let i = 0; i < ds.length; i++) {
    let left = series.step;
    let at = prev;
    const v = (ds[i] - prev) / series.step;
    while (left > 1e-9) {
      const next = (Math.floor(at / len + 1e-9) + 1) * len;
      const h = v > 0 ? Math.min(left, (next - at) / v) : left;
      s.t += h;
      s.e += series.p[i] * h;
      if (series.h[i] > 0) { s.h += series.h[i] * h; s.ht += h; }
      at += v * h;
      left -= h;
      if (v > 0 && at >= next - 1e-6) { at = next; close(next); }
    }
    prev = ds[i];
  }
  if (s.t > 0 && prev - s.from > 0.1 * len) close(prev);
  return out;
}
