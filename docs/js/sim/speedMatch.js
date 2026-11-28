// Zgodność prędkości trenażera z aplikacją – dla zegarka Garmin, który zapisuje prędkość i dystans
// z trenażera, a nie z aplikacji.
//
// W stanie ustalonym prędkość trenażera wynika z jego modelu oporu: moc = opór(v) · v. Jeśli trenażer
// liczy opór powietrza inaczej niż fizyka w aplikacji, przy tej samej mocy pokazuje inną prędkość
// (np. 38,9 zamiast 33 km/h). Porównujemy więc na płaskim średnią prędkość trenażera z prędkością,
// jaką przy tej samej mocy daje fizyka aplikacji, i skalujemy opór powietrza i toczenia wysyłany do
// trenażera, aż obie się zgodzą. Bieg i kadencja zaczynają wtedy pasować do prędkości jak na prawdziwym rowerze.
import { steadySpeed } from './physics.js';

export class SpeedMatch {
  constructor({ scale = 1, windowS = 10, min = 0.4, max = 3 } = {}) {
    this.scale = scale;
    this.windowS = windowS;
    this.min = min;
    this.max = max;
    this.settle = false;
    this.last = null; // ostatnie porównanie { vt, va, r } (m/s)
    this.reset();
  }

  reset() {
    this.acc = { t: 0, vt: 0, p: 0, p2: 0, g: 0 };
  }

  /**
   * Próbka (co ~0,25 s). ok – warunki do porównania (płasko, natywne biegi, świeże dane, pedałowanie).
   * trainerKmh – prędkość z trenażera; power [W]; grade – nachylenie trasy (ułamek); params – fizyka aplikacji.
   * Zwraca true, gdy współczynnik oporu się zmienił.
   */
  sample({ dt, ok, trainerKmh, power, grade = 0, params }) {
    if (!ok || !(dt > 0)) { this.reset(); return false; }
    const a = this.acc;
    a.t += dt;
    a.vt += (trainerKmh / 3.6) * dt;
    a.p += power * dt;
    a.p2 += power * power * dt;
    a.g += grade * dt;
    if (a.t < this.windowS) return false;
    const vt = a.vt / a.t, p = a.p / a.t, g = a.g / a.t;
    const cv = Math.sqrt(Math.max(0, a.p2 / a.t - p * p)) / Math.max(1, p);
    this.reset();
    if (this.settle) { this.settle = false; return false; } // po zmianie trenażer potrzebuje chwili
    if (cv > 0.25) return false; // moc zbyt zmienna – prędkości nie są ustalone
    const va = steadySpeed(p, g, params);
    if (!(va > 4) || !(vt > 3)) return false;
    const r = vt / va;
    this.last = { vt, va, r };
    if (Math.abs(Math.log(r)) < 0.015) return false;
    // Opór powietrza ~ v², moc ~ v³: potrzebna zmiana oporu ≈ r^2,5; krok ograniczony, bez przeregulowania.
    const step = Math.min(1.25, Math.max(0.8, r ** 2.5));
    const next = Math.round(Math.min(this.max, Math.max(this.min, this.scale * step)) * 1000) / 1000;
    if (Math.abs(next - this.scale) < 0.005) return false;
    this.scale = next;
    this.settle = true;
    return true;
  }
}
