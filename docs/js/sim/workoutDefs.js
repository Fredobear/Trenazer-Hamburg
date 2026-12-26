// Baza treningów mocy pod IRONMAN. Moc zapisana jako ułamek FTP, czas w minutach.
// Nazwy odcinków, czasy startu, IF i TSS liczy workouts.js.

export const CATEGORIES = [
  { id: 'wydolnosc', name: 'Wydolność', hint: 'baza tlenowa, tempo i sweet spot' },
  { id: 'start', name: 'Tempo startowe', hint: 'moc, z którą pojedziesz 180 km w Hamburgu' },
  { id: 'predkosc', name: 'Prędkość', hint: 'próg i VO2max – szybciej przy tym samym wysiłku' },
  { id: 'sila', name: 'Siła', hint: 'niska kadencja – mocniejsze nogi pod wiatr i na podjazdy' },
  { id: 'kadencja', name: 'Kadencja', hint: 'płynny, szybki obrót – świeższe nogi na maraton' },
  { id: 'test', name: 'Test i regeneracja', hint: 'FTP, luźne kręcenie, aktywacja przed startem' },
];

// ---------- Zapis odcinków ----------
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

/** n serii: w każdej `reps` razy kroki `inner`, między seriami przerwa. */
const sets = (n, reps, inner, rest) => rep(n, (k) => [...rep(reps, inner, { g: `s${k}` }), rest], { dropLast: true });

const FUEL = 'Zjedz i napij się (60–90 g węglowodanów na godzinę)';
const FUEL_20 = { every: 1200, text: FUEL };
const WU = (min = 10, to = 0.65) => R(min, 0.45, to, { kind: 'wu' });
const CD = (min = 8) => R(min, 0.6, 0.45, { kind: 'cd' });
const REST = (min, o = {}) => S(min, 0.55, { kind: 'rest', ...o });
const EASY = (min) => S(min, 0.5, { kind: 'rest' });
/** Rozgrzewka przed mocnymi interwałami (15 min): narastająco i dwa krótkie przyspieszenia. */
const WU_HARD = () => [
  R(8, 0.45, 0.7, { kind: 'wu' }),
  S(1, 1.0, { kind: 'wu', label: 'Przyspieszenie' }), S(2, 0.55, { kind: 'wu' }),
  S(1, 1.0, { kind: 'wu', label: 'Przyspieszenie' }), S(3, 0.55, { kind: 'wu' }),
];
/** Krótka rozgrzewka (10 min) do treningów ekspresowych. */
const WU_SHORT = () => [R(6, 0.45, 0.75, { kind: 'wu' }), S(1, 1.0, { kind: 'wu', label: 'Przyspieszenie' }), S(3, 0.55, { kind: 'wu' })];

const SPIN = { cad: [90, 100], text: 'Luźno i szybko' };

export const DEFS = [
  // ---------- Wydolność ----------
  {
    id: 'z2-45', cat: 'wydolnosc', lvl: 1, name: 'Baza tlenowa – 45 min',
    desc: 'Krótka, spokojna jazda w 2. strefie na dzień z małą ilością czasu albo po bieganiu. Oddychasz swobodnie i możesz rozmawiać.',
    steps: [WU(8), S(32, 0.68, { kind: 'steady', label: 'Strefa 2', cad: [85, 95], text: 'Równo i spokojnie – możesz rozmawiać' }), CD(5)],
  },
  {
    id: 'z2-60', cat: 'wydolnosc', lvl: 1, name: 'Baza tlenowa – 60 min',
    desc: 'Spokojna jazda w 2. strefie – fundament wytrzymałości na 180 km. Oddychasz swobodnie i możesz rozmawiać. Najczęstszy trening w planie IRONMAN.',
    steps: [WU(), S(45, 0.68, { kind: 'steady', label: 'Strefa 2', cad: [85, 95], text: 'Równo i spokojnie – możesz rozmawiać' }), CD(5)],
  },
  {
    id: 'z2-75p', cat: 'wydolnosc', lvl: 2, name: 'Baza narastająco – 75 min',
    desc: 'Moc rośnie co kwadrans od 62 do 76% FTP. Uczy spokojnego początku i mocnego końca – tak wygląda dobrze rozegrany IRONMAN.',
    steps: [WU(), S(15, 0.62, { kind: 'work', label: 'Kwadrans' }), S(15, 0.67, { kind: 'work', label: 'Kwadrans' }),
      S(15, 0.72, { kind: 'work', label: 'Kwadrans' }), S(13, 0.76, { kind: 'work', label: 'Kwadrans', text: 'Ostatni i najmocniejszy – równo do końca' }), CD(7)],
  },
  {
    id: 'z2-90', cat: 'wydolnosc', lvl: 2, name: 'Baza tlenowa – 90 min',
    desc: 'Półtorej godziny równej 2. strefy. Wydłuża czas, w którym organizm spala głównie tłuszcz – przypomnienie o jedzeniu co 25 minut.',
    steps: [WU(), S(72, 0.68, { kind: 'steady', label: 'Strefa 2', cad: [85, 95], text: 'Równo i spokojnie', remind: { every: 1500, text: FUEL } }), CD()],
  },
  {
    id: 'z2-120', cat: 'wydolnosc', lvl: 3, name: 'Długa jazda – 2 h',
    desc: 'Dwie godziny w 2. strefie z krótkimi wstawkami tempa startowego. Uczy oszczędzać glikogen i jeść na rowerze – co 25 minut przypomnienie.',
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
    id: 'z2-180', cat: 'wydolnosc', lvl: 4, name: 'Długa jazda – 3 h',
    desc: 'Najdłuższa jazda bazowa: trzy godziny w 2. strefie, a co 25 minut pięć minut „pod wiatr” na niższej kadencji. Buduje głowę i siodło na dzień startu.',
    steps: [
      WU(15),
      ...rep(5, [
        S(25, 0.68, { kind: 'steady', label: 'Strefa 2', cad: [85, 95], text: FUEL }),
        S(5, 0.8, { kind: 'steady', label: 'Pod wiatr', cad: [70, 80], text: 'Niska pozycja, spokojny oddech' }),
      ]),
      CD(15),
    ],
  },
  {
    id: 'tempo-3x12', cat: 'wydolnosc', lvl: 2, name: 'Tempo 3×12 min',
    desc: 'Trzy odcinki w 3. strefie (82% FTP). Wyraźnie szybciej niż baza, a następnego dnia nadal możesz trenować.',
    steps: [WU(10, 0.7), ...rep(3, [S(12, 0.82, { kind: 'work', label: 'Tempo', cad: [85, 95] }), REST(4)], { dropLast: true }), CD(6)],
  },
  {
    id: 'tempo-2x25', cat: 'wydolnosc', lvl: 3, name: 'Tempo 2×25 min',
    desc: 'Dłuższe odcinki w 3. strefie. Uczą trzymać równą moc, gdy nogi zaczynają się męczyć – pomost między bazą a sweet spotem.',
    steps: [WU(10, 0.7), ...rep(2, [S(25, 0.82, { kind: 'work', label: 'Tempo', cad: [85, 95] }), REST(5)], { dropLast: true }), CD(5)],
  },
  {
    id: 'ex-ss', cat: 'wydolnosc', lvl: 2, name: 'Ekspres: sweet spot 2×10 min',
    desc: 'Konkretny trening w 35 minut, gdy dzień jest napięty: dwa odcinki po 10 minut na 91% FTP i krótka rozgrzewka.',
    steps: [WU(6, 0.75), ...rep(2, [S(10, 0.91, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), REST(3)], { dropLast: true }), CD(6)],
  },
  {
    id: 'ss-3x10', cat: 'wydolnosc', lvl: 2, name: 'Sweet spot 3×10 min',
    desc: 'Pierwszy krok do sweet spotu: 90% FTP w dziesięciominutowych porcjach. Dużo bodźca, umiarkowane zmęczenie.',
    steps: [WU(10, 0.75), ...rep(3, [S(10, 0.9, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), REST(4)], { dropLast: true }), CD(7)],
  },
  {
    id: 'ss-3x15', cat: 'wydolnosc', lvl: 3, name: 'Sweet spot 3×15 min',
    desc: 'Trzy odcinki na 90% FTP – łatwiej utrzymać równą moc i pozycję niż w dłuższych blokach. Dobry trening na środek tygodnia.',
    steps: [WU(10, 0.75), ...rep(3, [S(15, 0.9, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), REST(5)], { dropLast: true }), CD(5)],
  },
  {
    id: 'ss-2x20', cat: 'wydolnosc', lvl: 3, name: 'Sweet spot 2×20 min',
    desc: 'Najwięcej efektu przy umiarkowanym zmęczeniu: 90% FTP. Podnosi próg i wytrzymałość, więc tempo IRONMAN staje się wyraźnie łatwiejsze.',
    steps: [WU(10, 0.75), ...rep(2, [S(20, 0.9, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), REST(5)], { dropLast: true }), CD(10)],
  },
  {
    id: 'ss-burst', cat: 'wydolnosc', lvl: 3, name: 'Sweet spot ze zrywami 3×12 min',
    desc: 'Równe 88% FTP, a co trzy minuty 15 sekund mocniej. Uczy odpoczywać w biegu po wyprzedzaniu, podmuchu wiatru albo wyjściu z zakrętu.',
    steps: [
      WU(10, 0.75),
      ...sets(3, 4, [S(2.75, 0.88, { kind: 'work', label: 'sweet spot', cad: [85, 95] }), S(0.25, 1.2, { kind: 'work', label: 'zryw' })], REST(4)),
      CD(6),
    ],
  },
  {
    id: 'ss-3x20', cat: 'wydolnosc', lvl: 4, name: 'Sweet spot 3×20 min',
    desc: 'Godzina pracy na 89% FTP. Mocny trening wytrzymałości na środek przygotowań – zjedz coś przed i w trakcie.',
    steps: [WU(10, 0.75), ...rep(3, [S(20, 0.89, { kind: 'work', label: 'Sweet spot', cad: [85, 95] }), REST(5)], { dropLast: true }), CD(10)],
  },
  {
    id: 'ss-2x30', cat: 'wydolnosc', lvl: 4, name: 'Sweet spot 2×30 min',
    desc: 'Dwa półgodzinne bloki na 88% FTP. Długie, nieprzerwane trzymanie mocy w lemondce – bardzo podobne do wysiłku na zawodach.',
    steps: [WU(10, 0.75), ...rep(2, [S(30, 0.88, { kind: 'work', label: 'Sweet spot', cad: [85, 95], text: 'W lemondce, równo' }), REST(6)], { dropLast: true }), CD(9)],
  },
  // ---------- Tempo startowe ----------
  {
    id: 'im-4x15', cat: 'start', lvl: 2, name: 'Tempo startowe 4×15 min',
    desc: 'Oswojenie z mocą na zawody w kwadransach: 76% FTP z krótkimi przerwami. Dobry początek przygotowań do długich odcinków.',
    steps: [WU(), ...rep(4, [S(15, 0.76, { kind: 'work', label: 'Tempo IRONMAN', cad: [85, 95], text: 'W lemondce, równo' }), REST(3)], { dropLast: true }), CD(6)],
  },
  {
    id: 'im-3x20', cat: 'start', lvl: 3, name: 'Tempo startowe 3×20 min',
    desc: 'Trzy długie odcinki z mocą, jaką pojedziesz w Hamburgu (75–80% FTP). Oswajasz tempo, pozycję w lemondce i jedzenie w trakcie wysiłku.',
    steps: [
      WU(), S(5, 0.7, { kind: 'wu' }),
      ...rep(3, [S(20, 0.78, { kind: 'work', label: 'Tempo IRONMAN', cad: [85, 95], text: 'Tempo startowe – w lemondce, równo' }), REST(5)], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'im-2x40', cat: 'start', lvl: 4, name: 'Tempo startowe 2×40 min',
    desc: 'Dwa bloki po 40 minut na 77% FTP bez schodzenia z lemondki. Sprawdzian pozycji, siodła i żołądka przed długą symulacją.',
    steps: [WU(12), ...rep(2, [S(40, 0.77, { kind: 'work', label: 'Tempo IRONMAN', cad: [85, 95], text: 'W lemondce, jedz i pij jak na zawodach', remind: FUEL_20 }), REST(5)], { dropLast: true }), CD()],
  },
  {
    id: 'im-wind', cat: 'start', lvl: 3, name: 'Wał Łaby: pod wiatr i z wiatrem',
    desc: 'Na wale za Hamburgiem wiatr zmienia się z kierunkiem drogi: 6 minut pod wiatr (84% FTP), 6 minut z wiatrem (70%). Uczysz się pilnować wysiłku, nie prędkości.',
    steps: [
      WU(10, 0.7),
      ...rep(5, [
        S(6, 0.84, { kind: 'work', label: 'Pod wiatr', cad: [75, 85], text: 'Nisko w lemondce, nie walcz z prędkością' }),
        S(6, 0.7, { kind: 'work', label: 'Z wiatrem', cad: [90, 100], text: 'Odpocznij, trzymaj rytm' }),
      ]),
      CD(),
    ],
  },
  {
    id: 'im-corners', cat: 'start', lvl: 3, name: 'Zakręty Hamburga 3×15 min',
    desc: 'Na pętli jest 25 ostrych zakrętów i po każdym trzeba się rozpędzić. Co 90 sekund 15 sekund mocniej (115% FTP) i z powrotem do tempa startowego.',
    steps: [
      WU(10, 0.7),
      ...sets(3, 10, [S(1.25, 0.76, { kind: 'work', label: 'tempo' }), S(0.25, 1.15, { kind: 'work', label: 'wyjście z zakrętu' })], REST(5)),
      CD(7),
    ],
  },
  {
    id: 'im-70', cat: 'start', lvl: 3, name: 'Tempo połówki 3×15 min',
    desc: 'Moc jak na dystansie 70.3 (85% FTP). Po takich odcinkach tempo pełnego IRONMANA wydaje się spokojne.',
    steps: [WU(10, 0.7), ...rep(3, [S(15, 0.85, { kind: 'work', label: 'Tempo 70.3', cad: [85, 95] }), REST(5)], { dropLast: true }), CD(7)],
  },
  {
    id: 'brick', cat: 'start', lvl: 3, name: 'Zakładka: rower przed biegiem – 70 min',
    desc: 'Tempo startowe, mocniejsze 10 minut i szybka kadencja na koniec. Buty biegowe postaw przy trenażerze – po zejściu od razu 15–20 minut biegu.',
    steps: [
      WU(), S(40, 0.76, { kind: 'steady', label: 'Tempo IRONMAN', cad: [85, 95], text: 'Tempo startowe' }),
      S(10, 0.82, { kind: 'steady', label: 'Mocniej' }),
      S(5, 0.7, { kind: 'steady', label: 'Szybkie nogi', cad: [95, 105], text: 'Rozkręć nogi przed biegiem' }), CD(5),
    ],
  },
  {
    id: 'im-finish', cat: 'start', lvl: 4, name: 'Mocna końcówka – 2 h',
    desc: 'Godzina spokojnie, a potem dwa razy 15 minut na 84% FTP na zmęczonych nogach. Tego brakuje po 150. kilometrze.',
    steps: [
      WU(), S(60, 0.7, { kind: 'steady', label: 'Spokojnie', cad: [85, 95], text: FUEL, remind: FUEL_20 }),
      ...rep(2, [S(15, 0.84, { kind: 'work', label: 'Mocna końcówka', cad: [85, 95] }), REST(5)], { dropLast: true }), CD(15),
    ],
  },
  {
    id: 'im-sim', cat: 'start', lvl: 5, name: 'Symulacja IRONMAN – 3 h',
    desc: 'Próba przed startem: 3 godziny narastająco od 72 do 78% FTP. Ćwicz jedzenie (przypomnienie co 20 minut), picie i pozycję dokładnie tak jak na zawodach.',
    steps: [
      R(15, 0.45, 0.68, { kind: 'wu' }),
      S(60, 0.72, { kind: 'work', label: 'Blok', remind: FUEL_20 }),
      S(5, 0.6, { kind: 'rest' }),
      S(60, 0.75, { kind: 'work', label: 'Blok', remind: FUEL_20 }),
      S(5, 0.6, { kind: 'rest' }),
      S(30, 0.78, { kind: 'work', label: 'Blok', text: 'Końcówka jak na zawodach – nie odpuszczaj', remind: FUEL_20 }),
      CD(5),
    ],
  },
  {
    id: 'im-sim4', cat: 'start', lvl: 5, name: 'Symulacja IRONMAN – 4 h',
    desc: 'Generalna próba 4–6 tygodni przed zawodami: cztery godziny od 72 do 77% FTP z pełnym planem jedzenia. Po niej zaplanuj dwa lekkie dni.',
    steps: [
      R(15, 0.45, 0.68, { kind: 'wu' }),
      S(75, 0.72, { kind: 'work', label: 'Blok', remind: FUEL_20 }),
      S(5, 0.6, { kind: 'rest' }),
      S(75, 0.75, { kind: 'work', label: 'Blok', remind: FUEL_20 }),
      S(5, 0.6, { kind: 'rest' }),
      S(55, 0.77, { kind: 'work', label: 'Blok', text: 'Końcówka jak na zawodach – nie odpuszczaj', remind: FUEL_20 }),
      CD(10),
    ],
  },
  // ---------- Prędkość ----------
  {
    id: 'ex-prog', cat: 'predkosc', lvl: 3, name: 'Ekspres: próg 3×6 min',
    desc: 'Czterdzieści minut z konkretem: trzy odcinki po 6 minut na 100% FTP. Podtrzymuje próg w tygodniu, w którym brakuje czasu.',
    steps: [...WU_SHORT(), ...rep(3, [S(6, 1.0, { kind: 'work', label: 'Próg', cad: [85, 95] }), REST(3)], { dropLast: true }), CD(6)],
  },
  {
    id: 'ex-vo2', cat: 'predkosc', lvl: 3, name: 'Ekspres: 30/30 – 35 min',
    desc: 'Dwie serie po osiem powtórzeń: 30 sekund mocno (125% FTP), 30 sekund luźno. Najkrótsza droga do treningu pułapu tlenowego.',
    steps: [...WU_SHORT(), ...sets(2, 8, [S(0.5, 1.25, { kind: 'work', cad: [95, 110] }), EASY(0.5)], EASY(4)), CD(5)],
  },
  {
    id: 'ftp-5x5', cat: 'predkosc', lvl: 2, name: 'Próg 5×5 min',
    desc: 'Pierwszy trening progowy po przerwie albo po bazie: 100% FTP w krótkich porcjach, z przerwą równą połowie odcinka.',
    steps: [...WU_HARD(), ...rep(5, [S(5, 1.0, { kind: 'work', label: 'Próg', cad: [85, 95] }), REST(2.5)], { dropLast: true }), CD()],
  },
  {
    id: 'ftp-4x10', cat: 'predkosc', lvl: 3, name: 'Próg 4×10 min',
    desc: 'Interwały na progu (98% FTP). Podnoszą moc, którą utrzymasz przez godzinę – na zawodach ta sama prędkość kosztuje wtedy mniej sił.',
    steps: [...WU_HARD(), ...rep(4, [S(10, 0.98, { kind: 'work', label: 'Próg', cad: [85, 95] }), REST(4)], { dropLast: true }), CD()],
  },
  {
    id: 'ftp-3x12', cat: 'predkosc', lvl: 3, name: 'Próg 3×12 min',
    desc: 'Trochę dłuższe odcinki na 97% FTP. Równy oddech, równa kadencja – ostatnie dwie minuty każdego odcinka robią robotę.',
    steps: [...WU_HARD(), ...rep(3, [S(12, 0.97, { kind: 'work', label: 'Próg', cad: [85, 95] }), REST(5)], { dropLast: true }), CD()],
  },
  {
    id: 'ftp-2x20', cat: 'predkosc', lvl: 4, name: 'Próg 2×20 min',
    desc: 'Klasyk kolarstwa: dwa razy 20 minut na 96% FTP. Najlepszy sprawdzian, czy FTP ustawione w aplikacji jest prawdziwe.',
    steps: [...WU_HARD(), ...rep(2, [S(20, 0.96, { kind: 'work', label: 'Próg', cad: [85, 95] }), REST(8)], { dropLast: true }), CD(7)],
  },
  {
    id: 'ftp-4x8', cat: 'predkosc', lvl: 4, name: 'Mocne ósemki 4×8 min',
    desc: 'Cztery odcinki tuż nad progiem (105% FTP). Podnoszą jednocześnie próg i pułap tlenowy – rób je wypoczęty.',
    steps: [...WU_HARD(), ...rep(4, [S(8, 1.05, { kind: 'work', label: 'Nad progiem', cad: [90, 100] }), REST(4)], { dropLast: true }), CD()],
  },
  {
    id: 'ou-3x9', cat: 'predkosc', lvl: 3, name: 'Over-under 3×9 min',
    desc: 'Zmiany tempa wokół progu: 2 minuty na 95% i 1 minuta na 108% FTP. Uczą „odpoczywać” w biegu – na podjazdach, pod wiatr i przy wyprzedzaniu.',
    steps: [...WU_HARD(), ...sets(3, 3, [S(2, 0.95, { kind: 'work', label: 'pod progiem' }), S(1, 1.08, { kind: 'work', label: 'nad progiem' })], REST(5)), CD()],
  },
  {
    id: 'ou-4x8', cat: 'predkosc', lvl: 4, name: 'Over-under ostre 4×8 min',
    desc: 'Krótsze, mocniejsze skoki: 90 sekund na 94% i 30 sekund na 118% FTP. Dla nóg, które zwykłe over-undery kończą z zapasem.',
    steps: [...WU_HARD(), ...sets(4, 4, [S(1.5, 0.94, { kind: 'work', label: 'pod progiem' }), S(0.5, 1.18, { kind: 'work', label: 'skok' })], REST(4)), CD()],
  },
  {
    id: 'vo2-3030', cat: 'predkosc', lvl: 3, name: 'VO2max 30/30 – 3 serie',
    desc: 'Krótkie odcinki: 30 sekund mocno (125% FTP), 30 sekund luźno, 8 razy w serii. Dużo czasu przy VO2max, a mniej zmęczenia niż przy długich interwałach.',
    steps: [...WU_HARD(), ...sets(3, 8, [S(0.5, 1.25, { kind: 'work', cad: [95, 110] }), EASY(0.5)], EASY(5)), CD()],
  },
  {
    id: 'vo2-6x3', cat: 'predkosc', lvl: 3, name: 'VO2max 6×3 min',
    desc: 'Trzyminutówki na 118% FTP z równą przerwą. Najprostszy sposób na podniesienie pułapu tlenowego – pierwsze dwie mają wydawać się za łatwe.',
    steps: [...WU_HARD(), ...rep(6, [S(3, 1.18, { kind: 'work', label: 'VO2max', cad: [90, 105] }), EASY(3)], { dropLast: true }), CD(7)],
  },
  {
    id: 'pyramid', cat: 'predkosc', lvl: 3, name: 'Piramida 1–2–3–4–3–2–1',
    desc: 'Odcinki od minuty do czterech i z powrotem, im krótszy, tym mocniejszy (106–125% FTP). Urozmaicenie, przy którym czas mija najszybciej.',
    steps: [
      ...WU_HARD(),
      ...[[1, 1.25], [2, 1.2], [3, 1.12], [4, 1.06], [3, 1.12], [2, 1.2], [1, 1.25]].flatMap(([m, p], i, a) => [
        S(m, p, { kind: 'work', label: 'Stopień', cad: [90, 105] }), ...(i < a.length - 1 ? [EASY(2.5)] : []),
      ]),
      CD(),
    ],
  },
  {
    id: 'sprint', cat: 'predkosc', lvl: 3, name: 'Moc szczytowa 8×30 s',
    desc: 'Osiem razy 30 sekund bardzo mocno (150% FTP) i długi odpoczynek. Budzi włókna szybkokurczliwe, których brakuje po miesiącach spokojnej jazdy.',
    steps: [...WU_HARD(), ...rep(8, [S(0.5, 1.5, { kind: 'work', label: 'Zryw', cad: [100, 115] }), EASY(3.5)], { dropLast: true }), CD(8.5)],
  },
  {
    id: 'vo2-5x4', cat: 'predkosc', lvl: 4, name: 'VO2max 5×4 min',
    desc: 'Pułap tlenowy: 4 minuty bardzo mocno (115% FTP), 4 minuty luźno. Podnosi „sufit” wydolności, więc rośnie też próg i prędkość przelotowa.',
    steps: [...WU_HARD(), ...rep(5, [S(4, 1.15, { kind: 'work', label: 'VO2max', cad: [90, 105] }), EASY(4)], { dropLast: true }), CD()],
  },
  {
    id: 'vo2-4x5', cat: 'predkosc', lvl: 4, name: 'VO2max 4×5 min',
    desc: 'Najdłuższe interwały tlenowe: 5 minut na 112% FTP. Ostatnia minuta każdego ma być naprawdę ciężka – dopiero wtedy organizm się adaptuje.',
    steps: [...WU_HARD(), ...rep(4, [S(5, 1.12, { kind: 'work', label: 'VO2max', cad: [90, 105] }), EASY(5)], { dropLast: true }), CD()],
  },
  {
    id: 'vo2-3015', cat: 'predkosc', lvl: 4, name: '30/15 – 3 serie po 13',
    desc: 'Protokół z badań na kolarzach: 30 sekund na 120% FTP i tylko 15 sekund przerwy, 13 razy w serii. Tętno zostaje wysoko przez całą serię.',
    steps: [...WU_HARD(), ...sets(3, 13, [S(0.5, 1.2, { kind: 'work', cad: [95, 105] }), S(0.25, 0.6, { kind: 'rest' })], EASY(4)), CD(7.75)],
  },
  {
    id: 'vo2-4020', cat: 'predkosc', lvl: 4, name: '40/20 – 3 serie po 8',
    desc: 'Czterdzieści sekund na 120% FTP, dwadzieścia luźno. Gęściej niż 30/30, więc trudniej utrzymać równą kadencję w drugiej połowie serii.',
    steps: [...WU_HARD(), ...sets(3, 8, [S(2 / 3, 1.2, { kind: 'work', cad: [95, 105] }), EASY(1 / 3)], EASY(5)), CD()],
  },
  // ---------- Siła ----------
  {
    id: 'ex-sila', cat: 'sila', lvl: 2, name: 'Ekspres: siła 4×4 min',
    desc: 'Czterdzieści minut: cztery krótkie odcinki na 85% FTP przy 55–65 obr./min. Zastępuje wizytę na siłowni, gdy jej nie będzie.',
    steps: [WU(8, 0.7), ...rep(4, [S(4, 0.85, { kind: 'work', label: 'Niska kadencja', cad: [55, 65], text: 'Siedź w siodle, spokojny tułów' }), REST(3, SPIN)], { dropLast: true }), CD(7)],
  },
  {
    id: 'str-4x8', cat: 'sila', lvl: 2, name: 'Siła: tempo 4×8 min na 60 obr./min',
    desc: 'Wprowadzenie do niskiej kadencji: 82% FTP w ośmiominutowych odcinkach. Kolana przyzwyczajają się do większego nacisku – nie zaczynaj od cięższych.',
    steps: [WU(10, 0.7), ...rep(4, [S(8, 0.82, { kind: 'work', label: 'Niska kadencja', cad: [55, 65], text: 'Siła z nóg, spokojny tułów' }), REST(4, SPIN)], { dropLast: true }), CD(6)],
  },
  {
    id: 'str-3x15', cat: 'sila', lvl: 3, name: 'Siła: tempo 3×15 min na 60 obr./min',
    desc: 'Klasyka siły w triathlonie: tempo (80% FTP) na niskiej kadencji. Mocniejsze nogi na długie płaskie odcinki i jazdę pod wiatr – bez ciężarów na siłowni.',
    steps: [
      WU(10, 0.7),
      ...rep(3, [S(15, 0.8, { kind: 'work', label: 'Niska kadencja', cad: [55, 65], text: 'Siła z nóg, spokojny tułów, siedź w siodle' }), REST(5, SPIN)], { dropLast: true }),
      CD(5),
    ],
  },
  {
    id: 'str-5x6', cat: 'sila', lvl: 3, name: 'Siła: podjazdy 5×6 min na 55 obr./min',
    desc: 'Jak długi podjazd na ciężkim biegu: 88% FTP przy 50–60 obr./min. Buduje siłę na pedale i odporność mięśni na zmęczenie.',
    steps: [
      WU(10, 0.7), S(2, 0.75, { kind: 'wu' }),
      ...rep(5, [S(6, 0.88, { kind: 'work', label: 'Podjazd', cad: [50, 60], text: 'Jak długi podjazd – siedź w siodle, pchaj całą stopą' }), REST(4, { cad: [90, 100] })], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'str-climb', cat: 'sila', lvl: 3, name: 'Długi podjazd 2×20 min',
    desc: 'Dwie dwudziestominutowe „wspinaczki” na 85% FTP przy 65–75 obr./min. Na trasy z górami i na równe parcie pod wiatr.',
    steps: [WU(10, 0.7), ...rep(2, [S(20, 0.85, { kind: 'work', label: 'Podjazd', cad: [65, 75], text: 'Ręce na klamkach, równy oddech' }), REST(6, SPIN)], { dropLast: true }), CD()],
  },
  {
    id: 'str-hills', cat: 'sila', lvl: 3, name: 'Pagórki: siedząc i na stojąco',
    desc: 'Dwie minuty w siodle i minuta na stojąco, trzy razy w serii. Uczy zmieniać pozycję bez szarpania mocy i odciąża plecy.',
    steps: [
      WU(10, 0.7),
      ...sets(4, 3, [S(2, 0.88, { kind: 'work', label: 'w siodle', cad: [60, 70] }), S(1, 1.0, { kind: 'work', label: 'na stojąco', cad: [55, 70] })], REST(4)),
      CD(7),
    ],
  },
  {
    id: 'str-contrast', cat: 'sila', lvl: 3, name: 'Siła i rytm 4×(5+5 min)',
    desc: 'Ta sama moc (85% FTP) raz na niskiej (55–65), raz na wysokiej kadencji (95–105). Uczysz się zmieniać rytm bez straty mocy – jak na podjazdach i po nawrotach.',
    steps: [
      WU(10, 0.7),
      ...rep(4, [
        S(5, 0.85, { kind: 'work', label: 'Niska kadencja', cad: [55, 65] }),
        S(5, 0.85, { kind: 'work', label: 'Wysoka kadencja', cad: [95, 105] }),
        REST(3),
      ], { dropLast: true }),
      CD(7),
    ],
  },
  {
    id: 'str-8x1', cat: 'sila', lvl: 3, name: 'Siła maksymalna 8×1 min',
    desc: 'Krótkie, ciężkie odcinki na niskiej kadencji (115% FTP przy 50–60 obr./min). Siła, która przydaje się przy ruszaniu, na podjazdach i hopkach.',
    steps: [
      ...WU_HARD(),
      ...rep(8, [S(1, 1.15, { kind: 'work', label: 'Siła', cad: [50, 60], text: 'Mocno, niska kadencja' }), REST(3, { cad: [85, 95] })], { dropLast: true }),
      CD(),
    ],
  },
  {
    id: 'str-6x5', cat: 'sila', lvl: 4, name: 'Siła: 6×5 min na 50 obr./min',
    desc: 'Najniższa kadencja w całej bazie: 82% FTP przy 45–55 obr./min. Tylko na zdrowe kolana i po kilku lżejszych treningach siłowych.',
    steps: [WU(10, 0.7), ...rep(6, [S(5, 0.82, { kind: 'work', label: 'Bardzo niska kadencja', cad: [45, 55], text: 'Pchaj i ciągnij przez cały obrót' }), REST(3, SPIN)], { dropLast: true }), CD(7)],
  },
  {
    id: 'str-ss', cat: 'sila', lvl: 4, name: 'Sweet spot siłowy 3×12 min',
    desc: 'Sweet spot (90% FTP) na 60–70 obr./min. Łączy wytrzymałość z siłą – zamiennik dwóch osobnych treningów w tygodniu.',
    steps: [WU(10, 0.75), ...rep(3, [S(12, 0.9, { kind: 'work', label: 'Sweet spot', cad: [60, 70], text: 'Siła z nóg, luźne ramiona' }), REST(5, SPIN)], { dropLast: true }), CD()],
  },
  // ---------- Kadencja ----------
  {
    id: 'cad-bursts', cat: 'kadencja', lvl: 1, name: 'Szybkie nogi 10×30 s',
    desc: 'Dziesięć krótkich przyspieszeń do 110–120 obr./min bez dokładania mocy, potem 10 minut równo. Lekki trening na dzień po mocnym.',
    steps: [
      WU(),
      ...rep(10, [S(0.5, 0.75, { kind: 'work', label: 'szybko', cad: [110, 120] }), S(1.5, 0.6, { kind: 'rest', cad: [85, 90] })], { g: 's0' }),
      S(10, 0.7, { kind: 'steady', label: 'Strefa 2', cad: [90, 100], text: 'Utrzymaj lekki, okrągły obrót' }), CD(5),
    ],
  },
  {
    id: 'cad-spin', cat: 'kadencja', lvl: 1, name: 'Szybkie nogi – 3 serie',
    desc: 'Minuta na wysokiej kadencji (105–115 obr./min), minuta spokojnie – 5 razy w serii. Płynny obrót to mniej siły na każdy obrót i świeższe nogi na maraton.',
    steps: [
      WU(),
      ...sets(3, 5, [S(1, 0.7, { kind: 'work', label: 'szybko', cad: [105, 115] }), S(1, 0.6, { kind: 'rest', cad: [85, 90] })], REST(3)),
      CD(7),
    ],
  },
  {
    id: 'cad-ladder', cat: 'kadencja', lvl: 1, name: 'Drabinka kadencji',
    desc: 'Od 80 do 110 obr./min i z powrotem, co trzy minuty wyżej, przy tej samej lekkiej mocy. Szukasz kadencji, przy której tętno jest najniższe.',
    steps: [
      WU(8),
      ...[80, 90, 100, 110, 100, 90, 80].map((c) => S(3, 0.68, { kind: 'steady', label: `${c} obr./min`, cad: [c - 4, c + 4] })),
      REST(4),
      ...[80, 90, 100, 110, 100, 90, 80].map((c) => S(2, 0.72, { kind: 'steady', label: `${c} obr./min`, cad: [c - 4, c + 4] })),
      CD(5),
    ],
  },
  // ---------- Test i regeneracja ----------
  {
    id: 'ramp', cat: 'test', lvl: 4, test: 'ramp', name: 'Test FTP – rampa',
    desc: 'Co minutę moc rośnie o 6% FTP, aż nie utrzymasz kadencji. FTP = 75% najlepszej minuty – zapiszesz je jednym przyciskiem. Rób go wypoczęty: od FTP liczą się wszystkie treningi.',
    steps: [
      S(3, 0.4, { kind: 'wu' }),
      S(2, 0.45, { kind: 'wu', text: 'Za chwilę test: kręć 85–95 obr./min aż do odmowy' }),
      ...Array.from({ length: 28 }, (_, k) => S(1, Math.round((0.5 + 0.06 * k) * 100) / 100, { kind: 'ramp', cad: [85, 95] })),
      S(5, 0.4, { kind: 'cd' }),
    ],
  },
  {
    id: 'rozruch', cat: 'test', lvl: 1, name: 'Rozruch – 20 min',
    desc: 'Krótko rano przed zawodami, biegiem albo pływaniem: rozgrzewka i trzy półminutowe przyspieszenia. Ma obudzić, nie zmęczyć.',
    steps: [R(6, 0.42, 0.65, { kind: 'wu' }), S(3, 0.7, { kind: 'steady', label: 'Równo' }), ...rep(3, [S(0.5, 1.05, { kind: 'work', label: 'Przyspieszenie', cad: [95, 105] }), EASY(1.5)], { dropLast: true }), R(6.5, 0.55, 0.4, { kind: 'cd' })],
  },
  {
    id: 'rec-30', cat: 'test', lvl: 1, name: 'Regeneracja – 30 min',
    desc: 'Pół godziny bardzo luźno po ciężkim dniu albo długim biegu. Jeśli masz ochotę przyspieszyć – nie przyspieszaj.',
    steps: [R(4, 0.4, 0.5, { kind: 'wu' }), S(22, 0.5, { kind: 'steady', label: 'Luźno', cad: [90, 100], text: 'Lekko, wysoka kadencja' }), R(4, 0.5, 0.4, { kind: 'cd' })],
  },
  {
    id: 'rec-40', cat: 'test', lvl: 1, name: 'Regeneracja – 40 min',
    desc: 'Luźne kręcenie (50% FTP, wysoka kadencja) po ciężkim dniu. Przyspiesza regenerację – bez ambicji!',
    steps: [R(5, 0.4, 0.5, { kind: 'wu' }), S(30, 0.52, { kind: 'steady', label: 'Luźno', cad: [90, 100], text: 'Lekko, wysoka kadencja' }), R(5, 0.5, 0.4, { kind: 'cd' })],
  },
  {
    id: 'opener', cat: 'test', lvl: 2, name: 'Aktywacja przed startem – 35 min',
    desc: 'Dzień lub dwa przed zawodami: krótko, z kilkoma przyspieszeniami. Nogi zostają świeże, a organizm „obudzony” na start.',
    steps: [
      WU(), S(5, 0.75, { kind: 'steady', label: 'Tempo IRONMAN' }),
      ...rep(3, [S(1, 1.0, { kind: 'work', label: 'Próg' }), REST(2)]),
      ...rep(3, [S(1 / 3, 1.3, { kind: 'work', label: 'Przyspieszenie', cad: [100, 110] }), EASY(5 / 3)], { dropLast: true }),
      R(20 / 3, 0.55, 0.45, { kind: 'cd' }),
    ],
  },
];
