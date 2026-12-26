// Model trasy: wysokość i nachylenie w funkcji przejechanego dystansu (z pętlami).
import { grades, decodeLine } from './routeMath.js';

export class Route {
  constructor(data) {
    if (!Array.isArray(data?.ele) || data.ele.length < 2 || !(data.step > 0)) throw new Error('Uszkodzone dane trasy');
    this.data = data;
    this.id = data.id ?? null;
    this.name = data.name || 'Trasa';
    this.laps = Math.max(1, Math.round(data.laps || 1));
    this.closed = data.closed ?? this.laps > 1; // pętla: można jechać kilka okrążeń
    this.step = data.step;
    this.ele = Float32Array.from(data.ele);
    this.grade = Float32Array.from(grades(data.ele, data.step));
    this.lapLength = (this.ele.length - 1) * this.step;
    this.total = this.lapLength * this.laps;
    this.slow = data.slow || [];
    this.stats = data.stats || {};
    let mn = Infinity, mx = -Infinity;
    for (const e of this.ele) { if (e < mn) mn = e; if (e > mx) mx = e; }
    this.minEle = mn;
    this.maxEle = mx;
  }

  get totalGain() { return (this.stats.gain || 0) * this.laps; }

  /** Suma podjazdów i zjazdów [m] od startu do dystansu d (z pełnymi pętlami). */
  climbedTo(d) {
    if (!this._up) {
      const n = this.ele.length;
      this._up = new Float64Array(n);
      this._down = new Float64Array(n);
      for (let i = 1; i < n; i++) {
        const dz = this.ele[i] - this.ele[i - 1];
        this._up[i] = this._up[i - 1] + Math.max(0, dz);
        this._down[i] = this._down[i - 1] + Math.max(0, -dz);
      }
    }
    const x = Math.max(0, Math.min(this.total, d));
    const full = this.lapIndex(x);
    const last = this.ele.length - 1;
    return {
      up: full * this._up[last] + this.sample(this._up, x),
      down: full * this._down[last] + this.sample(this._down, x),
    };
  }

  /** Punkty jednej pętli do mapy (co data.shape.step metrów) albo null, gdy trasa nie ma współrzędnych. */
  get shape() {
    if (this._shape === undefined) {
      const s = this.data.shape;
      const pts = s?.line ? decodeLine(s.line) : null;
      this._shape = pts?.length > 1 ? pts : null;
    }
    return this._shape;
  }

  /** Miejsce na mapie w odległości d od startu (albo null). */
  posAt(d) {
    const pts = this.shape;
    if (!pts) return null;
    const x = (this.local(d) / this.lapLength) * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(x));
    const a = pts[i], b = pts[i + 1], t = x - i;
    return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  }

  lapIndex(d) { return Math.min(this.laps - 1, Math.max(0, Math.floor(d / this.lapLength))); }

  local(d) {
    const x = d - this.lapIndex(d) * this.lapLength;
    return Math.max(0, Math.min(this.lapLength, x));
  }

  sample(arr, d) {
    const x = this.local(d) / this.step;
    const i = Math.floor(x);
    const t = x - i;
    const a = arr[Math.min(arr.length - 1, i)];
    const b = arr[Math.min(arr.length - 1, i + 1)];
    return a + (b - a) * t;
  }

  eleAt(d) { return this.sample(this.ele, d); }
  gradeAt(d) { return this.sample(this.grade, d); }

  /** Średnie nachylenie odcinka [d, d+dist] (ułamek). */
  gradeAhead(d, dist) {
    const end = Math.min(this.total, d + dist);
    if (end - d < 1) return 0;
    return (this.eleAt(end) - this.eleAt(d)) / (end - d);
  }

  /** Najbliższy podjazd (≥ minGrade przez ≥ minLen) w zasięgu horizon metrów. */
  nextClimb(d, { minGrade = 0.02, minLen = 150, horizon = 3000 } = {}) {
    const step = this.step;
    let start = null;
    for (let x = d; x <= Math.min(this.total, d + horizon); x += step) {
      const g = this.gradeAt(x);
      if (g >= minGrade) {
        if (start === null) start = x;
      } else if (start !== null) {
        if (x - start >= minLen) return { in: start - d, length: x - start, grade: (this.eleAt(x) - this.eleAt(start)) / (x - start) };
        start = null;
      }
    }
    return null;
  }

  /**
   * Zakręty/nawroty w pobliżu: odległość od zawodnika (ujemna = tuż za nim, do 25 m – wyjście z zakrętu).
   * Uwzględnia początek kolejnej pętli, gdy zawodnik jest przy końcu bieżącej.
   */
  slowNear(d, ahead = 400) {
    const out = [];
    if (d >= this.total) return out;
    const dl = this.local(d);
    const more = this.lapIndex(d) < this.laps - 1;
    for (const z of this.slow) {
      let dist = z.d - dl;
      if (dist < -25 && more) dist += this.lapLength;
      if (dist >= -25 && dist <= ahead) out.push({ ...z, dist });
    }
    return out;
  }

  /** Ograniczenie prędkości [m/s] przed zakrętami i nawrotami (hamowanie z opóźnieniem decel). */
  speedCap(d, decel = 2.5) {
    let cap = Infinity;
    for (const z of this.slowNear(d)) {
      const v = z.vmax / 3.6;
      cap = Math.min(cap, Math.sqrt(v * v + 2 * decel * Math.max(0, z.dist)));
    }
    return cap;
  }

  /** Najbliższy zakręt przed zawodnikiem (lub ten, w którym właśnie jest). */
  nextSlow(d, ahead = 400) {
    let best = null;
    for (const z of this.slowNear(d, ahead)) if (!best || z.dist < best.dist) best = z;
    return best;
  }
}
