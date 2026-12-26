// Model fizyczny jazdy: prędkość wirtualna z mocy, nachylenia, masy i oporów.
export const G = 9.80665;

export const DEFAULT_PARAMS = {
  riderMass: 75, // kg
  bikeMass: 9, // kg
  cda: 0.25, // m² – pozycja czasowa
  crr: 0.004, // opór toczenia (dobry asfalt)
  rho: 1.2, // kg/m³ – gęstość powietrza (Hamburg, ~20°C, poziom morza)
};

export const totalMass = (p) => p.riderMass + p.bikeMass;

/** Siła oporu [N] przy prędkości v [m/s] i nachyleniu grade (ułamek). */
export function resistance(v, grade, p) {
  const th = Math.atan(grade);
  const m = totalMass(p);
  return m * G * (Math.sin(th) + p.crr * Math.cos(th)) + 0.5 * p.rho * p.cda * v * Math.abs(v);
}

/** Prędkość ustalona dla danej mocy (bisekcja) – do prognoz i testów. */
export function steadySpeed(power, grade, p) {
  let lo = 0, hi = 40;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (resistance(mid, grade, p) * mid > power) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export class BikePhysics {
  constructor(params = DEFAULT_PARAMS) {
    this.params = { ...params };
    this.v = 0;
  }

  setParams(p) { this.params = { ...this.params, ...p }; }

  /**
   * Krok symulacji. power [W] mierzona przez trenażer, grade (ułamek), dt [s].
   * vCap – ograniczenie prędkości (np. przed nawrotem), egzekwowane hamowaniem.
   */
  step(power, grade, dt, vCap = Infinity) {
    const p = this.params;
    const me = totalMass(p) + 1.5; // + bezwładność kół
    let rest = dt;
    while (rest > 1e-9) {
      const h = Math.min(0.05, rest);
      rest -= h;
      const drive = Math.max(0, power) / Math.max(this.v, 1.0); // przy ruszaniu siła ograniczona
      const a = (drive - resistance(this.v, grade, p)) / me;
      this.v = Math.max(0, this.v + a * h);
      if (this.v > vCap) this.v = Math.max(vCap, this.v - 3.0 * h); // hamowanie ~3 m/s²
    }
    return this.v;
  }
}

/** Czas [s] przejazdu trasy ze stałą mocą, z podjazdami i zwalnianiem przed zakrętami (krok 1 s, najwyżej 24 h). */
export function rideTime(route, power, params = DEFAULT_PARAMS) {
  const bike = new BikePhysics(params);
  let d = 0, t = 0;
  while (d < route.total && t < 86400) {
    d += bike.step(power, route.gradeAt(d), 1, route.speedCap(d));
    t++;
  }
  return t;
}
