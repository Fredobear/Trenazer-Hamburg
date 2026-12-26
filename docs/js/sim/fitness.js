// Analiza ostatnich jazd: ile trenujesz (kondycja, zmęczenie, świeżość), jak rośnie FTP, jakie masz tętno
// przy danej mocy – i co z tego wynika na dziś: moc treningu i propozycja, co jechać.
//
// Wszystko liczone od nowa z historii jazd (bez ukrytego stanu), więc usunięcie jazdy albo zmiana oceny
// od razu poprawia wynik. Progi i kroki są ostrożne: to wskazówki treningowe, nie badanie lekarskie.
import { getWorkout, listWorkouts } from './workouts.js';

const DAY = 86400000;
const K_FIT = 1 - Math.exp(-1 / 42); // kondycja: średnie obciążenie z ~6 tygodni
const K_FAT = 1 - Math.exp(-1 / 7); // zmęczenie: średnie obciążenie z ~tygodnia
const SLOPE = 95; // typowo o tyle uderzeń rośnie tętno między 0 a 100% FTP
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };

/** Numer dnia w czasie lokalnym. */
export const dayNo = (ms) => Math.floor((ms - new Date(ms).getTimezoneOffset() * 60000) / DAY);
const at = (e) => Date.parse(e.date);
const seconds = (e) => e.movingTime || e.elapsed || 0;

/** Jazdy do analizy: prawdziwe (bez demo), od 5 minut, z mocą; od najstarszej. */
export function usable(rides) {
  return rides.filter((e) => !e.demo && seconds(e) >= 300 && (e.np || e.avgPower) > 0 && Number.isFinite(at(e)))
    .sort((a, b) => at(a) - at(b));
}

/** Obciążenie jazdy (TSS): godzina na 100% FTP = 100. */
export function rideLoad(e, ftp) {
  if (e.tss > 0) return e.tss;
  const f = (e.np || e.avgPower) / (e.ftp || ftp);
  return (seconds(e) / 3600) * f * f * 100;
}

/**
 * Obciążenie dzień po dniu. Kondycja i zmęczenie zaczynają od średniej z pierwszych dwóch tygodni – inaczej
 * każdy nowy użytkownik przez miesiąc wyglądałby na przetrenowanego. Świeżość = kondycja − zmęczenie.
 */
export function loadSeries(rides, { ftp, now = Date.now() }) {
  const list = usable(rides);
  if (!list.length) return null;
  const first = dayNo(at(list[0])), today = Math.max(dayNo(now), dayNo(at(list.at(-1))));
  const daily = new Map();
  for (const e of list) daily.set(dayNo(at(e)), (daily.get(dayNo(at(e))) || 0) + rideLoad(e, ftp));
  const span = Math.min(14, today - first + 1);
  let seed = 0;
  for (let d = first; d < first + span; d++) seed += daily.get(d) || 0;
  seed /= Math.max(7, span);
  let fit = seed, fat = seed;
  const days = [];
  for (let d = first; d <= today; d++) {
    const tss = daily.get(d) || 0;
    const form = fit - fat;
    const before = { fit, fat };
    fit += (tss - fit) * K_FIT;
    fat += (tss - fat) * K_FAT;
    days.push({ day: d, tss, fit, fat, form, before });
  }
  const last = days.at(-1);
  // Dziś bez jazdy: stan z rana (przed treningiem). Po dzisiejszej jeździe: stan po niej.
  const cur = last.tss > 0 ? { fit: last.fit, fat: last.fat } : last.before;
  return { days: days.map(({ before, ...d }) => d), fit: cur.fit, fat: cur.fat, form: cur.fit - cur.fat };
}

// ---------- Tętno przy danej mocy ----------
/** Punkty jazdy: f – ułamek FTP z dnia jazdy, h – tętno. Starsze jazdy bez punktów: jeden punkt ze średnich. */
export function hrPoints(e, ftp) {
  const F = e.ftp || ftp;
  const pts = (e.hrp || []).map(([p, h]) => ({ f: p / F, h }));
  if (!pts.length && !e.hrp && seconds(e) >= 900 && e.avgHr > 0) pts.push({ f: e.avgPower / F, h: e.avgHr });
  return pts.filter((p) => p.f >= 0.35 && p.f <= 1.15 && p.h >= 70 && p.h <= 215);
}

/**
 * Tętno = A + B · ułamek FTP. Przy małej liczbie danych albo jeździe ciągle z tą samą mocą nachylenia nie da
 * się policzyć z danych, więc B jest „przyciągane” do typowej wartości (95 ± 15).
 */
export function fitHr(points) {
  const W = points.reduce((s, p) => s + p.w, 0);
  if (!(W > 0)) return null;
  const F = points.reduce((s, p) => s + p.w * p.f, 0) / W;
  const H = points.reduce((s, p) => s + p.w * p.h, 0) / W;
  let ff = 0, fh = 0;
  for (const p of points) { ff += p.w * (p.f - F) ** 2; fh += p.w * (p.f - F) * (p.h - H); }
  const B = clamp((fh / 25 + SLOPE / 225) / (ff / 25 + 1 / 225), 55, 145);
  const A = H - B * F;
  const sd = Math.max(2, Math.sqrt(points.reduce((s, p) => s + p.w * (p.h - A - B * p.f) ** 2, 0) / W));
  return { A, B, sd, F };
}
export const hrAt = (m, f) => m.A + m.B * f;

/** Punkty kilku jazd: każda jazda waży tyle samo, świeższe trochę więcej. */
function weighted(list, ftp, now) {
  const out = [];
  let rides = 0;
  for (const e of list) {
    const pts = hrPoints(e, ftp);
    if (!pts.length) continue;
    rides++;
    const w = Math.exp(-Math.max(0, now - at(e)) / (40 * DAY)) / pts.length;
    for (const p of pts) out.push({ ...p, w: w * 3 });
  }
  return { points: out, rides };
}

/** Model tętna z ostatnich 8 tygodni – używany w trakcie treningu. Null przy mniej niż 2 jazdach z tętnem. */
export function hrModel(rides, { ftp, now = Date.now() }) {
  const { points, rides: n } = weighted(usable(rides).filter((e) => now - at(e) < 56 * DAY), ftp, now);
  if (n < 2) return null;
  return { ...fitHr(points), rides: n };
}

/** Tętno maksymalne z jazd: druga najwyższa wartość (jeden skok pasa nie psuje wyniku), do 210. */
export function hrMaxOf(rides) {
  const v = usable(rides).map((e) => e.hrMax || 0).filter((x) => x >= 120 && x <= 210).sort((a, b) => b - a);
  return v.length >= 3 ? v[1] : v[0] || 0;
}

/** Odchyłka tętna jazdy od modelu [bpm] (ujemna = niższe niż zwykle przy tej mocy); null bez danych. */
export function hrDeviation(e, model, ftp) {
  if (!model) return null;
  const pts = hrPoints(e, ftp).filter((p) => p.f >= 0.45 && p.f <= 1.02);
  return pts.length ? mean(pts.map((p) => p.h - hrAt(model, p.f))) : null;
}

/** Moc przy tym samym tętnie: ostatnie 3 tygodnie wobec wcześniejszych (do 10 tygodni). Rośnie = lepsza wydolność. */
export function aerobicTrend(rides, { ftp, now = Date.now() }) {
  const list = usable(rides).filter((e) => now - at(e) < 70 * DAY);
  const pts = list.flatMap((e) => hrPoints(e, ftp).map((p) => ({ w: p.f * (e.ftp || ftp), h: p.h, old: now - at(e) > 21 * DAY, id: e.date })));
  const recent = pts.filter((p) => !p.old);
  if (recent.length < 2) return null;
  const hr = Math.round(median(recent.map((p) => p.h)) / 5) * 5;
  const perW = SLOPE / ftp;
  const level = (a) => mean(a.map((p) => p.w + (hr - p.h) / perW));
  const old = pts.filter((p) => p.old);
  const cur = level(recent);
  const before = new Set(old.map((p) => p.id)).size >= 2 ? level(old) : null;
  return { hr, watts: Math.round(cur), before: before == null ? null : Math.round(before) };
}

// ---------- FTP z ostatnich jazd ----------
/** Najdłużej ile % FTP da się utrzymać przez t sekund (dla starych jazd bez najlepszych mocy). */
function durationFactor(t) {
  const T = [[2700, 1.02], [3600, 1], [5400, 0.96], [7200, 0.93], [10800, 0.89], [18000, 0.84]];
  if (t <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) if (t <= T[i][0]) return T[i - 1][1] + ((T[i][1] - T[i - 1][1]) * (t - T[i - 1][0])) / (T[i][0] - T[i - 1][0]);
  return T.at(-1)[1];
}

/** Dowód na wyższe FTP: skoro przejechałeś tyle z taką mocą, FTP nie może być niższe. */
export function ftpEvidence(e) {
  const b = e.best;
  const c = [];
  if (b) {
    if (b[3600]) c.push({ ftp: b[3600], why: `godzina ze średnią ${b[3600]} W` });
    if (b[1200]) c.push({ ftp: b[1200] * 0.95, why: `20 minut ze średnią ${b[1200]} W` });
    if (b[300]) c.push({ ftp: b[300] * 0.8, why: `5 minut ze średnią ${b[300]} W` });
  } else if (seconds(e) >= 2700) {
    const np = e.np || e.avgPower;
    c.push({ ftp: (np * 0.98) / durationFactor(seconds(e)), why: `jazda ${Math.round(seconds(e) / 60)} min z mocą ${Math.round(np)} W` });
  }
  return c.sort((x, y) => y.ftp - x.ftp)[0] ?? null;
}

/** Interwały starszych treningów (bez pola key) – z tabeli odcinków. */
function legacyKey(e) {
  const plan = getWorkout(e.workoutId);
  const key = plan?.steps.filter((s) => s.kind === 'work' && (s.from + s.to) / 2 >= 0.84) ?? [];
  if (!key.length || !e.groups?.length) return null;
  const names = new Set(key.map((s) => (s.g != null ? s.set : s.name)));
  const rows = e.groups.filter((g) => names.has(g.name));
  const done = rows.reduce((s, g) => s + g.time, 0);
  const long = key.every((s) => s.dur >= 90);
  const te = rows.reduce((s, g) => s + g.target * g.time, 0), pe = rows.reduce((s, g) => s + g.power * g.time, 0);
  return { plan: key.reduce((s, x) => s + x.dur, 0), done, level: e.intensity || 1, comp: long && te ? pe / te : 1 };
}

/**
 * Jak poszedł trening: 'easy' lekko, 'ok' zgodnie z planem, 'hard' ciężko, ale zrobiony, 'over' za mocno,
 * 'fail' nie do zrobienia, 'cut' przerwany (nie wiadomo dlaczego); null – jazda nic o tym nie mówi.
 * Ocena zawodnika (rpe 1–4) liczy się razem z wykonaniem: zrobiony czas, intensywność i dokładność mocy.
 */
export function outcome(e) {
  if (e.kind !== 'workout' || e.workoutId === 'ramp') return null;
  const key = e.key ?? legacyKey(e);
  if (!key) return null; // spokojna jazda nie mówi nic o FTP
  if (e.rpe === 4) return 'fail';
  const share = key.plan ? key.done / key.plan : 1;
  const eff = key.level * Math.min(1.02, key.comp);
  if (eff < 0.93) return 'fail';
  if (eff < 0.97) return 'over';
  if (e.rpe === 3) return share >= 0.9 && eff >= 0.98 ? 'hard' : 'over';
  if (share < 0.8) return 'cut';
  if (e.rpe === 1 || eff >= 1.02) return 'easy';
  return 'ok';
}

const STEP = { easy: 0.02, ok: 0.007, hard: 0, over: -0.015, fail: -0.03, cut: 0 };
const WHY = {
  easy: (n) => `„${n}” poszedł lekko`,
  ok: (n) => `„${n}” zrobiony zgodnie z planem`,
  over: (n) => `„${n}” był za mocny`,
  fail: (n) => `„${n}” nie do zrobienia w całości`,
};

/**
 * FTP po ostatnich jazdach. Punkt wyjścia: FTP wpisane albo z testu (anchor.at – kiedy). Każda późniejsza jazda
 * może je zmienić: dowód mocy (do +8%), wykonanie treningu (−3…+2%), tętno niższe niż zwykle przy tej samej mocy
 * w kilku jazdach z rzędu (do +2%). Łącznie najwyżej +4% i −6% na 7 dni (dowód mocy nie ma limitu tygodniowego).
 */
export function trackFtp(rides, { ftp, at: from = 0, now = Date.now() }) {
  const list = usable(rides).filter((e) => at(e) <= now);
  const later = list.filter((e) => at(e) > from);
  // Tętno odniesienia: jazdy z 6 tygodni przed ustawieniem FTP, a gdy ich mało – pierwsze po nim.
  const base = list.filter((e) => at(e) <= from && from - at(e) < 42 * DAY && hrPoints(e, ftp).length);
  const refIds = new Set(base);
  for (const e of later) { if (refIds.size >= 3) break; if (hrPoints(e, ftp).length) refIds.add(e); }
  const ref = refIds.size >= 3 ? fitHr(weighted([...refIds], ftp, from || at(list[0] ?? { date: 0 })).points) : null;
  let cur = ftp, dev = 0, n = 0;
  const changes = [];
  const week = (t, sign) => changes.filter((c) => t - c.at < 7 * DAY && Math.sign(c.pct) === sign && !c.proof).reduce((s, c) => s + c.pct, 0);
  for (const e of later) {
    const t = at(e);
    const name = e.route || getWorkout(e.workoutId)?.name || 'trening';
    const res = outcome(e);
    let pct = 0, why = '', proof = false;
    if (res && STEP[res]) { pct = STEP[res]; why = WHY[res](name); }
    if (ref && !refIds.has(e)) {
      const d = hrDeviation(e, ref, cur);
      if (d != null) { dev = n ? dev + 0.4 * (d - dev) : d; n++; }
      if (pct >= 0 && res !== 'hard' && n >= 3 && dev <= -4) {
        const up = Math.min(0.02, (-dev / ref.B) * 0.4);
        if (up > pct) { pct = up; why = `tętno niższe o ${Math.round(-dev)} przy tej samej mocy`; }
      }
    }
    if (pct > 0) pct = Math.min(pct, Math.max(0, 0.04 - week(t, 1)));
    else if (pct < 0) pct = Math.max(pct, Math.min(0, -0.06 - week(t, -1)));
    const ev = ftpEvidence(e);
    if (ev && ev.ftp >= cur * 1.01 && ev.ftp > cur * (1 + pct)) { pct = Math.min(0.08, ev.ftp / cur - 1); why = ev.why; proof = true; }
    const next = Math.round(clamp(cur * (1 + pct), ftp * 0.8, ftp * 1.35));
    if (next === Math.round(cur)) { cur = clamp(cur * (1 + pct), ftp * 0.8, ftp * 1.35); continue; } // drobne kroki się sumują
    changes.push({ id: e.id, at: t, from: Math.round(cur), to: next, pct, why, proof });
    if (ref && n) { dev += ref.B * 0.75 * pct; n = Math.min(n, 1); }
    cur = clamp(cur * (1 + pct), ftp * 0.8, ftp * 1.35);
  }
  return { ftp: Math.round(cur), changes };
}

// ---------- Forma na dziś ----------
export const FORMS = {
  none: 'Brak jazd do analizy',
  fresh: 'Świeżość',
  ready: 'W rytmie',
  tired: 'Zmęczenie',
  spent: 'Duże zmęczenie',
  break: 'Po przerwie',
};

/**
 * Forma i mnożnik mocy na dziś (0,85–1,04). feel: samopoczucie wybrane przez zawodnika ('fresh' | 'ok' | 'tired').
 * hrDev: o ile tętno na ostatniej jeździe odbiegało od zwykłego.
 */
export function dayForm({ rides, load, ftp, feel = null, hrDev = null, now = Date.now() }) {
  const list = usable(rides);
  const last = list.at(-1);
  if (!last || !load) {
    const f = feel === 'tired' ? 0.95 : feel === 'fresh' ? 1.02 : 1;
    return { key: 'none', factor: f, reasons: feel === 'tired' ? ['zmęczone nogi: −5%'] : feel === 'fresh' ? ['świeże nogi: +2%'] : [], gap: null };
  }
  const gap = dayNo(now) - dayNo(at(last));
  const ratio = load.fat / Math.max(10, load.fit);
  const reasons = [];
  let f = 1, key = 'ready';
  const add = (d, why) => { f += d; reasons.push(`${why}: ${d > 0 ? '+' : '−'}${Math.round(Math.abs(d) * 100)}%`); };
  if (gap >= 21) { key = 'break'; add(-0.08, `${gap} dni bez jazdy`); }
  else if (gap >= 10) { key = 'break'; add(-0.04, `${gap} dni bez jazdy`); }
  else if (load.form <= -30 || (ratio >= 1.7 && load.fat >= 45)) { key = 'spent'; add(-0.06, 'dużo treningu w krótkim czasie'); }
  else if (load.form <= -15 || (ratio >= 1.4 && load.fat >= 35)) { key = 'tired'; add(-0.03, 'zmęczenie z ostatnich dni'); }
  else if (load.form >= 6) { key = 'fresh'; add(0.01, 'wypoczęte nogi'); }
  if (gap <= 1 && key !== 'spent' && rideLoad(last, ftp) >= 130) add(-0.02, gap ? 'wczoraj długa jazda' : 'dziś już długa jazda');
  if (hrDev != null && hrDev >= 7 && gap <= 3) add(-0.02, 'na ostatniej jeździe tętno wyższe niż zwykle');
  else if (last.rpe >= 3 && gap <= 3 && outcome(last) == null) add(-0.02, 'ostatnia spokojna jazda była ciężka');
  if (feel === 'tired') add(-0.05, 'zmęczone nogi');
  else if (feel === 'fresh') add(0.02, 'świeże nogi');
  return { key, factor: Math.round(clamp(f, 0.85, 1.04) * 100) / 100, reasons, gap };
}

// ---------- Co jechać dzisiaj ----------
const isHard = (e, ftp) => rideLoad(e, ftp) >= 45 && ((e.np || e.avgPower) / (e.ftp || ftp) >= 0.8 || ['predkosc', 'sila'].includes(getWorkout(e.workoutId)?.cat));

/**
 * Propozycja na dziś: { id, why }. Nieznane FTP → test, zmęczenie → lekko, po mocnym dniu → baza,
 * w weekend dłużej, a poza tym kategoria najdawniej ćwiczona, na poziomie o jeden wyższym niż dotąd.
 */
export function recommend({ rides, form, ftp, ftpKnown = true, now = Date.now() }) {
  const list = usable(rides);
  const all = listWorkouts();
  if (!ftpKnown && form.key !== 'spent' && form.key !== 'tired') return { id: 'ramp', why: 'Zacznij od testu – od FTP liczą się moce we wszystkich treningach.' };
  if (form.key === 'spent') return { id: 'rec-30', why: 'Dużo treningu w ostatnich dniach – dziś tylko rozkręcenie nóg.' };
  const usual = list.length ? median(list.slice(-10).map(seconds)) : 3600;
  const weekend = [0, 6].includes(new Date(now).getDay());
  const limit = weekend ? clamp(usual * 1.6, 5400, 10800) : clamp(usual * 1.2, 2700, 5400);
  const recent = new Map();
  for (const e of list) if (e.workoutId) recent.set(e.workoutId, at(e));
  const fresh = (w) => now - (recent.get(w.id) ?? 0) > 10 * DAY;
  /** Poziom w kategorii: najwyższy zrobiony bez problemów + 1 (na start 2). */
  const level = (cat) => Math.max(1, ...list.filter((e) => getWorkout(e.workoutId)?.cat === cat && ['ok', 'easy', null].includes(outcome(e)) && seconds(e) >= 0.8 * getWorkout(e.workoutId).typical)
    .map((e) => getWorkout(e.workoutId).lvl)) + 1;
  const pick = (cat, filter = () => true) => {
    const lvl = level(cat);
    const fit = all.filter((w) => w.cat === cat && filter(w) && w.total <= limit);
    const score = (w) => (fresh(w) ? 0 : 50) + Math.abs(Math.min(lvl, 4) - w.lvl) * 10 - (w.total / limit) * 5;
    return fit.sort((a, b) => score(a) - score(b))[0] ?? null;
  };
  const easy = (w) => w.if <= 0.7;
  const lastHard = list.filter((e) => isHard(e, ftp)).at(-1);
  const hardGap = lastHard ? dayNo(now) - dayNo(at(lastHard)) : 99;
  if (form.key === 'tired') { const w = pick('kadencja') ?? pick('wydolnosc', easy); return { id: w.id, why: 'Zmęczenie z ostatnich dni – lekko, na szybkiej kadencji.' }; }
  if (hardGap <= 1) {
    const w = pick('wydolnosc', easy);
    return { id: w.id, why: hardGap ? 'Wczoraj było mocno – dziś spokojna baza.' : 'Mocny trening już za Tobą – jeśli jeszcze coś, to spokojnie.' };
  }
  if (form.key === 'break') { const w = pick('wydolnosc', (x) => easy(x) && x.total <= 3600); return { id: w.id, why: 'Po przerwie zacznij od spokojnej godziny.' }; }
  const longGap = Math.min(99, ...list.filter((e) => seconds(e) >= 5400).map((e) => dayNo(now) - dayNo(at(e))));
  if (weekend && longGap >= 5) {
    const w = pick('wydolnosc', (x) => easy(x) && x.total >= 4500) ?? pick('start');
    if (w) return { id: w.id, why: 'Weekend – czas na dłuższą jazdę.' };
  }
  const lastIn = (cat) => Math.max(0, ...list.filter((e) => getWorkout(e.workoutId)?.cat === cat).map(at));
  const cat = ['predkosc', 'start', 'sila'].sort((a, b) => lastIn(a) - lastIn(b))[0];
  const w = pick(cat) ?? pick('wydolnosc');
  const days = lastIn(cat) ? dayNo(now) - dayNo(lastIn(cat)) : null;
  const NAMES = { predkosc: 'prędkości', start: 'tempa startowego', sila: 'siły' };
  return { id: w.id, why: days == null ? `Nogi gotowe na mocniejszy bodziec – trening ${NAMES[cat]}.` : `Ostatni trening ${NAMES[cat]} był ${days} dni temu.` };
}

/** Podsumowanie tygodni (poniedziałek–niedziela), ostatnie `n`: jazdy, czas, dystans, przewyższenie, TSS. */
export function weeks(rides, { ftp, now = Date.now(), n = 8 }) {
  const monday = (d) => d - ((d + 3) % 7); // dzień 0 (1.01.1970) to czwartek
  const cur = monday(dayNo(now));
  const out = Array.from({ length: n }, (_, i) => ({ day: cur - 7 * (n - 1 - i), rides: 0, time: 0, distance: 0, gain: 0, tss: 0 }));
  for (const e of usable(rides)) {
    const w = out.find((x) => x.day === monday(dayNo(at(e))));
    if (!w) continue;
    w.rides++;
    w.time += seconds(e);
    if (e.kind !== 'workout') { w.distance += e.distance || 0; w.gain += e.gain || 0; }
    w.tss += rideLoad(e, ftp);
  }
  return out;
}

/** Cała analiza naraz – wynik dla ekranów „Start”, „Postępy” i treningu mocy. */
export function analyze(rides, { ftp, ftpAt = 0, adapt = true, feel = null, now = Date.now() }) {
  const tracked = trackFtp(rides, { ftp, at: ftpAt, now });
  const cur = adapt ? tracked.ftp : Math.round(ftp);
  const load = loadSeries(rides, { ftp: cur, now });
  const model = hrModel(rides, { ftp: cur, now });
  const list = usable(rides);
  // Odchyłka ostatniej jazdy liczona wobec modelu z wcześniejszych jazd.
  const older = list.length >= 3 ? hrModel(list.slice(0, -1), { ftp: cur, now }) : null;
  const hrDev = list.length ? hrDeviation(list.at(-1), older, cur) : null;
  const form = dayForm({ rides, load, ftp: cur, feel, hrDev, now });
  return {
    ftp: cur, base: Math.round(ftp), changes: adapt ? tracked.changes : [], load, form, model, hrDev,
    hrMax: hrMaxOf(rides), trend: aerobicTrend(rides, { ftp: cur, now }), rides: list.length,
    factor: adapt ? form.factor : 1,
  };
}
