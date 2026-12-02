// Tryb ERG (trenażer trzyma zadaną moc): łagodny start, ochrona przed „spiralą” przy zbyt niskiej
// kadencji i sprawdzenie, czy trenażer naprawdę trzyma moc (jeśli nie – zapasowy sposób sterowania).

/**
 * Moc wysyłana do trenażera [W]. Start i wznowienie: od 60% celu do 100% w ciągu 6 s.
 * Kadencja < 40 przez 3 s (zmęczenie, postój; po starcie 8 s na rozkręcenie): połowa celu, aż kadencja
 * wróci (≥ 60 przez 2 s). Inaczej trenażer przy coraz wolniejszym kręceniu dokłada oporu i nie da się
 * ruszyć („spirala”).
 */
export class ErgGovernor {
  constructor() { this.reset(0); }

  reset(t) {
    this.startAt = t;
    this.lowSince = null;
    this.okSince = null;
    this.relief = false;
  }

  /** t [s], base – cel [W], cadence [obr./min]; protect = false w teście FTP (tam odmowa kończy test). */
  watts(t, base, cadence, { protect = true } = {}) {
    if (protect) {
      if (!this.relief) {
        if (cadence < 40 && t - this.startAt >= 8) {
          if (this.lowSince == null) this.lowSince = t;
          if (t - this.lowSince >= 3) { this.relief = true; this.okSince = null; }
        } else this.lowSince = null;
      } else if (cadence >= 60) {
        if (this.okSince == null) this.okSince = t;
        if (t - this.okSince >= 2) { this.relief = false; this.lowSince = null; this.startAt = t; }
      } else this.okSince = null;
    }
    if (this.relief) return Math.round(Math.min(base, Math.max(60, base * 0.5)));
    const k = Math.min(1, 0.6 + (0.4 * Math.max(0, t - this.startAt)) / 6);
    return Math.round(base * k);
  }

  /** Pełna moc od kilku sekund – można sprawdzać, czy trenażer ją trzyma. */
  steady(t) { return !this.relief && t - this.startAt >= 8; }
}

function median(a) {
  const b = [...a].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

/**
 * Czy trenażer trzyma zadaną moc. Porównuje zmierzoną moc z wysłaną (pomija 6 s po zmianie celu,
 * cele < 90 W i kadencję spoza 55–125). „ok”: mediana moc/cel w 0,88–1,12 przez ≥ 9 s.
 * „fail”: mediana < 0,7 albo > 1,45 przez ≥ 20 s – trenażer ignoruje polecenie.
 */
export class ErgCheck {
  constructor() { this.reset(); }

  reset() {
    this.samples = [];
    this.last = null;
    this.changedAt = -Infinity;
    this.status = null;
  }

  /** t [s], target i power [W], cadence. Zwraca nowy werdykt ('ok' | 'fail') albo null. */
  sample(t, target, power, cadence) {
    if (this.last == null || Math.abs(target - this.last) > Math.max(4, 0.03 * this.last)) this.changedAt = t;
    this.last = target;
    if (t - this.changedAt < 6 || target < 90 || !(cadence >= 55 && cadence <= 125)) return null;
    this.samples.push({ t, r: power / target });
    while (this.samples.length && t - this.samples[0].t > 25) this.samples.shift();
    if (this.status !== 'ok') {
      const recent = this.samples.filter((s) => t - s.t <= 12);
      if (recent.length >= 10 && t - recent[0].t >= 9) {
        const m = median(recent.map((s) => s.r));
        if (m >= 0.88 && m <= 1.12) { this.status = 'ok'; return 'ok'; }
      }
    }
    if (this.samples.length >= 20 && t - this.samples[0].t >= 20) {
      const m = median(this.samples.map((s) => s.r));
      if (m < 0.7 || m > 1.45) {
        this.status = 'fail';
        this.samples = [];
        return 'fail';
      }
    }
    return null;
  }
}
