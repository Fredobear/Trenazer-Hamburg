// Ta sama prędkość w zegarku Garmin co w aplikacji – bez zmiany oporu i biegów.
//
// Zegarek zapisuje prędkość z trenażera. KICKR z natywnymi biegami liczy ją z kadencji i przełożenia
// (v = kadencja · przełożenie · obwód koła), a opór – moment na korbie – z własnego modelu przy tej
// prędkości: moment = siła(v) · przełożenie · obwód / 2π. Jeśli wyślemy przełożenie ×k, nachylenie
// i opór toczenia /k, a opór powietrza /k³, to siła spada dokładnie k razy, a przełożenie rośnie k razy:
// moment na korbie (to, co czujesz w nogach) zostaje ten sam, a trenażer – i zegarek – pokazuje
// prędkość ×k. Wybieramy k = prędkość w aplikacji / prędkość trenażera.
//
// Działa tylko wtedy, gdy trenażer naprawdę liczy prędkość z wysłanego przełożenia. Sprawdzamy to
// przy zmianach biegów: prędkość / kadencja musi zmieniać się tak jak przełożenie.

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
function median(a) {
  const b = [...a].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

/**
 * Parametry dla trenażera po przeliczeniu: ten sam moment na korbie, prędkość ×k.
 * grade w %, cw w kg/m, crr bez jednostki. Dokładnie także na stromych odcinkach (sin, cos).
 */
export function transformNative({ ratio, grade = 0, crr, cw }, k) {
  if (!(k > 0) || k === 1) return { ratio, grade, crr, cw };
  const th = Math.atan(grade / 100);
  const s = Math.max(-0.95, Math.min(0.95, Math.sin(th) / k));
  const th2 = Math.asin(s);
  return {
    ratio: ratio * k,
    grade: Math.tan(th2) * 100,
    crr: (crr * Math.cos(th)) / (k * Math.cos(th2)),
    cw: cw / k ** 3,
  };
}

export class GarminSpeedSync {
  /** status: 'unknown' – jeszcze sprawdzamy, 'ok' – trenażer liczy prędkość z przełożenia, 'no' – nie. */
  constructor({ status = 'unknown', min = 0.5, max = 1.6 } = {}) {
    this.status = status;
    this.k = 1; // współczynnik wysyłany teraz do trenażera
    this.kTarget = 1; // wygładzony cel
    this.kChangedAt = -Infinity;
    this.min = min;
    this.max = max;
    this.scores = []; // sprawdzenia przy zmianie biegu: 1 = prędkość poszła za przełożeniem, 0 = nie
    this.hist = []; // ostatnie próbki { t, vc: prędkość/kadencja, r: wysłane przełożenie }
    this.pending = null;
  }

  /**
   * Próbka co tick. t [ms], dt [s], cadence [rpm], trainerKmh – prędkość z trenażera,
   * sentRatio – przełożenie wysłane do trenażera (z k), appSpeed – prędkość w aplikacji [m/s].
   * Zwraca true, gdy zmienił się współczynnik k (trzeba wysłać nowe parametry).
   */
  sample({ t, dt, cadence, trainerKmh, sentRatio, appSpeed, enabled = true }) {
    const v = trainerKmh / 3.6;
    if (cadence >= 50 && v >= 2) this.hist.push({ t, vc: v / cadence, r: sentRatio });
    while (this.hist.length && t - this.hist[0].t > 6000) this.hist.shift();
    this.checkShift(t);
    if (this.status !== 'ok' || !enabled) {
      this.kTarget = 1;
      return this.setK(1, t);
    }
    if (cadence >= 40 && v >= 2 && t - this.kChangedAt > 1500) {
      const vNominal = v / this.k; // prędkość, jaką trenażer pokazałby bez przeliczenia
      const target = Math.max(this.min, Math.min(this.max, appSpeed / vNominal));
      this.kTarget += (target - this.kTarget) * Math.min(1, dt / 5); // wygładzenie ~5 s
    }
    if (Math.abs(this.kTarget - this.k) / this.k > 0.025 && t - this.kChangedAt > 3000) {
      return this.setK(Math.round(this.kTarget * 100) / 100, t);
    }
    return false;
  }

  setK(k, t) {
    if (k === this.k) return false;
    this.k = k;
    this.kChangedAt = t;
    return true;
  }

  /** Zawodnik zmienił bieg (przełożenia wysłane do trenażera przed i po zmianie). */
  onShift(t, ratioBefore, ratioAfter) {
    const before = this.hist.filter((h) => t - h.t <= 1500 && h.r === ratioBefore);
    if (before.length < 3 || Math.abs(Math.log(ratioAfter / ratioBefore)) < 0.04) {
      this.pending = null;
      return;
    }
    this.pending = { t, ratioBefore, ratioAfter, vcBefore: mean(before.map((h) => h.vc)) };
  }

  checkShift(t) {
    const p = this.pending;
    if (!p || t - p.t < 3500) return;
    this.pending = null;
    const after = this.hist.filter((h) => h.t - p.t >= 1500 && h.t - p.t <= 3500 && h.r === p.ratioAfter);
    if (after.length < 3) return;
    const measured = Math.log(mean(after.map((h) => h.vc)) / p.vcBefore);
    this.scores.push(measured / Math.log(p.ratioAfter / p.ratioBefore));
    if (this.scores.length > 9) this.scores.shift();
    if (this.scores.length < 3) return;
    const med = median(this.scores);
    if (med > 0.7) this.status = 'ok';
    else if (med < 0.3) this.status = 'no';
  }
}
