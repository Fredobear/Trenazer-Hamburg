// Wirtualne biegi: 24 przełożenia takie jak w Zwift (0,75 … 5,49). Bieg 12 = 2,40 (≈ 34×14 na Zwift Cog).
// Te same wartości trenażer dostaje w protokole natywnych biegów, więc biegi „czują się” jak w Zwift.
export const GEAR_RATIOS = [
  0.75, 0.87, 0.99, 1.11, 1.23, 1.38, 1.53, 1.68, 1.86, 2.04, 2.22, 2.40,
  2.61, 2.82, 3.03, 3.24, 3.49, 3.74, 3.99, 4.24, 4.54, 4.84, 5.14, 5.49,
];
export const GEAR_COUNT = GEAR_RATIOS.length;
export const DEFAULT_GEAR = 11; // indeks biegu 12
export const WHEEL = 2.105; // m – obwód koła 700×25c

export const clampGear = (i) => Math.max(0, Math.min(GEAR_COUNT - 1, Math.round(Number(i) || 0)));

/** Prędkość [m/s] przy danej kadencji [obr/min] i przełożeniu. */
export const speedForCadence = (rpm, ratio) => (rpm / 60) * ratio * WHEEL;
