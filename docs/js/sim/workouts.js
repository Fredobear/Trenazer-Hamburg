// Treningi mocy pod IRONMAN – trenażer sam trzyma zadaną moc (tryb ERG), zawodnik tylko kręci.
// Moc zapisana jako ułamek FTP. Tu: definicje treningów, budowa planu (czasy i nazwy odcinków),
// statystyki planu (IF, TSS) i przebieg treningu (postęp, średnie na odcinkach, wynik testu FTP).

export const CATEGORIES = [
  { id: 'wydolnosc', name: 'Wydolność', hint: 'baza tlenowa i tempo startowe IRONMAN' },
  { id: 'predkosc', name: 'Prędkość', hint: 'próg i VO2max – szybciej przy tym samym wysiłku' },
  { id: 'sila', name: 'Siła', hint: 'niska kadencja – mocniejsze nogi pod wiatr i na podjazdy' },
  { id: 'test', name: 'Test i regeneracja', hint: 'FTP, luźne kręcenie, aktywacja przed startem' },
];

/** Strefy mocy (Coggan): górna granica jako ułamek FTP. */
export const ZONES = [
  { max: 0.55, name: 'Z1 regeneracja', color: '#8b96a5' },
  { max: 0.75, name: 'Z2 wytrzymałość', color: '#4da3ff' },
  { max: 0.9, name: 'Z3 tempo', color: '#3ccf73' },
  { max: 1.05, name: 'Z4 próg', color: '#f2c94c' },
  { max: 1.2, name: 'Z5 VO2max', color: '#f2994a' },
  { max: Infinity, name: 'Z6 beztlenowa', color: '#eb5757' },
];

export function zoneIndex(f) {
  for (let i = 0; i < ZONES.length; i++) if (f <= ZONES[i].max + 1e-9) return i;
  return ZONES.length - 1;
}
export const zoneColor = (f) => ZONES[zoneIndex(f)].color;

// ---------- Zapis treningów ----------
// S – równa moc, R – moc narastająca/malejąca (minuty, ułamek FTP). kind: wu rozgrzewka, work interwał,
// rest przerwa, steady jazda równa, ramp stopień testu, cd schłodzenie. cad – zalecana kadencja [od, do].
const S = (min, p, o = {}) => ({ dur: Math.round(min * 60), from: p, to: p, ...o });
const R = (min, from, to, o = {}) => ({ dur: Math.round(min * 60), from, to, ...o });

/** n powtórzeń; make – kroki albo (k) => kroki; g – seria (krótkie odcinki liczone razem); dropLast – bez ostatniej przerwy. */
function rep(n, make, { g = null, dropLast = false } = {}) {
  const out = [];
  for (let k = 0; k < n; k++) {
    for (const s of typeof make === 'function' ? make(k) : make) out.push(g != null && s.g == null ? { ...s, g } : { ...s });
  }
  if (dropLast && out.at(-1)?.kind === 'rest') out.pop();
  return out;
}

const FUEL = 'Zjedz i napij się (60–90 g węglowodanów na godzinę)';
const WU = (min = 10, to = 0.65) => R(min, 0.45, to, { kind: 'wu' });
const CD = (min = 8) => R(min, 0.6, 0.45, { kind: 'cd' });
/** Rozgrzewka przed mocnymi interwałami (15 min): narastająco i dwa krótkie przyspieszenia. */
const WU_HARD = () => [
  R(8, 0.45, 0.7, { kind: 'wu' }),
  S(1, 1.0, { kind: 'wu', label: 'Przyspieszenie' }), S(2, 0.55, { kind: 'wu' }),
  S(1, 1.0, { kind: 'wu', label: 'Przyspieszenie' }), S(3, 0.55, { kind: 'wu' }),
];

const DEFS = [
  // ---------- Wydolność ----------
  {
    id: 'z2-60', cat: 'wydolnosc', name: 'Baza tlenowa Z2 – 60 min',
    desc: 'Spokojna jazda w 2. strefie – fundament wytrzymałości na 180 km. Oddychasz swobodnie i możesz rozmawiać. Najczęstszy trening w planie IRONMAN.',
    steps: [WU(), S(45, 0.68, { kind: 'steady', label: 'Strefa 2', cad: [85, 95], text: 'Równo i spokojnie – możesz rozmawiać' }), R(5, 0.6, 0.45, { kind: 'cd' })],
  },
  {
    id: 'z2-120', cat: 'wydolnosc', name: 'Długa jazda Z2 – 2 h',
    desc: 'Dwie godziny w 2. strefie z krótkimi wstawkami tempa startowego. Uczy oszczędzać glikogen i jeść na rowerze – co 25 minut przypomnienie o jedzeniu i piciu.',
    steps: [
      WU(),
      ...rep(4, [
        S(20, 0.68, { kind: 'steady', label: 'Strefa 2', cad: [85, 95], text: FUEL }),
        S(5, 0.76, { kind: 'steady', label: 'Tempo IRONMAN', text: 'W lemondce, w tempie startowym' }),
      ]),
      CD(10),
    ],
  },
  {
    id: 'im-3x20', cat: 'wydolnosc', name: 'Tempo IRONMAN 3×20 min',
    desc: 'Trzy długie odcinki z mocą, jaką pojedziesz w Hamburgu (75–80% FTP). Oswajasz tempo startowe, pozycję w lemondce i jedzenie w trakcie wysiłku.',
    steps: [
      WU(), S(5, 0.7, { kind: 'wu' }),
      ...rep(3, [S(20, 0.78, { kind: 'work', label: 'Tempo IRONMAN', cad: [85, 95], text: 'Tempo startowe – w lemondce, równo' }), S(5, 0.55, { kind: 'rest' })], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'im-sim', cat: 'wydolnosc', name: 'Symulacja IRONMAN – 3 h',
    desc: 'Generalna próba przed startem: 3 godziny narastająco od 72 do 78% FTP. Ćwicz jedzenie (przypomnienie co 20 minut), picie i pozycję dokładnie tak jak na zawodach.',
    steps: [
      R(15, 0.45, 0.68, { kind: 'wu' }),
      S(60, 0.72, { kind: 'work', label: 'Blok', remind: { every: 1200, text: FUEL } }),
      S(5, 0.6, { kind: 'rest' }),
      S(60, 0.75, { kind: 'work', label: 'Blok', remind: { every: 1200, text: FUEL } }),
      S(5, 0.6, { kind: 'rest' }),
      S(30, 0.78, { kind: 'work', label: 'Blok', text: 'Końcówka jak na zawodach – nie odpuszczaj', remind: { every: 1200, text: FUEL } }),
      R(5, 0.6, 0.45, { kind: 'cd' }),
    ],
  },
  {
    id: 'ss-2x20', cat: 'wydolnosc', name: 'Sweet spot 2×20 min',
    desc: 'Najwięcej efektu przy umiarkowanym zmęczeniu: 88–92% FTP. Podnosi próg i wytrzymałość, więc tempo IRONMAN staje się wyraźnie łatwiejsze.',
    steps: [WU(10, 0.75), ...rep(2, [S(20, 0.9, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), S(5, 0.55, { kind: 'rest' })], { dropLast: true }), CD(10)],
  },
  {
    id: 'ss-3x15', cat: 'wydolnosc', name: 'Sweet spot 3×15 min',
    desc: 'Krótsze odcinki sweet spot (90% FTP) – łatwiej utrzymać równą moc i pozycję. Dobry trening na środek tygodnia.',
    steps: [WU(10, 0.75), ...rep(3, [S(15, 0.9, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), S(5, 0.55, { kind: 'rest' })], { dropLast: true }), CD(5)],
  },
  // ---------- Prędkość ----------
  {
    id: 'ftp-4x10', cat: 'predkosc', name: 'Próg 4×10 min',
    desc: 'Interwały na progu (95–100% FTP). Podnoszą moc, którą utrzymasz przez godzinę – na zawodach ta sama prędkość kosztuje wtedy mniej sił.',
    steps: [...WU_HARD(), ...rep(4, [S(10, 0.98, { kind: 'work', label: 'Próg', cad: [85, 95] }), S(4, 0.55, { kind: 'rest' })], { dropLast: true }), CD()],
  },
  {
    id: 'ou-3x9', cat: 'predkosc', name: 'Over-under 3×9 min',
    desc: 'Zmiany tempa wokół progu: 2 minuty na 95% i 1 minuta na 108% FTP. Uczą „odpoczywać” w biegu – na podjazdach, pod wiatr i przy wyprzedzaniu.',
    steps: [
      ...WU_HARD(),
      ...rep(3, (k) => [
        ...rep(3, [S(2, 0.95, { kind: 'work', label: 'pod progiem' }), S(1, 1.08, { kind: 'work', label: 'nad progiem' })], { g: `s${k}` }),
        S(5, 0.55, { kind: 'rest' }),
      ], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'vo2-5x4', cat: 'predkosc', name: 'VO2max 5×4 min',
    desc: 'Pułap tlenowy: 4 minuty bardzo mocno (115% FTP), 4 minuty luźno. Podnosi „sufit” wydolności, więc rośnie też próg i prędkość przelotowa.',
    steps: [...WU_HARD(), ...rep(5, [S(4, 1.15, { kind: 'work', label: 'VO2max', cad: [90, 105] }), S(4, 0.5, { kind: 'rest' })], { dropLast: true }), CD()],
  },
  {
    id: 'vo2-3030', cat: 'predkosc', name: 'VO2max 30/30 – 3 serie',
    desc: 'Krótkie odcinki: 30 sekund mocno (125% FTP), 30 sekund luźno, 8 razy w serii. Dużo czasu przy VO2max, a mniej zmęczenia niż przy długich interwałach.',
    steps: [
      ...WU_HARD(),
      ...rep(3, (k) => [
        ...rep(8, [S(0.5, 1.25, { kind: 'work', cad: [95, 110] }), S(0.5, 0.5, { kind: 'rest' })], { g: `s${k}` }),
        S(5, 0.5, { kind: 'rest' }),
      ], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'cad-spin', cat: 'predkosc', name: 'Szybkie nogi – kadencja',
    desc: 'Minuta na wysokiej kadencji (105–115 obr./min), minuta spokojnie – 5 razy w serii. Płynny, ekonomiczny obrót korbą to mniej siły na każdy obrót i świeższe nogi na maraton.',
    steps: [
      WU(),
      ...rep(3, (k) => [
        ...rep(5, [S(1, 0.7, { kind: 'work', label: 'szybko', cad: [105, 115] }), S(1, 0.6, { kind: 'rest', cad: [85, 90] })], { g: `s${k}` }),
        S(3, 0.55, { kind: 'rest' }),
      ], { dropLast: true }),
      CD(7),
    ],
  },
  // ---------- Siła ----------
  {
    id: 'str-3x15', cat: 'sila', name: 'Siła: tempo 3×15 min na 60 obr./min',
    desc: 'Klasyka siły w triathlonie: tempo (80% FTP) na niskiej kadencji. Mocniejsze nogi na długie płaskie odcinki i jazdę pod wiatr – bez ciężarów na siłowni.',
    steps: [
      WU(10, 0.7),
      ...rep(3, [
        S(15, 0.8, { kind: 'work', label: 'Niska kadencja', cad: [55, 65], text: 'Siła z nóg, spokojny tułów, siedź w siodle' }),
        S(5, 0.55, { kind: 'rest', cad: [90, 100], text: 'Luźno i szybko' }),
      ], { dropLast: true }),
      CD(5),
    ],
  },
  {
    id: 'str-5x6', cat: 'sila', name: 'Siła: podjazdy 5×6 min na 55 obr./min',
    desc: 'Jak długi podjazd na ciężkim biegu: 88% FTP przy 50–60 obr./min. Buduje siłę na pedale i odporność mięśni na zmęczenie.',
    steps: [
      WU(10, 0.7), S(2, 0.75, { kind: 'wu' }),
      ...rep(5, [
        S(6, 0.88, { kind: 'work', label: 'Podjazd', cad: [50, 60], text: 'Jak długi podjazd – siedź w siodle, pchaj całą stopą' }),
        S(4, 0.55, { kind: 'rest', cad: [90, 100] }),
      ], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'str-8x1', cat: 'sila', name: 'Siła maksymalna 8×1 min',
    desc: 'Krótkie, ciężkie odcinki na niskiej kadencji (115% FTP przy 50–60 obr./min). Siła, która przydaje się przy ruszaniu, na podjazdach i hopkach.',
    steps: [
      ...WU_HARD(),
      ...rep(8, [S(1, 1.15, { kind: 'work', label: 'Siła', cad: [50, 60], text: 'Mocno, niska kadencja' }), S(3, 0.55, { kind: 'rest', cad: [85, 95] })], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'str-contrast', cat: 'sila', name: 'Siła i rytm 4×(5+5 min)',
    desc: 'Ta sama moc (85% FTP) raz na niskiej (55–65), raz na wysokiej kadencji (95–105). Uczysz się zmieniać rytm bez straty mocy – jak na podjazdach, pod wiatr i po nawrotach.',
    steps: [
      WU(10, 0.7),
      ...rep(4, [
        S(5, 0.85, { kind: 'work', label: 'Niska kadencja', cad: [55, 65] }),
        S(5, 0.85, { kind: 'work', label: 'Wysoka kadencja', cad: [95, 105] }),
        S(3, 0.55, { kind: 'rest' }),
      ], { dropLast: true }),
      CD(7),
    ],
  },
  // ---------- Test i regeneracja ----------
  {
    id: 'ramp', cat: 'test', test: 'ramp', name: 'Test FTP – rampa',
    desc: 'Co minutę moc rośnie o 6% FTP, aż nie utrzymasz kadencji. FTP = 75% najlepszej minuty – zapiszesz je jednym przyciskiem. Rób go wypoczęty: od FTP liczą się wszystkie treningi.',
    steps: [
      S(3, 0.4, { kind: 'wu' }),
      S(2, 0.45, { kind: 'wu', text: 'Za chwilę test: kręć 85–95 obr./min aż do odmowy' }),
      ...Array.from({ length: 28 }, (_, k) => S(1, Math.round((0.5 + 0.06 * k) * 100) / 100, { kind: 'ramp', cad: [85, 95] })),
      S(5, 0.4, { kind: 'cd' }),
    ],
  },
  {
    id: 'rec-40', cat: 'test', name: 'Regeneracja 40 min',
    desc: 'Luźne kręcenie (50% FTP, wysoka kadencja) po ciężkim dniu. Przyspiesza regenerację – bez ambicji!',
    steps: [R(5, 0.4, 0.5, { kind: 'wu' }), S(30, 0.52, { kind: 'steady', label: 'Luźno', cad: [90, 100], text: 'Lekko, wysoka kadencja' }), R(5, 0.5, 0.4, { kind: 'cd' })],
  },
  {
    id: 'opener', cat: 'test', name: 'Aktywacja przed startem – 35 min',
    desc: 'Dzień lub dwa przed zawodami: krótko, z kilkoma przyspieszeniami. Nogi zostają świeże, a organizm „obudzony” na start.',
    steps: [
      WU(), S(5, 0.75, { kind: 'steady', label: 'Tempo IRONMAN' }),
      ...rep(3, [S(1, 1.0, { kind: 'work', label: 'Próg' }), S(2, 0.55, { kind: 'rest' })]),
      ...rep(3, [S(1 / 3, 1.3, { kind: 'work', label: 'Przyspieszenie', cad: [100, 110] }), S(5 / 3, 0.5, { kind: 'rest' })], { dropLast: true }),
      R(20 / 3, 0.55, 0.45, { kind: 'cd' }),
    ],
  },
];

const KIND_NAME = { wu: 'Rozgrzewka', cd: 'Schłodzenie', rest: 'Przerwa', steady: 'Jazda równa', work: 'Interwał' };

/** Statystyki planu: NP jako ułamek FTP (= IF), TSS, czas [s]. Średnia krocząca 30 s jak przy NP. */
function planStats(steps) {
  const fr = [];
  for (const s of steps) for (let k = 0; k < s.dur; k++) fr.push(s.from + (s.to - s.from) * ((k + 0.5) / s.dur));
  let sum = 0, acc = 0, n = 0;
  for (let i = 0; i < fr.length; i++) {
    sum += fr[i];
    if (i >= 30) sum -= fr[i - 30];
    if (i >= 29) { acc += (sum / 30) ** 4; n++; }
  }
  const np = n ? (acc / n) ** 0.25 : 0;
  return { dur: fr.length, np, tss: (fr.length / 3600) * np * np * 100 };
}

/** Plan treningu: odcinki z czasem startu i nazwą, długość, IF i TSS. */
export function buildWorkout(def) {
  let t = 0;
  const steps = def.steps.map((s, i) => {
    const st = {
      i, start: t, dur: s.dur, from: s.from, to: s.to, kind: s.kind || 'steady',
      cad: s.cad || null, text: s.text || '', remind: s.remind || null, g: s.g ?? null, label: s.label || '',
    };
    t += s.dur;
    return st;
  });
  // Nazwy: serie krótkich odcinków („Seria 2/3 · 5/8”), interwały numerowane w obrębie nazwy („Próg 2/4”).
  const groups = [...new Set(steps.filter((s) => s.g != null).map((s) => s.g))];
  const count = new Map();
  for (const s of steps) {
    if (s.kind === 'work' && s.g == null) {
      const n = s.label || KIND_NAME.work;
      count.set(n, (count.get(n) || 0) + 1);
    }
  }
  const seen = new Map();
  let ramp = 0;
  for (const s of steps) {
    if (s.g != null) {
      const inSet = steps.filter((x) => x.g === s.g && x.kind === 'work');
      s.set = `Seria ${groups.indexOf(s.g) + 1}/${groups.length}`;
      s.name = s.kind === 'work'
        ? `${s.set} · ${inSet.indexOf(s) + 1}/${inSet.length}${s.label ? ` · ${s.label}` : ''}`
        : `${s.set} · przerwa`;
    } else if (s.kind === 'work') {
      const n = s.label || KIND_NAME.work;
      const k = (seen.get(n) || 0) + 1;
      seen.set(n, k);
      s.name = count.get(n) > 1 ? `${n} ${k}/${count.get(n)}` : n;
    } else if (s.kind === 'ramp') {
      s.name = `Stopień ${++ramp}`;
    } else {
      s.name = s.label || KIND_NAME[s.kind] || 'Jazda';
    }
  }
  // Test do odmowy: statystyki dla typowego przebiegu (koniec rampy ok. 120% FTP).
  const st = planStats(def.test === 'ramp' ? steps.filter((s) => s.kind !== 'ramp' || s.from <= 1.2) : steps);
  return {
    id: def.id, cat: def.cat, name: def.name, desc: def.desc, test: def.test || null,
    steps, total: t, typical: st.dur, if: st.np, tss: st.tss,
    max: Math.max(...steps.map((s) => Math.max(s.from, s.to))),
  };
}

const cache = new Map();
/** Gotowy plan treningu (albo null). */
export function getWorkout(id) {
  if (!cache.has(id)) {
    const def = DEFS.find((d) => d.id === id);
    if (!def) return null;
    cache.set(id, buildWorkout(def));
  }
  return cache.get(id);
}
export const listWorkouts = () => DEFS.map((d) => getWorkout(d.id));

/** Indeks odcinka w chwili t [s] od startu treningu. */
export function stepIndexAt(plan, t) {
  const s = plan.steps;
  let lo = 0, hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].start <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Cel w chwili t jako ułamek FTP (bez intensywności). */
export function fracAt(plan, t) {
  const s = plan.steps[stepIndexAt(plan, t)];
  const x = Math.max(0, Math.min(1, (t - s.start) / s.dur));
  return s.from + (s.to - s.from) * x;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * Przebieg treningu: czas, intensywność (przyciski −/+ zmieniają cele o 2%, poza testem), średnie
 * na każdym odcinku do podsumowania, najlepsza minuta i wynik testu FTP (rampa).
 */
export class WorkoutRun {
  constructor(plan) {
    this.plan = plan;
    this.t = 0; // czas treningu [s]
    this.intensity = 1;
    this.stats = {}; // { [indeks odcinka]: { t, e, te, hr, hrT, cad, cadT } } – czas, energia, energia celu, tętno, kadencja
    this.bins = []; // średnia moc w kolejnych sekundach (ostatnie 60)
    this.acc = { e: 0, t: 0 };
    this.best60 = 0;
    this.failFor = 0;
    this.rampEnded = false;
    this.result = null; // test: { best60, ftp }
  }

  get done() { return this.t >= this.plan.total - 1e-6; }
  get index() { return stepIndexAt(this.plan, this.t); }
  get step() { return this.plan.steps[this.index]; }
  get next() { return this.plan.steps[this.index + 1] || null; }
  /** Sekundy do końca bieżącego odcinka. */
  get left() { const s = this.step; return Math.max(0, s.start + s.dur - this.t); }
  /** Mnożnik celów: intensywność, w teście zawsze 100%. */
  get scale() { return this.plan.test ? 1 : this.intensity; }

  /** Cel jako ułamek FTP (z intensywnością) w chwili t. */
  frac(t = this.t) { return fracAt(this.plan, t) * this.scale; }

  setIntensity(x) {
    this.intensity = clamp(Math.round(x * 100) / 100, 0.5, 1.3);
    return this.intensity;
  }

  /** Średnia moc w bieżącym odcinku (albo null na jego początku). */
  stepAvg() {
    const st = this.stats[this.index];
    return st && st.t >= 3 ? st.e / st.t : null;
  }

  /**
   * Krok czasu dt [s] w trakcie jazdy. targetW – cel w tej chwili [W] (do porównania w podsumowaniu).
   * Zwraca { done, rampEnded }: koniec treningu i koniec rampy w teście FTP.
   */
  update({ dt, power = 0, hr = 0, cadence = 0, targetW = 0 }) {
    const ev = { done: false, rampEnded: false };
    if (this.done || !(dt > 0)) { ev.done = this.done; return ev; }
    const st = (this.stats[this.index] ||= { t: 0, e: 0, te: 0, hr: 0, hrT: 0, cad: 0, cadT: 0 });
    st.t += dt;
    st.e += power * dt;
    st.te += targetW * dt;
    if (hr > 0) { st.hr += hr * dt; st.hrT += dt; }
    if (cadence > 0) { st.cad += cadence * dt; st.cadT += dt; }
    this.binPower(power, dt);
    const wasEnded = this.rampEnded;
    if (!(this.plan.test === 'ramp' && !this.rampEnded && this.rampCheck(dt, power, cadence, targetW))) {
      this.t = Math.min(this.plan.total, this.t + dt);
    }
    // Rampa przejechana do końca (bez odmowy) – też wynik.
    if (this.plan.test === 'ramp' && !this.rampEnded && this.step.kind === 'cd') this.finishRamp();
    ev.rampEnded = !wasEnded && this.rampEnded;
    ev.done = this.done;
    return ev;
  }

  /** Test: kadencja < 50 albo moc < 70% celu przez 5 s (po pierwszej minucie rampy) = odmowa → schłodzenie. */
  rampCheck(dt, power, cadence, targetW) {
    if (this.step.kind !== 'ramp') return false;
    const bad = cadence < 50 || (targetW > 0 && power < 0.7 * targetW);
    this.failFor = bad ? this.failFor + dt : Math.max(0, this.failFor - 2 * dt);
    const first = this.plan.steps.find((x) => x.kind === 'ramp');
    if (this.failFor < 5 || this.t - first.start < 60) return false;
    this.finishRamp();
    const cd = this.plan.steps.find((x) => x.kind === 'cd' && x.start > first.start);
    this.t = cd ? cd.start : this.plan.total;
    return true;
  }

  /** Wynik testu: FTP = 75% najlepszej minuty. */
  finishRamp() {
    this.rampEnded = true;
    const best = Math.round(this.best60);
    this.result = best > 0 ? { best60: best, ftp: Math.round(best * 0.75) } : null;
  }

  /** Najlepsza minuta: średnia z 60 kolejnych sekund. */
  binPower(power, dt) {
    this.acc.e += power * dt;
    this.acc.t += dt;
    if (this.acc.t < 1) return;
    this.bins.push(this.acc.e / this.acc.t);
    this.acc = { e: 0, t: 0 };
    if (this.bins.length > 60) this.bins.shift();
    if (this.bins.length === 60) {
      const avg = this.bins.reduce((a, b) => a + b, 0) / 60;
      if (avg > this.best60) this.best60 = avg;
    }
  }

  /** Odcinki do podsumowania: interwały (serie krótkich odcinków razem) i jazda równa. */
  summary() {
    const rows = [];
    const byKey = new Map();
    for (const s of this.plan.steps) {
      if (s.kind !== 'work' && s.kind !== 'steady') continue;
      const st = this.stats[s.i];
      if (!st || st.t < 5) continue;
      const key = s.g != null ? `g:${s.g}` : `s:${s.i}`;
      let r = byKey.get(key);
      if (!r) {
        r = { name: s.g != null ? s.set : s.name, t: 0, e: 0, te: 0, hr: 0, hrT: 0, cad: 0, cadT: 0 };
        byKey.set(key, r);
        rows.push(r);
      }
      for (const k of ['t', 'e', 'te', 'hr', 'hrT', 'cad', 'cadT']) r[k] += st[k];
    }
    return rows.map((r) => ({
      name: r.name, time: r.t, target: r.te / r.t, power: r.e / r.t,
      hr: r.hrT ? r.hr / r.hrT : 0, cad: r.cadT ? r.cad / r.cadT : 0,
    }));
  }

  toJSON() {
    const { plan, ...rest } = this;
    return { ...rest, id: plan.id };
  }

  static fromJSON(plan, obj) {
    const r = new WorkoutRun(plan);
    for (const k of Object.keys(r)) if (k !== 'plan' && obj?.[k] !== undefined) r[k] = obj[k];
    return r;
  }
}
