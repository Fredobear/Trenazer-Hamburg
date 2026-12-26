// Dopasowanie mocy w trakcie treningu (tryb ERG). Cel: taki wysiłek, jaki zaplanowano. Porównuje tętno z tym, jakie
// zwykle masz przy ZAPLANOWANEJ mocy (model z ostatnich jazd, fitness.js), i pilnuje kadencji:
//  - tętno wyraźnie wyższe niż zwykle przez 45 s → −2% (bardzo wysokie: −3%) i 2 minuty czekania na reakcję tętna;
//    kolejne kroki tylko, dopóki tętno nie wróci w pobliże planu,
//  - gdy potem tętno wróci do normy → +1% co 3 minuty, aż odda to, co zabrał,
//  - tętno wyraźnie niższe niż zwykle przez 90 s, po rozgrzewce → +1%,
//  - kadencja ucieka mimo trzymanej mocy → −3%, a po zmniejszeniu oporu przez „spiralę” → −5%.
// Razem najwyżej −12% i +5%. Przyciski −/+ mają pierwszeństwo: po ich użyciu automat czeka 4 minuty,
// a jeśli zawodnik zmniejszył moc, do końca treningu już jej sam nie podnosi.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const COACH_MIN = -0.12;
export const COACH_MAX = 0.05;

/** Naturalny wzrost tętna przy stałej mocy: od 30. minuty ok. 5 uderzeń na godzinę, najwyżej 10. */
export const heartDriftAllowance = (t) => clamp((t / 60 - 30) * 0.08, 0, 10);

export class Coach {
  constructor({ model = null, hrMax = 0 } = {}) {
    this.model = model;
    this.hrMax = hrMax;
    this.hr = null; // wygładzone tętno (~15 s)
    this.hrOk = 0; // od ilu sekund tętno dochodzi bez przerw
    this.high = 0;
    this.low = 0;
    this.cadLow = 0;
    this.cad0 = null; // własna kadencja z początku odcinka (gdy odcinek nie ma zalecanej)
    this.stepI = -1;
    this.changedAt = -Infinity;
    this.userAt = -Infinity;
    this.userDir = 0;
    this.noUp = false;
    this.reliefDone = false;
    this.cut = 0; // ile mocy zabrano z powodu tętna (tyle można oddać, gdy wróci do normy)
    this.dev = null; // bieżąca odchyłka tętna od oczekiwanego
  }

  /** Zawodnik zmienił intensywność przyciskiem (dir +1/−1) w chwili t treningu. */
  onUser(t, dir) {
    this.userAt = t;
    this.userDir = dir;
    if (dir < 0) this.noUp = true;
    this.high = this.low = this.cadLow = 0;
  }

  /** Skończyło się zmniejszenie oporu przez za niską kadencję – moc była za duża. */
  onRelief() { this.reliefDone = true; }

  /**
   * Krok co tick. t – czas treningu [s], step – odcinek planu, planned – cel jako ułamek FTP bez zmian automatu,
   * target – cel teraz [W], applied – dotychczasowa suma zmian automatu. Zwraca null albo { delta, why, dev }.
   */
  update({ t, dt, step, planned, hr = 0, cadence = 0, power = 0, target = 0, applied = 0 }) {
    if (hr > 0) {
      this.hr = this.hr == null ? hr : this.hr + (hr - this.hr) * Math.min(1, dt / 15);
      this.hrOk = Math.min(120, this.hrOk + dt);
    } else this.hrOk = Math.max(0, this.hrOk - 3 * dt);
    if (step.i !== this.stepI) {
      this.stepI = step.i;
      this.cad0 = null;
      this.cadLow = 0;
      this.high = 0;
      this.low = 0;
    }
    this.dev = null;
    if (this.reliefDone) {
      this.reliefDone = false;
      return this.change(t, -0.05, 'relief', applied);
    }
    if (step.kind !== 'work' && step.kind !== 'steady') return null;
    const into = t - step.start;
    const since = t - this.changedAt;

    // Kadencja: zalecana w odcinku albo własna z jego początku.
    if (step.dur >= 60 && into >= 15) {
      if (!step.cad && into < 45 && cadence > 0) this.cad0 = this.cad0 == null ? cadence : this.cad0 + (cadence - this.cad0) * Math.min(1, dt / 10);
      const floor = step.cad ? step.cad[0] - 10 : this.cad0 != null && into >= 45 ? this.cad0 - 14 : null;
      const failing = floor != null && cadence > 0 && cadence < floor && power >= 0.85 * target;
      this.cadLow = failing ? this.cadLow + dt : Math.max(0, this.cadLow - 2 * dt);
      if (this.cadLow >= 12 && since >= 40) return this.change(t, -0.03, 'cadence', applied);
    }

    // Tętno: tylko w dłuższych, równych odcinkach do progu – w krótkich i nad progiem nie zdąży się ustalić.
    const m = this.model;
    if (!m || step.g != null || step.dur < 240 || into < 180 || this.hrOk < 30 || planned < 0.5 || planned > 1.02) return null;
    const dev = this.hr - (m.A + m.B * planned + heartDriftAllowance(t));
    this.dev = dev;
    const limit = clamp(5 + m.sd, 8, 12);
    const veryHigh = dev > limit + 5 || (this.hrMax > 0 && this.hr >= 0.96 * this.hrMax);
    this.high = dev > limit || veryHigh ? this.high + dt : Math.max(0, this.high - 2 * dt);
    const giveBack = this.cut <= -0.005;
    const isLow = giveBack ? dev < -2 : dev < -limit && into >= 240 && t >= 900;
    this.low = isLow ? this.low + dt : Math.max(0, this.low - 2 * dt);
    const quiet = t - this.userAt < 240 || (this.userDir > 0 && t - this.userAt < 600 && !veryHigh);
    if (quiet) return null;
    if (this.high >= 45 && since >= 120) {
      const c = this.change(t, veryHigh ? -0.03 : -0.02, 'hr-high', applied, dev);
      if (c) this.cut += c.delta;
      return c;
    }
    if (this.noUp || since < 180 || step.start + step.dur - t < 60) return null;
    if (giveBack && this.low >= 60) {
      const c = this.change(t, 0.01, 'hr-back', applied, dev);
      if (c) this.cut += c.delta;
      return c;
    }
    if (!giveBack && this.low >= 90 && planned <= 0.98) return this.change(t, 0.01, 'hr-low', applied, dev);
    return null;
  }

  change(t, delta, why, applied, dev = null) {
    const d = Math.round((clamp(applied + delta, COACH_MIN, COACH_MAX) - applied) * 100) / 100;
    this.high = this.low = this.cadLow = 0;
    if (Math.abs(d) < 0.005 || Math.sign(d) !== Math.sign(delta)) return null;
    this.changedAt = t;
    return { delta: d, why, dev: dev == null ? null : Math.round(dev) };
  }
}
