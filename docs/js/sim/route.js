// Model trasy: wysokość i nachylenie w funkcji przejechanego dystansu (z pętlami).
import { grades } from './routeMath.js';

export class Route {
  constructor(data) {
    this.data = data;
    this.name = data.name || 'Trasa';
    this.laps = Math.max(1, Math.round(data.laps || 1));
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

  /** Ograniczenie prędkości [m/s] przed nawrotami (hamowanie z opóźnieniem decel). */
  speedCap(d, decel = 2.5) {
    let cap = Infinity;
    const dl = this.local(d);
    for (const z of this.slow) {
      const dist = z.d - dl;
      if (dist < -25 || dist > 400) continue;
      const v = z.vmax / 3.6;
      cap = Math.min(cap, Math.sqrt(v * v + 2 * decel * Math.max(0, dist)));
    }
    return cap;
  }
}
