// Awaryjne sterowanie oporem przez symulację FTMS (0x11) – gdy trenażer nie obsługuje natywnych biegów.
// (KICKR CORE 2 obsługuje natywne biegi – wtedy przełożenie liczy sam trenażer, patrz ble/zwiftHub.js.)
//
// Trenażer w trybie symulacji liczy opór z nachylenia i współczynnika aerodynamicznego przy SWOJEJ
// prędkości v_t (wynikającej z fizycznego przełożenia, np. Zwift Cog). Cw jak w standardzie ANT+ FE-C:
// siła oporu powietrza = ½·Cw·v², Cw = ρ·CdA [kg/m].
// W wirtualnym biegu prędkość to v = k·v_t, gdzie k = przełożenie wirtualne / fizyczne.
// Żeby moc przy tej samej kadencji była jak w świecie wirtualnym:
//   Cw_t    = ρ·CdA · k³
//   grade_t = k · (m / m_t) · (sinθ + Crr·cosθ)
// Fizyczne przełożenie (efektywne) kalibrujemy na bieżąco z prędkości i kadencji trenażera.
import { WHEEL } from './gears.js';

export const TRAINER_ASSUMED_MASS = 75; // kg – masa przyjmowana wewnętrznie przez trenażer (założenie)

export class TrainerControl {
  constructor() {
    this.rpEff = null; // efektywne fizyczne przełożenie
    this.samples = 0;
    this.last = null;
    this.lastSentAt = 0;
  }

  /** Kalibracja z danych trenażera (kadencja [obr/min], prędkość trenażera [km/h]). */
  observe(cadence, speedKmh) {
    if (!(cadence > 50) || !(speedKmh > 8)) return;
    const r = speedKmh / 3.6 / ((cadence / 60) * WHEEL);
    if (r < 0.5 || r > 8) return;
    this.rpEff = this.rpEff == null ? r : this.rpEff + 0.05 * (r - this.rpEff);
    this.samples++;
  }

  get calibrated() { return this.samples >= 8; }

  ratioFactor(gearRatio) {
    if (this.rpEff == null) return 1;
    return Math.max(0.3, Math.min(2.5, gearRatio / this.rpEff));
  }

  /** Parametry do wysłania: grade [%], cw [kg/m], crr = 0 (wliczony w grade). */
  compute({ grade, gearRatio, params, difficulty = 1 }) {
    const k = this.ratioFactor(gearRatio);
    const th = Math.atan(grade);
    const m = params.riderMass + params.bikeMass;
    let g = 100 * k * (m / TRAINER_ASSUMED_MASS) * (difficulty * Math.sin(th) + params.crr * Math.cos(th));
    g = Math.max(-10, Math.min(16, g));
    let cw = params.rho * params.cda * k ** 3;
    cw = Math.max(0, Math.min(2.54, cw));
    return { grade: Math.round(g * 100) / 100, crr: 0, cw: Math.round(cw * 100) / 100, windSpeed: 0, k };
  }

  /** Czy warto wysłać (zmiana lub co 5 s). */
  shouldSend(p, now) {
    const l = this.last;
    if (!l || Math.abs(p.grade - l.grade) >= 0.1 || Math.abs(p.cw - l.cw) >= 0.01 || now - this.lastSentAt > 5000) {
      this.last = p;
      this.lastSentAt = now;
      return true;
    }
    return false;
  }

  reset() { this.last = null; }
}
