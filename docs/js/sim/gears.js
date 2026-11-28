// Wirtualne biegi: 24 przełożenia od 1,0 (np. 34×34) do 4,8 (np. 53×11), skok ~7%.
export const GEAR_COUNT = 24;
export const GEAR_MIN = 1.0;
export const GEAR_MAX = 4.8;
export const WHEEL = 2.105; // m – obwód koła 700×25c

export const GEAR_RATIOS = Array.from(
  { length: GEAR_COUNT },
  (_, i) => GEAR_MIN * (GEAR_MAX / GEAR_MIN) ** (i / (GEAR_COUNT - 1)),
);

export const clampGear = (i) => Math.max(0, Math.min(GEAR_COUNT - 1, i));

/** Prędkość [m/s] przy danej kadencji [obr/min] i przełożeniu. */
export const speedForCadence = (rpm, ratio) => (rpm / 60) * ratio * WHEEL;
