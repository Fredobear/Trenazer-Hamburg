// Trenażer – IRONMAN Hamburg. Główna logika aplikacji: stan, sprzęt, sterowanie trenażerem, jazda, nawigacja.
// Ekrany i wykresy budują moduły z ui/, obliczenia są w sim/.
import { Route } from './sim/route.js';
import { RouteLibrary, DEFAULT_ROUTE } from './routeLibrary.js';
import { ELEVATION_CREDIT } from './sim/routeImport.js';
import { RideStore, bestOf, previousSimilar } from './rides.js';
import { BikePhysics, DEFAULT_PARAMS, rideTime } from './sim/physics.js';
import { GarminSpeedSync, transformNative } from './sim/garminSpeed.js';
import { CATEGORIES, getWorkout, WorkoutRun, zoneColor } from './sim/workouts.js';
import { RideRecorder } from './sim/recorder.js';
import { analyze, recommend, weeks, dayNo } from './sim/fitness.js';
import { Coach } from './sim/coach.js';
import { ErgGovernor, ErgCheck } from './sim/erg.js';
import { GEAR_RATIOS, DEFAULT_GEAR, clampGear } from './sim/gears.js';
import { TrainerControl } from './sim/trainerControl.js';
import { RideSession } from './sim/session.js';
import { DemoTrainer, DemoHrm } from './sim/demo.js';
import { FtmsTrainer } from './ble/ftms.js';
import { HeartRateMonitor } from './ble/hrm.js';
import { ZwiftClickPair } from './ble/zwiftClick.js';
import { drawFullProfile, drawAhead, gradeColor } from './ui/profile.js';
import { drawWorkout } from './ui/workoutChart.js';
import { RouteMap } from './ui/map.js';
import { Strips } from './ui/charts.js';
import { mountSummary } from './ui/summary.js';
import { RouteDialog } from './ui/routeDialog.js';
import { workoutsHtml, workoutFilters, todayPick, todayRow, routeRow, formHtml, ftpHtml, weeksHtml, rideRow, peakFrac } from './ui/screens.js';
import { ICONS } from './ui/icons.js';
import { esc, lapsText, titleOf } from './ui/text.js';
import { fmt, fmtTime, fmtGrade, fmtClock, fmtDur } from './ui/format.js';
import { load, save, remove } from './util/storage.js';
import { log, getLog, onLog, flushLog } from './util/log.js';

const $ = (id) => document.getElementById(id);
const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
const POSITIONS = { tt: 0.25, drops: 0.30, hoods: 0.36 };
const DEFAULTS = {
  riderMass: 75, bikeMass: 11, position: 'tt', difficulty: 100, demo: false, shiftMode: 'auto', garminMatch: true,
  ftp: 200, ftpAt: 0, erg: 'auto', adapt: true, hrMax: 0, tiles: true,
};

const settings = { ...DEFAULTS, ...load('settings', {}) };
const library = new RouteLibrary({ load, save, remove });
const rides = new RideStore({ load, save, remove });
let route = null;
// Co jedziemy: trasa (domyślnie IRONMAN Hamburg) albo trening mocy { kind: 'workout', id }.
// Wybrany trening pamiętany tylko do zamknięcia aplikacji (sessionStorage) – po ponownym otwarciu znów trasa.
const sessionStore = (() => { try { return window.sessionStorage; } catch { return null; } })();
let plan = (() => {
  try { return JSON.parse(sessionStore?.getItem('th.plan') || 'null') || { kind: 'route' }; } catch { return { kind: 'route' }; }
})();
let workout = null; // plan treningu mocy
let run = null; // przebieg treningu mocy w bieżącej jeździe
let session = new RideSession();
let rec = null; // nagranie bieżącej jazdy (wykresy, najlepsze moce, strefy)
let coach = null; // dopasowanie mocy w trakcie treningu
let pausedAt = 0;
let fit = null; // analiza ostatnich jazd: FTP, forma, tętno przy danej mocy
const physics = new BikePhysics();
const control = new TrainerControl();
let gear = clampGear(load('gear', DEFAULT_GEAR));
const live = { power: 0, cadence: 0, speedKmh: 0, speedAt: 0, trainerAt: 0, hr: 0, hrAt: 0, trainerHr: 0 };
// Ta sama prędkość w zegarku Garmin co w aplikacji – przeliczenie przełożenia bez zmiany oporu (sim/garminSpeed.js).
const garminSync = new GarminSpeedSync();
let matchKey = null;
let powerHist = [];
let trainer = null;
let hrm = null;
const clicks = new ZwiftClickPair({ store: { load, save } });
// Tryb ERG (treningi mocy): trenażer trzyma zadaną moc.
const ergGov = new ErgGovernor();
const ergCheck = new ErgCheck();
const ERG_KEY = 'trainer.erg'; // { [trenażer]: 'hub' | 'hub-ok' | 'ftms' | 'ftms-ok' | 'off' }
let ergOn = false;
let ergSentW = 0;
let ergVia = null;
let reliefShown = false;
let lastTick = performance.now();
let lastDraw = 0;
let lastSave = 0;
let wakeLock = null;

const physicsParams = () => ({
  ...DEFAULT_PARAMS,
  riderMass: Number(settings.riderMass) || DEFAULTS.riderMass,
  bikeMass: Number(settings.bikeMass) || DEFAULTS.bikeMass,
  cda: POSITIONS[settings.position] ?? 0.25,
});

const isWorkout = () => plan.kind === 'workout' && !!workout;
/** Trwająca jazda blokuje zmianę trasy i treningu (dystans i średnie dotyczą bieżącego wyboru). */
const rideInProgress = () => session.state === 'running' || session.state === 'paused';

// ---------- FTP i forma ----------
const clampFtp = (w) => Math.max(80, Math.min(600, Math.round(Number(w) || DEFAULTS.ftp)));
/** FTP używane teraz: po analizie ostatnich jazd (dopasowanie włączone) albo wpisane. W trakcie jazdy stałe. */
const ftpW = () => clampFtp(fit?.ftp ?? settings.ftp);
/** FTP z testu albo wpisane; inaczej wartość na start. */
const ftpKnown = () => settings.ftpAt > 0;

function feelToday() {
  const f = load('feel', null);
  return f?.day === dayNo(Date.now()) ? f.v : null;
}

/** Analiza od nowa: po jeździe, ocenie, zmianie FTP lub ustawień i przy otwarciu aplikacji. Nigdy w trakcie jazdy. */
function refit() {
  fit = analyze(rides.list(), { ftp: clampFtp(settings.ftp), ftpAt: settings.ftpAt || 0, adapt: !!settings.adapt, feel: feelToday() });
  if (settings.hrMax) fit.hrMax = settings.hrMax;
  if (session.state === 'idle' && run) run.begin(run.plan.test ? 1 : fit.factor);
  lastDraw = 0;
}

function setFtp(w, why) {
  settings.ftp = clampFtp(w);
  settings.ftpAt = Date.now();
  save('settings', settings);
  log(`FTP: ${settings.ftp} W (${why})`);
  refit();
}

/** Poprzednia wersja nie zapisywała, kiedy ustawiono FTP: data testu z tym wynikiem albo pierwszego treningu z tym FTP. */
function migrateFtp() {
  const stored = load('settings', {});
  if (stored.ftp == null || stored.ftpAt != null) return;
  const list = rides.list();
  const test = list.find((e) => e.result?.ftp === stored.ftp);
  if (!test && stored.ftp === DEFAULTS.ftp) return; // 200 W to wartość domyślna, a nie wybór zawodnika
  const used = list.filter((e) => e.ftp === stored.ftp).at(-1);
  settings.ftpAt = test ? Date.parse(test.date) : used ? Date.parse(used.date) - 1000 : Date.now();
  save('settings', settings);
}

// ---------- Trasa i plan ----------
async function loadRoute() {
  try {
    const res = await fetch('route/hamburg.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Nie udało się wczytać trasy (${res.status})`);
    library.addBuiltin({ ...(await res.json()), id: DEFAULT_ROUTE });
  } catch (e) {
    log(`Trasa Hamburg: ${e.message}`);
    if (library.activeId() === DEFAULT_ROUTE) throw e; // bez sieci da się jechać tylko zapisaną trasą
  }
  if (library.migrateLegacy()) log('Własna trasa z poprzedniej wersji przeniesiona do listy tras');
  const id = library.activeId();
  try {
    return library.route(id);
  } catch (e) {
    log(`Trasa ${id} niedostępna (${e.message}) – wracam do Hamburga`);
    library.setActive(DEFAULT_ROUTE);
    return library.route(DEFAULT_ROUTE);
  }
}

function routeInfoText(r = route) {
  const s = r.stats || {};
  const len = r.laps > 1 ? `${r.laps} × ${fmt(r.lapLength / 1000, 1)} km = ${fmt(r.total / 1000, 1)} km` : `${fmt(r.total / 1000, 1)} km`;
  return `${r.name}: ${len}, przewyższenie ~${fmt(r.totalGain)} m, nachylenia od ${fmt(s.minGrade ?? 0, 1)}% do ${fmt(s.maxGrade ?? 0, 1)}%.`;
}

/** Szczegóły wybranej trasy pod listą: źródło wysokości, zakręty, podjazdy. */
function routeDetailText(r = route) {
  const d = r.data || {};
  const parts = [];
  if (d.source?.ele === 'dem') parts.push(`Wysokości: ${ELEVATION_CREDIT}.`);
  else if (d.source?.ele === 'file') parts.push('Wysokości z pliku, oczyszczone i wygładzone.');
  else if (typeof d.source === 'string') parts.push(d.source);
  parts.push(`Zakręty do zwolnienia: ${r.slow.length}${r.closed ? ' na pętlę' : ''}.`);
  return parts.join(' ');
}

function setPlan(p) {
  plan = p;
  try { sessionStore?.setItem('th.plan', JSON.stringify(p)); } catch { /* bez pamięci sesji – tylko do odświeżenia */ }
  workout = p.kind === 'workout' ? getWorkout(p.id) : null;
}

/** Przełączenie trasy bez przeładowania strony – trenażer, tętno i manetki zostają połączone. */
function switchRoute(id) {
  if (rideInProgress()) {
    toast('Najpierw zakończ jazdę (Pauza → Zakończ) – potem zmienisz trasę', 5000);
    return false;
  }
  route = library.route(id);
  library.setActive(id);
  setPlan({ kind: 'route' });
  newRide();
  log(`Trasa: ${routeInfoText()}`);
  pushTrainer(performance.now(), true);
  return true;
}

function setRouteLaps(id, delta) {
  if (id === route.id && rideInProgress() && !isWorkout()) {
    toast('Liczbę pętli zmienisz po zakończeniu jazdy', 4000);
    return;
  }
  library.setLaps(id, library.lapsFor(id) + delta);
  if (id === route.id) route = library.route(id);
  renderView();
}

let deleteArmed = { id: null, at: 0 };
function deleteRoute(id, btn) {
  if (id === route.id && rideInProgress() && !isWorkout()) {
    toast('Nie można usunąć trasy w trakcie jazdy', 4000);
    return;
  }
  if (deleteArmed.id !== id || Date.now() - deleteArmed.at > 4000) {
    deleteArmed = { id, at: Date.now() };
    btn.classList.add('armed');
    toast('Usunąć tę trasę? Naciśnij kosz jeszcze raz.', 4000);
    setTimeout(() => btn.classList.remove('armed'), 4000);
    return;
  }
  deleteArmed = { id: null, at: 0 };
  const name = library.get(id)?.name || 'trasa';
  const wasActive = id === route.id;
  library.remove(id);
  if (wasActive) {
    route = library.route(DEFAULT_ROUTE);
    if (!isWorkout()) switchRoute(DEFAULT_ROUTE);
  }
  renderView();
  toast(`Usunięto: ${name}`);
}

function selectWorkout(id) {
  if (rideInProgress()) {
    toast('Najpierw zakończ jazdę (Pauza → Zakończ) – potem wybierzesz trening', 5000);
    return false;
  }
  const w = getWorkout(id);
  if (!w) return false;
  setPlan({ kind: 'workout', id });
  newRide();
  log(`Trening: ${w.name} (${fmtDur(w.typical)}, FTP ${ftpW()} W, moc na dziś ${fmt(run.scale * 100)}%)`);
  pushTrainer(performance.now(), true);
  return true;
}

/** Trasa, którą jechano: po id, a dla starszych zapisów po nazwie. Null, gdy trasy już nie ma. */
const routeCache = new Map();
function routeFor(e) {
  if (e.kind === 'workout') return null;
  const id = e.routeId ?? library.list().find((r) => r.name === e.route)?.id;
  const data = id && library.get(id);
  if (!data) return null;
  const lap = data.lapLength ?? (data.ele.length - 1) * data.step;
  const laps = e.nLaps ?? Math.max(library.lapsFor(id), Math.ceil(e.distance / lap - 1e-3));
  const key = `${id}:${laps}:${data.source?.added ?? ''}`;
  if (!routeCache.has(key)) routeCache.set(key, new Route({ ...data, laps }));
  return routeCache.get(key);
}

// ---------- Nawigacja ----------
const VIEWS = ['start', 'workouts', 'routes', 'progress'];
let view = 'start';

function setView(name) {
  view = name;
  document.body.dataset.view = rideInProgress() ? 'ride' : name;
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== name;
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.go === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $(`view-${name}`).scrollTop = 0;
  renderView();
}

/** Ekran jazdy widać od Startu do zakończenia; poza jazdą – zakładki. */
function syncCockpit() {
  const on = rideInProgress();
  document.body.dataset.view = on ? 'ride' : view;
  $('view-ride').hidden = !on;
  if (on) { applyDashMode(); renderStartButton(); } else renderView();
  lastDraw = 0;
}

function renderView() {
  if (rideInProgress() || !route) return;
  if (view === 'start') renderStart();
  else if (view === 'workouts') renderWorkouts();
  else if (view === 'routes') renderRoutes();
  else renderProgress();
}

// ---------- Ekran Start ----------
let heroMap = null;
let heroKey = '';
let paceKey = '';
let paceNext = '';

function renderStart() {
  const w = isWorkout();
  $('view-start').classList.toggle('work', w);
  $('start-route').hidden = w;
  $('start-workout').hidden = !w;
  $('hero-profile').hidden = w || !route.shape; // bez mapy profil jest w dużym polu
  if (w) renderStartWorkout(); else renderStartRoute();
  $('today').hidden = w;
  if (!w) {
    const r = suggestion();
    $('today').dataset.id = r.id;
    $('today').innerHTML = todayRow(r);
  }
  renderChips();
}

const suggestion = () => recommend({ rides: rides.list(), form: fit.form, ftp: ftpW(), ftpKnown: ftpKnown() });

function renderStartRoute() {
  $('hero-title').textContent = titleOf(route.name);
  $('hero-sub').textContent = `${route.laps > 1 ? `${lapsText(route.laps)} · ` : ''}${fmt(route.total / 1000, 1)} km · ${fmt(route.totalGain)} m w górę`;
  $('start-laps').hidden = !route.closed;
  $('start-laps-n').textContent = lapsText(route.laps);
  const mapped = !!route.shape;
  $('hero-map').hidden = !mapped;
  $('hero-chart').hidden = mapped;
  requestAnimationFrame(() => {
    if (isWorkout() || view !== 'start' || rideInProgress()) return;
    if (mapped) {
      heroMap ||= new RouteMap($('hero-map'));
      heroMap.tiles = !!settings.tiles;
      const h = $('hero-map').clientHeight;
      const key = [route.id, $('hero-map').clientWidth, h, heroMap.tiles].join('|');
      if (key !== heroKey) heroMap.show({ route, pad: { t: h < 260 ? 20 : 34, r: 30, b: Math.max(56, Math.min(96, 0.27 * h)), l: 30 } });
      heroKey = key; // ta sama trasa i rozmiar: mapa zostaje, bez ponownego wczytywania
    } else drawFullProfile($('hero-chart'), route, 0, { preview: true });
    drawFullProfile($('hero-profile'), route, 0, { plain: true });
  });
  // Prognoza czasu liczy całą trasę krok po kroku – po narysowaniu ekranu i tylko, gdy coś się zmieniło.
  const p = physicsParams();
  const ftp = ftpW();
  const key = [route.id, route.laps, route.total, ftp, p.riderMass, p.bikeMass, p.cda].join('|');
  if (key === paceKey) return;
  paceNext = key;
  $('pace').textContent = '\u00a0';
  setTimeout(() => {
    if (paceNext !== key) return; // w międzyczasie zmieniła się trasa albo ustawienia
    const t = rideTime(route, 0.74 * ftp, p);
    paceKey = key;
    const h = Math.floor(t / 3600), m = Math.round((t % 3600) / 60);
    $('pace').innerHTML = `Tempo startowe przy FTP ${fmt(ftp)} W: <b>${fmt(0.7 * ftp)}–${fmt(0.78 * ftp)} W</b>. Cała trasa zajmie ok. <b>${m === 60 ? h + 1 : h}:${String(m % 60).padStart(2, '0')} h</b>.`;
  }, 60);
}

function renderStartWorkout() {
  const p = workout;
  $('hero-title').textContent = p.name;
  $('hero-sub').textContent = [CATEGORIES.find((c) => c.id === p.cat)?.name, `${p.test ? 'ok. ' : ''}${fmtDur(p.typical)}`, ...(p.test ? [] : [`TSS ${fmt(p.tss)}`])].join(' · ');
  $('hero-map').hidden = true;
  $('hero-chart').hidden = false;
  $('w-desc').textContent = p.desc;
  for (const el of document.querySelectorAll('.power, #feel')) el.hidden = !!p.test;
  const feel = feelToday() || 'ok';
  for (const b of document.querySelectorAll('#feel button')) b.setAttribute('aria-pressed', String(b.dataset.feel === feel));
  $('pw-watts').textContent = fmt(peakFrac(p) * run.scale * ftpW());
  $('pw-factor').textContent = `${fmt(run.scale * 100)}%`;
  $('pw-why').textContent = p.test
    ? 'Test zawsze idzie według planu. Rób go na świeżych nogach – najlepiej po lżejszym dniu.'
    : !settings.adapt ? `Według planu od FTP ${ftpW()} W. Dopasowanie do formy jest wyłączone w ustawieniach.`
      : `${fit.form.reasons.length ? `${cap(fit.form.reasons.join(', '))}.` : 'Według planu – forma nie wymaga zmian.'} FTP ${ftpW()} W.` +
        `${ergDash() ? fit.model ? ' W trakcie pilnuję tętna i kadencji.' : ' W trakcie pilnuję kadencji, a po dwóch jazdach z pulsometrem także tętna.' : ''}`;
  requestAnimationFrame(() => {
    if (!isWorkout() || view !== 'start' || rideInProgress()) return;
    drawWorkout($('hero-chart'), run, { ftp: ftpW(), plain: true });
  });
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Lampki sprzętu na ekranie Start: stan i odczyt na żywo. */
function renderLamps(now, cur) {
  const lamp = (id, dev, text) => {
    const st = deviceState(dev);
    $(`lamp-${id}`).dataset.state = st;
    $(`lv-${id}`).textContent = st === 'on' ? text : st === 'connecting' ? 'Łączenie…' : 'Połącz';
  };
  lamp('trainer', trainer, now - live.trainerAt < 3000 ? `${fmt(cur.power)} W` : 'Gotowy');
  lamp('hrm', hrm, cur.hr ? fmt(cur.hr) : 'Gotowe');
  const on = clicks.connectedCount;
  $('lv-click').textContent = on ? (ergDash() ? `${fmt((run?.scale ?? 1) * 100)}%` : `Bieg ${gear + 1}`) : 'Połącz';
}

// ---------- Ekrany: treningi, trasy, postępy ----------
let workoutCat = 'all';
let workoutTime = 'all';

function renderWorkouts() {
  if (!$('w-cats').children.length) {
    const f = workoutFilters();
    $('w-cats').innerHTML = f.cats;
    $('w-times').innerHTML = f.times;
  }
  // Tylko zaznaczenie – pasek filtrów zostaje tam, gdzie go przewinięto.
  for (const b of $('w-cats').children) b.setAttribute('aria-pressed', String(b.dataset.cat === workoutCat));
  for (const b of $('w-times').children) b.setAttribute('aria-pressed', String(b.dataset.time === workoutTime));
  const o = { ftp: ftpW(), factor: fit.factor };
  $('pick').innerHTML = todayPick(suggestion(), o);
  $('workouts').innerHTML = workoutsHtml({ cat: workoutCat, time: workoutTime, ...o, selectedId: isWorkout() ? workout.id : null, rides: rides.list() });
}

function renderRoutes() {
  $('routes').innerHTML = library.list().map((r) => {
    const laps = r.closed ? library.lapsFor(r.id) : 1;
    const active = !isWorkout() && r.id === route.id;
    return routeRow(r, { route: r.id === route.id ? route : library.route(r.id), laps, active });
  }).join('');
  $('m-route').textContent = `Wybrana trasa: ${routeDetailText()}${route.shape ? '' : ' Wczytano ją przed dodaniem map – wczytaj plik jeszcze raz, żeby zobaczyć mapę.'}`;
}

let weekSel = 7;
let ridesShown = 12;
let formStrips = null;
const FORM_COLORS = { fit: '#3fae8c', fat: '#d9694a', load: '#5f7f90' };

function renderProgress() {
  $('p-form').innerHTML = formHtml(fit);
  $('p-ftp').innerHTML = ftpHtml(fit, { known: ftpKnown(), adapt: !!settings.adapt });
  formStrips?.destroy();
  formStrips = null;
  const box = $('p-strips');
  box.replaceChildren();
  box.hidden = !fit.load;
  if (fit.load) {
    const d = fit.load.days.slice(-56);
    const last = d.at(-1);
    formStrips = new Strips(box.appendChild(document.createElement('div')), {
      x: d.map((x) => x.day), x0: Math.min(d[0].day, last.day - 20) - 0.6, x1: last.day + 0.6, kind: 'day', label: 'Kondycja, zmęczenie i obciążenie',
      strips: [
        { height: 110, zero: true, minSpan: 20, series: [
          { label: 'Kondycja', values: d.map((x) => x.fit), color: FORM_COLORS.fit, rest: '', restNote: '' },
          { label: 'Zmęczenie', values: d.map((x) => x.fat), color: FORM_COLORS.fat, rest: '', restNote: '' }] },
        { height: 64, zero: true, minSpan: 40, type: 'bars', series: [{ label: 'Jazdy', unit: 'TSS', values: d.map((x) => x.tss), color: FORM_COLORS.load, rest: '', restNote: 'obciążenie dnia (TSS)' }] },
      ],
    });
  }
  renderWeeks();
  const list = rides.list();
  $('p-rides').innerHTML = list.length
    ? list.slice(0, ridesShown).map((e) => rideRow(e, routeFor(e))).join('') + (list.length > ridesShown ? '<button type="button" class="btn wide" data-act="more">Pokaż starsze</button>' : '')
    : '<p class="note">Tu pojawią się Twoje jazdy – z mapą, przewyższeniem i wykresami.</p>';
}

function renderWeeks() {
  $('p-weeks').innerHTML = weeksHtml(weeks(rides.list(), { ftp: ftpW() }), weekSel);
}

// ---------- Urządzenia ----------
function createDevices() {
  for (const d of [trainer, hrm]) { try { d?.disconnect(); } catch { /* ignoruj */ } }
  if (settings.demo) {
    trainer = new DemoTrainer();
    hrm = new DemoHrm(trainer);
  } else {
    trainer = new FtmsTrainer();
    trainer.hubWanted = settings.shiftMode !== 'ftms';
    hrm = new HeartRateMonitor();
  }
  trainer.addEventListener('mode', (e) => {
    control.reset();
    ergOn = false; // po (ponownym) połączeniu ERG zaczyna łagodnie od nowa
    loadGarminSync();
    if (!settings.demo) {
      toast(e.detail === 'native'
        ? 'Trenażer: natywne biegi – zmiana biegu działa od razu'
        : 'Trenażer: biegi przez symulację FTMS (tryb awaryjny)', 4000);
    }
    renderChips();
    pushTrainer(performance.now(), true);
  });
  trainer.addEventListener('data', (e) => {
    const d = e.detail;
    if (d.power !== undefined) live.power = d.power;
    if (d.cadence !== undefined) live.cadence = d.cadence;
    if (d.speedKmh !== undefined) { live.speedKmh = d.speedKmh; live.speedAt = d.t; }
    if (d.heartRate) live.trainerHr = d.heartRate;
    live.trainerAt = d.t;
    powerHist.push({ t: d.t, p: live.power });
    if (powerHist.length > 60) powerHist = powerHist.filter((x) => d.t - x.t <= 3000);
  });
  trainer.addEventListener('state', () => {
    control.reset();
    if (trainer.state !== 'on') ergOn = false;
    renderChips();
  });
  trainer.addEventListener('warning', (e) => toast(e.detail, 6000));
  hrm.addEventListener('data', (e) => { live.hr = e.detail.hr; live.hrAt = e.detail.t; });
  hrm.addEventListener('state', renderChips);
  if (settings.demo) { trainer.connect(); hrm.connect(); }
  renderChips();
}

clicks.addEventListener('shift', (e) => shift(e.detail));
clicks.addEventListener('state', () => { renderChips(); updateBanner(); });
clicks.addEventListener('warning', (e) => toast(e.detail, 6000));

async function choose(dev) {
  try {
    await dev.choose();
  } catch (e) {
    if (e?.name === 'NotFoundError') return; // użytkownik anulował wybór
    const msg = String(e?.message || e).trim();
    log(`Wybór urządzenia: ${msg}${e?.name && e.name !== 'Error' ? ` (${e.name})` : ''}`);
    // Bluefy zgłasza czasem sam kod błędu Bluetooth (np. „2”), zwykle gdy iPhone jest zajęty innym połączeniem.
    toast(/^\d+$/.test(msg)
      ? `Bluetooth odmówił (kod ${msg}). Spróbuj jeszcze raz za chwilę. Nie pomaga: wyłącz i włącz Bluetooth w iPhonie albo zamknij i otwórz Bluefy.`
      : msg, 7000);
  }
}

function deviceState(dev) {
  if (dev?.renewing) return 'on';
  return dev?.state || 'off';
}

function renderChips() {
  $('chip-trainer').dataset.state = deviceState(trainer);
  $('chip-hrm').dataset.state = deviceState(hrm);
  $('lamp-trainer').dataset.state = deviceState(trainer);
  $('lamp-hrm').dataset.state = deviceState(hrm);
  clicks.units.forEach((u, i) => {
    const st = u.locked && deviceState(u) === 'on' ? 'warn' : deviceState(u);
    $(`dot-click-${i}`).dataset.state = st;
    $(`lamp-click-${i}`).dataset.state = st;
  });
  const txt = (dev, fem = false) => {
    const st = deviceState(dev);
    if (st === 'connecting') return 'łączenie…';
    const drops = dev.drops ? `, przerwy w połączeniu: ${dev.drops}` : '';
    return st === 'on' ? `połączon${fem ? 'a' : 'y'}${dev.name ? ` – ${dev.name}` : ''}${drops}` : `niepołączon${fem ? 'a' : 'y'}`;
  };
  if (trainer) { $('m-trainer').textContent = txt(trainer); $('m-btn-trainer').textContent = trainer.state === 'off' ? 'Połącz' : 'Rozłącz'; }
  $('m-shift').textContent = !trainer?.connected ? 'trenażer niepołączony'
    : trainer.mode === 'native' ? 'teraz: natywne biegi w trenażerze'
      : trainer.mode === 'ftms' ? 'teraz: symulacja FTMS' : 'ustalanie…';
  if (hrm) { $('m-hrm').textContent = txt(hrm); $('m-btn-hrm').textContent = hrm.state === 'off' ? 'Połącz' : 'Rozłącz'; }
  clicks.units.forEach((u, i) => {
    $(`m-click-${i}-title`).textContent = u.displayName;
    $(`m-click-${i}`).textContent = txt(u, true) + (u.battery != null ? `, bateria ${u.battery}%` : '') +
      (u.locked && deviceState(u) === 'on' ? ', zablokowana (brak odblokowania w aplikacji Zwift) – lżejszy bieg: „B” na prawej' : '');
    $(`m-btn-click-${i}`).textContent = deviceState(u) === 'off' ? 'Połącz' : 'Rozłącz';
  });
}

// ---------- Biegi i intensywność ----------
function shift(dir) {
  if (ergDash()) { adjustIntensity(dir); return; } // trening z ERG: −/+ zmienia intensywność, nie bieg
  const ng = clampGear(gear + dir);
  if (ng === gear) return;
  garminSync.onShift(performance.now(), sentRatio(gear), sentRatio(ng));
  gear = ng;
  pushTrainer(performance.now(), true); // najpierw trenażer – opór ma się zmienić od razu
  save('gear', gear);
  $('v-gear').textContent = String(gear + 1);
  setText('v-ratio', fmt(GEAR_RATIOS[gear], 2));
  flash('tile-gear');
}

/** Intensywność treningu ±2% (przyciski −/+ i manetki). W teście FTP moc rośnie według planu. */
function adjustIntensity(dir) {
  if (!run) return;
  if (run.plan.test) {
    toast('W teście moc rośnie sama – intensywności nie zmienisz', 2500);
    return;
  }
  if (!run.adjust(dir * 0.02, 'user')) return;
  coach?.onUser(run.t, dir); // automat ustępuje: czeka, a po zmniejszeniu już sam nie dodaje
  pushTrainer(performance.now(), true);
  $('v-gear').textContent = fmt(run.intensity * 100);
  flash('tile-gear');
  if (!rideInProgress()) { renderView(); return; }
  toast(`Intensywność ${fmt(run.intensity * 100)}% – cel ${fmt(run.frac() * ftpW())} W`, 1500);
}

function pushTrainer(now, force = false) {
  if (!trainer?.connected) return;
  // Trening mocy w trakcie jazdy: trenażer trzyma zadaną moc (ERG).
  const base = ergBase();
  if (base != null) {
    const t = now / 1000;
    if (!ergOn) {
      ergOn = true;
      ergGov.reset(t);
      ergCheck.reset();
    }
    const fresh = now - live.trainerAt < 3000;
    const w = ergGov.watts(t, base, fresh ? live.cadence : 0, { protect: !run.plan.test });
    if (ergGov.relief && !reliefShown) {
      run.relief++;
      toast('Za niska kadencja – zmniejszam opór. Rozkręć nogi, moc wróci sama.', 4000);
    } else if (!ergGov.relief && reliefShown) coach?.onRelief();
    reliefShown = ergGov.relief;
    ergSentW = w;
    ergVia = ergMethod();
    trainer.setErg(w, { via: ergVia });
    return;
  }
  if (ergOn) { ergOn = false; control.reset(); force = true; }
  if (!route) return;
  const params = physicsParams();
  // Trening mocy bez ERG (ręcznie), rozgrzewka i pauza: płaska droga.
  const grade = session.running && !isWorkout() ? route.gradeAt(session.distance) : 0;
  const difficulty = settings.difficulty / 100;
  if (trainer.mode === 'native') {
    // Natywne biegi: trenażer dostaje przełożenie i nachylenie i sam liczy opór (jak w Zwift i Rouvy).
    // Dla zegarka: przełożenie ×k i opory przeliczone tak, że moment na korbie jest ten sam (k = 1, gdy wyłączone).
    const t = transformNative({
      ratio: GEAR_RATIOS[gear],
      grade: grade * difficulty * 100, // %
      crr: params.crr,
      cw: params.rho * params.cda, // kg/m (siła = ½·Cw·v², jak ANT+ FE-C)
    }, garminSync.k);
    trainer.setNative({
      ratio: t.ratio,
      grade: Math.round(t.grade * 100) / 100, // % z dokładnością 0,01
      riderKg: params.riderMass,
      bikeKg: params.bikeMass,
      cw: Math.round(t.cw * 1000) / 1000,
      crr: Math.round(t.crr * 100000) / 100000,
    });
    return;
  }
  if (trainer.mode !== 'ftms') return; // trwa ustalanie sposobu sterowania
  const p = control.compute({ grade, gearRatio: GEAR_RATIOS[gear], params, difficulty });
  if (control.shouldSend(p, now) || force) {
    control.last = p;
    control.lastSentAt = now;
    trainer.setSimulation(p);
  }
}

// ---------- Tryb ERG: trenażer trzyma moc ----------
/** Jak trenażer trzyma moc: 'hub' (protokół Zwift), 'ftms' albo 'off' (ręcznie – biegami). */
function ergMethod() {
  if (settings.erg === 'off') return 'off';
  const st = String(load(ERG_KEY, {})[matchKey || 'trenazer'] || '');
  if (st === 'off') return 'off';
  if (trainer?.mode === 'ftms' || settings.erg === 'ftms' || st.startsWith('ftms')) return 'ftms';
  return 'hub';
}

/** Trening mocy z ERG: przyciski −/+ i manetki zmieniają intensywność zamiast biegów. */
const ergDash = () => isWorkout() && ergMethod() !== 'off';

/** Cel ERG [W] w tej chwili albo null, gdy trenażer ma być w symulacji. */
function ergBase() {
  if (!isWorkout() || !run || !session.running || run.done || ergMethod() === 'off') return null;
  return Math.round(run.frac() * ftpW());
}

/** Werdykt sprawdzenia: trenażer trzyma moc albo nie – wtedy zapasowy sposób (FTMS), a w końcu ręcznie. */
function onErgVerdict(v) {
  const key = matchKey || 'trenazer';
  const all = load(ERG_KEY, {});
  const via = ergVia === 'ftms' ? 'ftms' : 'hub';
  const viaText = via === 'hub' ? 'protokół Zwift' : 'FTMS';
  if (v === 'ok') {
    if (all[key] !== `${via}-ok`) {
      all[key] = `${via}-ok`;
      save(ERG_KEY, all);
      log(`ERG: trenażer trzyma zadaną moc (${viaText}) – działa`);
    }
    return;
  }
  if (via === 'hub' && settings.erg === 'auto' && trainer?.mode === 'native') {
    all[key] = 'ftms';
    log('ERG: trenażer nie trzymał mocy w protokole Zwift – przechodzę na ERG przez FTMS');
    toast('Trenażer nie trzymał zadanej mocy – próbuję innego sposobu sterowania (FTMS)', 6000);
  } else {
    all[key] = 'off';
    log(`ERG: trenażer nie trzyma zadanej mocy (${viaText}) – trening dalej ręcznie, biegami`);
    toast('Trenażer nie trzyma zadanej mocy. Trening dalej ręcznie: dobieraj biegi, żeby trzymać cel (Ustawienia → Sterowanie mocą).', 9000);
    coach = null; // moc zależy teraz od biegów – automat nie ma czym sterować
  }
  save(ERG_KEY, all);
  ergOn = false;
  applyDashMode();
  pushTrainer(performance.now(), true);
}

function ergText() {
  if (settings.erg === 'off') return 'ręcznie – cel widać na ekranie, moc dobierasz biegami';
  const st = String(load(ERG_KEY, {})[matchKey || 'trenazer'] || '');
  if (st === 'off') return 'trenażer nie trzymał zadanej mocy – teraz ręcznie (wybierz ponownie, żeby spróbować jeszcze raz)';
  const via = ergMethod() === 'ftms' ? 'FTMS' : 'protokół Zwift';
  if (st.endsWith('-ok')) return `działa – trenażer trzyma moc (${via})`;
  return `trenażer trzyma moc (${via}); aplikacja sprawdzi to na początku treningu`;
}

// ---------- Ta sama prędkość w zegarku Garmin ----------
// Zegarek zapisuje prędkość z trenażera. Trenażer dostaje przełożenie ×k i przeliczone opory: jazda (moment
// na korbie) bez zmian, a prędkość trenażera = prędkość w aplikacji. Najpierw sprawdzamy przy zmianach biegów,
// czy trenażer liczy prędkość z przełożenia; wynik zapamiętujemy osobno dla każdego trenażera.
let syncToasted = false;
const sentRatio = (g) => GEAR_RATIOS[g] * garminSync.k;

function loadGarminSync() {
  matchKey = trainer?.device?.id || trainer?.name || 'trenazer';
  const st = load('trainer.speedsync', {})[matchKey];
  garminSync.status = st === 'ok' || st === 'no' ? st : 'unknown';
  garminSync.scores = [];
  remove('trainer.match'); // poprzednia wersja (zmiana oporu) – już nieużywana
}

function sampleGarminSync(now, dt, cadence, trainerKmh) {
  if (trainer?.mode !== 'native' || !trainerKmh) return;
  const before = garminSync.status;
  const changed = garminSync.sample({ t: now, dt, cadence, trainerKmh, sentRatio: sentRatio(gear), appSpeed: physics.v, enabled: !!settings.garminMatch && !ergOn });
  if (garminSync.status !== before) {
    const all = load('trainer.speedsync', {});
    all[matchKey || 'trenazer'] = garminSync.status;
    save('trainer.speedsync', all);
    log(garminSync.status === 'ok'
      ? 'Zegarek: trenażer liczy prędkość z przełożenia – włączam tę samą prędkość co w aplikacji'
      : 'Zegarek: prędkość trenażera nie zależy od przełożenia – nie da się jej dopasować bez zmiany oporu');
  }
  if (!changed) return;
  pushTrainer(now, true);
  if (garminSync.k !== 1 && !syncToasted) {
    syncToasted = true;
    log(`Zegarek: prędkość z aplikacji (przełożenie w trenażerze ×${fmt(garminSync.k, 2)}, opór bez zmian)`);
  }
}

function matchText() {
  if (!settings.garminMatch) return 'wyłączone – zegarek zapisze prędkość liczoną przez trenażer';
  if (garminSync.status === 'no') return 'niemożliwe z tym trenażerem: jego prędkość nie zależy od biegu';
  if (garminSync.status !== 'ok') {
    const n = garminSync.scores.length;
    return `sprawdzam przy zmianach biegów (${n}/3) – jazda i opór bez zmian`;
  }
  return `działa – zegarek dostaje prędkość z aplikacji (×${fmt(garminSync.k, 2)}), jazda i opór bez zmian`;
}

// ---------- Pętla główna ----------
function tick() {
  const now = performance.now();
  const dt = Math.min(1, (now - lastTick) / 1000);
  lastTick = now;
  const fresh = now - live.trainerAt < 3000;
  const power = fresh ? live.power : 0;
  const cadence = fresh ? live.cadence : 0;
  let hr = now - live.hrAt < 5000 ? live.hr : 0;
  if (!hr && fresh && live.trainerHr) hr = live.trainerHr;
  // Krótka przerwa w połączeniu z pulsometrem: na ekranie zostaje ostatnie tętno (do 15 s), do średnich nie wchodzi.
  const hrReconnecting = hrm && hrm.device && !hrm.userDisconnect && hrm.state !== 'on';
  const hrShown = hr || (hrReconnecting && now - live.hrAt < 15000 ? live.hr : 0);
  const trainerKmh = fresh && now - live.speedAt < 3000 ? live.speedKmh : 0;

  physics.setParams(physicsParams());
  if (session.running) {
    if (!isWorkout()) tickRoute(dt, power, hr, cadence, trainerKmh);
    else if (run) tickWorkout(dt, power, hr, cadence, trainerKmh);
  } else {
    physics.step(power, 0, dt); // rozgrzewka i pauza: prędkość na płaskim, bez naliczania dystansu
  }

  if (fresh) control.observe(cadence, live.speedKmh);
  sampleGarminSync(now, dt, cadence, trainerKmh);
  if (trainer instanceof DemoTrainer) {
    const c = isWorkout() && session.running ? run?.step.cad : null;
    trainer.cadenceHint = c ? (c[0] + c[1]) / 2 : null;
  }
  pushTrainer(now);
  // Czy trenażer naprawdę trzyma zadaną moc (pełna moc od kilku sekund, normalna kadencja).
  if (ergOn && fresh && ergGov.steady(now / 1000)) {
    const v = ergCheck.sample(now / 1000, ergSentW, power, cadence);
    if (v) onErgVerdict(v);
  }
  const cur = { power, cadence, hr: hrShown };
  if (rideInProgress()) render(now, cur);
  else if (view === 'start') renderLamps(now, cur);
  if (now - lastDraw > 1000) { lastDraw = now; drawSlow(); }
  if (now - lastSave > 5000) { lastSave = now; autosave(); }
}

/** Raz na sekundę: wykresy ekranu jazdy, pasek ostrzeżeń, teksty w otwartych ustawieniach. */
function drawSlow() {
  if (rideInProgress()) {
    if (isWorkout() && run) {
      const ftp = ftpW();
      const total = run.plan.total;
      const span = Math.min(11 * 60, total);
      const from = Math.max(0, Math.min(total - span, run.t - 60));
      drawWorkout($('c-ahead'), run, { ftp, from, to: from + span, ahead: true });
      drawWorkout($('c-profile'), run, { ftp });
    } else {
      drawAhead($('c-ahead'), route, session.distance);
      drawFullProfile($('c-profile'), route, session.distance);
    }
  }
  updateBanner();
  if (!$('menu').open) return;
  $('m-diag').textContent = diagText();
  $('m-match').textContent = matchText();
  $('m-erg').textContent = ergText();
}

function tickRoute(dt, power, hr, cadence, trainerKmh) {
  const prevLap = route.lapIndex(session.distance);
  physics.step(power, route.gradeAt(session.distance), dt, route.speedCap(session.distance));
  session.update({ dt, power, hr, cadence, speed: physics.v, trainerSpeed: trainerKmh / 3.6 });
  if (session.distance > route.total) session.distance = route.total;
  rec.add({ dt, power, hr, cadence, distance: session.distance, speed: physics.v });
  if (session.distance >= route.total) {
    finishRide(true);
    return;
  }
  const lap = route.lapIndex(session.distance);
  if (lap > prevLap) {
    session.markLap();
    const l = session.laps[session.laps.length - 1];
    toast(`Pętla ${lap + 1}/${route.laps}! Poprzednia: ${fmtTime(l.time)}, śr. ${fmt(l.avgPower)} W`, 6000);
  }
}

let remindK = 0;
function tickWorkout(dt, power, hr, cadence, trainerKmh) {
  physics.step(power, 0, dt); // prędkość wirtualna na płaskiej drodze
  session.update({ dt, power, hr, cadence, speed: physics.v, trainerSpeed: trainerKmh / 3.6 });
  coachStep(dt, power, hr, cadence);
  const targetW = Math.round(run.frac() * ftpW());
  rec.add({ dt, power, hr, cadence, distance: session.distance, speed: physics.v, target: targetW });
  const prev = run.index;
  const ev = run.update({ dt, power, hr, cadence, targetW });
  if (ev.rampEnded) {
    const r = run.result;
    log(r ? `Test FTP: najlepsza minuta ${r.best60} W → FTP ${r.ftp} W` : 'Test FTP: bez wyniku');
    if (r) toast(`Koniec testu! FTP ≈ ${r.ftp} W (75% najlepszej minuty: ${r.best60} W). Teraz luźno – schłodzenie.`, 9000);
  }
  if (ev.done) {
    finishRide(true);
    return;
  }
  const s = run.step;
  if (run.index !== prev) {
    remindK = 0;
    if (!ev.rampEnded) announceStep(s);
    return;
  }
  if (s.remind) {
    const k = Math.floor((run.t - s.start) / s.remind.every);
    if (k > remindK) { remindK = k; toast(s.remind.text, 7000); }
  }
  // Zapowiedź mocnego odcinka 10 s wcześniej (w seriach krótkich odcinków tylko przed całą serią).
  const nx = run.next;
  if (nx && nx.kind === 'work' && run.left <= 10 && run.left + dt > 10 && (nx.g == null ? nx.dur >= 60 : nx.g !== s.g)) {
    toast(`Za 10 s: ${nx.g == null ? nx.name : nx.set} – ${fmt(nx.from * run.scale * ftpW())} W przez ${fmtClock(nx.dur)}`, 3000);
  }
}

const COACH_TEXT = {
  'hr-high': (c) => `Tętno o ${c.dev} wyższe niż zwykle w tym odcinku – zmniejszam`,
  'hr-low': (c) => `Tętno o ${Math.abs(c.dev)} niższe niż zwykle w tym odcinku – dodaję`,
  'hr-back': () => 'Tętno wróciło do normy – dodaję',
  cadence: () => 'Kadencja ucieka – zmniejszam',
  relief: () => 'Moc była za duża – dalej lżej',
};

/** Dopasowanie mocy w trakcie: tętno i kadencja wobec tego, co zwykle (sim/coach.js). Tylko gdy moc trzyma trenażer. */
function coachStep(dt, power, hr, cadence) {
  if (!coach || !ergOn || ergGov.relief || !ergGov.steady(performance.now() / 1000)) return;
  const frac = run.frac();
  const planned = (frac * (run.intensity - run.coach)) / run.intensity;
  const c = coach.update({ t: run.t, dt, step: run.step, planned, hr, cadence, power, target: frac * ftpW(), applied: run.coach });
  if (!c || !run.adjust(c.delta, 'coach')) return;
  pushTrainer(performance.now(), true);
  const text = `${COACH_TEXT[c.why](c)} ${c.delta < 0 ? 'o ' : ''}${fmt(Math.abs(c.delta) * 100)}%: cel ${fmt(run.frac() * ftpW())} W`;
  log(`Dopasowanie: ${text} (intensywność ${fmt(run.intensity * 100)}%)`);
  toast(text, 6000);
  flash('tile-gear');
}

/** Komunikat na początku odcinka (serie z krótkimi odcinkami – raz, na początku serii). */
function announceStep(s) {
  const ftp = ftpW();
  const w = (x) => fmt(x * run.scale * ftp);
  if (s.g != null) {
    const inSet = run.plan.steps.filter((x) => x.g === s.g);
    if (inSet.some((x) => x.dur < 60)) {
      if (inSet[0] !== s) return;
      const [a, b] = inSet;
      const n = inSet.filter((x) => x.kind === 'work' && x.from === a.from && x.dur === a.dur).length;
      toast(`${s.set}: ${n} × (${fmtClock(a.dur)} na ${w(a.from)} W${b ? `, ${fmtClock(b.dur)} na ${w(b.from)} W` : ''})`, 5000);
      return;
    }
  }
  const parts = [`${s.name}: ${w(s.from) === w(s.to) ? w(s.from) : `${w(s.from)}→${w(s.to)}`} W`, fmtClock(s.dur)];
  if (s.cad) parts.push(`${s.cad[0]}–${s.cad[1]} obr./min`);
  toast(parts.join(' · ') + (s.text ? ` – ${s.text}` : ''), s.text ? 6000 : 3500);
}

function power3s(now) {
  const recent = powerHist.filter((x) => now - x.t <= 3000);
  if (!recent.length || now - live.trainerAt > 3000) return null;
  return recent.reduce((s, x) => s + x.p, 0) / recent.length;
}

/** Krótki błysk pola po zmianie biegu lub intensywności. */
function flash(id) {
  $(id).animate?.([{ backgroundColor: '#2b5a5a' }, { backgroundColor: '#0a161d' }], { duration: 450, easing: 'ease-out' });
}

// ---------- Ekran jazdy: trasa albo trening mocy ----------
const DASH = {
  route: { 'l-grade': 'Nachylenie', 'u-grade': '%', 'l-speed': 'Prędkość', 'u-speed': 'km/h', 'l-power': 'Moc 3 s', 'u-power': 'W', 'l-a-speed': 'Śr. prędkość', 'u-a-speed': 'km/h', 'l-a-np': 'W górę', 'u-a-np': 'm', 's-cad': 'obr./min' },
  workout: { 'l-grade': 'Cel', 'u-grade': 'W', 'l-speed': 'Moc 3 s', 'u-speed': 'W', 'l-power': 'Do końca odcinka', 'u-power': '', 'l-a-speed': 'TSS', 'u-a-speed': '', 'l-a-np': 'NP', 'u-a-np': 'W' },
};
const SUBS = {
  gear: '<span class="lw">przełożenie</span><span class="sw">przeł.</span> <b id="v-ratio">—</b>',
  dist: '<span class="lw">do mety</span><span class="sw">meta</span> <b id="v-togo">—</b>',
  time: 'meta ~<b id="v-eta">—</b>',
};
let dashMode = 'route';

/** Pola pod trasę ('route'), trening z ERG ('erg') albo trening ręczny – biegami ('manual'). */
function applyDashMode() {
  const m = !isWorkout() ? 'route' : ergDash() ? 'erg' : 'manual';
  if (m === dashMode) return;
  dashMode = m;
  $('view-ride').classList.toggle('work', m !== 'route');
  for (const [id, text] of Object.entries(m === 'route' ? DASH.route : DASH.workout)) $(id).textContent = text;
  $('l-gear').textContent = m === 'erg' ? 'Intensywność' : 'Bieg';
  $('u-gear').textContent = m === 'erg' ? '%' : '/24';
  $('s-gear').innerHTML = m === 'erg' ? '' : SUBS.gear;
  if (m === 'route') {
    $('s-dist').innerHTML = SUBS.dist;
    $('s-time').innerHTML = SUBS.time;
    $('v-cad').classList.remove('off');
  }
  $('btn-up').setAttribute('aria-label', m === 'erg' ? 'Większa intensywność' : 'Cięższy bieg');
  $('btn-down').setAttribute('aria-label', m === 'erg' ? 'Mniejsza intensywność' : 'Lżejszy bieg');
  lastDraw = 0;
}

function render(now, cur) {
  applyDashMode();
  if (isWorkout() && run) renderWorkout(now, cur);
  else renderRoute(now, cur);
  $('v-hr').textContent = cur.hr ? fmt(cur.hr) : '—';
  $('s-hr').innerHTML = session.hrMax ? `maks. <b>${fmt(session.hrMax)}</b>` : '\u00a0';
  $('a-power').textContent = session.powerTime > 5 ? fmt(session.avgPower) : '—';
  $('a-hr').textContent = session.hrTime > 5 ? fmt(session.avgHr) : '—';
}

function renderRoute(now, cur) {
  const d = session.distance;
  const g = route.gradeAt(d);
  $('v-grade').textContent = fmtGrade(g);
  const tile = $('tile-grade');
  tile.style.setProperty('--c', gradeColor(g));
  tile.style.setProperty('--tilt', String(Math.max(-1, Math.min(1, g / 0.08))));
  const climb = route.nextClimb(d);
  $('v-grade-sub').textContent = climb
    ? (climb.in < 30 ? `podjazd ${fmt(climb.length)} m, śr. ${fmtGrade(climb.grade)}%` : `za ${fmt(climb.in)} m: ${fmtGrade(climb.grade)}% (${fmt(climb.length)} m)`)
    : `następny 1 km: ${fmtGrade(route.gradeAhead(d, 1000))}%`;

  $('v-speed').textContent = fmt(physics.v * 3.6, 1);
  $('v-speed-sub').innerHTML = speedSubText(d);
  const p3 = power3s(now);
  $('v-power').textContent = p3 == null ? '—' : fmt(p3);
  $('s-power').innerHTML = session.powerTime > 30 ? `NP <b>${fmt(session.np)}</b>` : '\u00a0';
  $('v-cad').textContent = now - live.trainerAt < 3000 ? fmt(cur.cadence) : '—';
  $('v-gear').textContent = String(gear + 1);
  setText('v-ratio', fmt(GEAR_RATIOS[gear], 2));
  $('v-dist').textContent = fmt(d / 1000, d < 99995 ? 2 : 1);
  const togo = Math.max(0, route.total - d);
  setText('v-togo', `${fmt(togo / 1000, 1)} km`);
  $('v-time').textContent = fmtTime(session.movingTime);
  const avg = session.avgSpeed;
  setText('v-eta', session.movingTime > 60 && avg > 1 ? fmtTime(session.movingTime + togo / avg) : '—');
  $('a-speed').textContent = session.movingTime > 5 ? fmt(avg * 3.6, 1) : '—';
  $('a-np').textContent = fmt(route.climbedTo(d).up);
  $('v-lap').textContent = route.laps > 1 ? `Pętla ${route.lapIndex(d) + 1}/${route.laps}` : titleOf(route.name);
}

const tssNow = () => {
  const IF = session.np / ftpW();
  return (session.movingTime / 3600) * IF * IF * 100;
};

function renderWorkout(now, cur) {
  const r = run;
  const ftp = ftpW();
  const s = r.step;
  const frac = r.frac();
  const target = Math.round(frac * ftp);
  const relief = ergOn && ergGov.relief;
  $('v-grade').textContent = fmt(relief ? ergSentW : target);
  const tile = $('tile-grade');
  tile.style.setProperty('--c', zoneColor(frac));
  tile.style.setProperty('--p', String(Math.min(1, (r.t - s.start) / s.dur)));
  $('v-grade-sub').innerHTML = targetSubText(r, s, relief);
  const p3 = power3s(now);
  $('v-speed').textContent = p3 == null ? '—' : fmt(p3);
  const avg = session.running ? r.stepAvg() : null;
  $('v-speed-sub').innerHTML = avg == null ? `cel <b>${fmt(target)}</b> W` : `śr. odcinka <b>${fmt(avg)}</b> W`;
  $('v-power').textContent = fmtClock(Math.ceil(r.left));
  const nx = r.next;
  $('s-power').innerHTML = nx ? `potem <b>${fmt(nx.from * r.scale * ftp)}</b> W` : 'ostatni odcinek';
  const cadFresh = now - live.trainerAt < 3000;
  $('v-cad').textContent = cadFresh ? fmt(cur.cadence) : '—';
  $('s-cad').innerHTML = s.cad ? `cel <b>${s.cad[0]}–${s.cad[1]}</b>` : 'obr./min';
  $('v-cad').classList.toggle('off', !!(s.cad && cadFresh && session.running && (cur.cadence < s.cad[0] - 3 || cur.cadence > s.cad[1] + 3)));
  if (dashMode === 'erg') {
    $('v-gear').textContent = fmt(r.scale * 100);
    $('s-gear').innerHTML = `FTP <b>${fmt(ftp)}</b> W${r.coach ? ' · auto' : ''}`;
  } else {
    $('v-gear').textContent = String(gear + 1);
    setText('v-ratio', fmt(GEAR_RATIOS[gear], 2));
  }
  $('v-dist').textContent = fmt(session.distance / 1000, 2);
  $('s-dist').innerHTML = `<b>${fmt(physics.v * 3.6, 1)}</b> km/h`;
  $('v-time').textContent = fmtTime(r.t);
  $('s-time').innerHTML = r.plan.test === 'ramp' && !r.rampEnded
    ? 'koniec: <b>do odmowy</b>'
    : `zostało <b>${fmtClock(Math.ceil(r.plan.total - r.t))}</b>`;
  $('a-speed').textContent = session.powerTime > 30 ? fmt(tssNow()) : '—';
  $('a-np').textContent = session.powerTime > 30 ? fmt(session.np) : '—';
  $('v-lap').textContent = r.plan.name;
}

/** Pod celem: nazwa odcinka, zapowiedź następnego albo prośba o rozkręcenie nóg. */
function targetSubText(r, s, relief) {
  if (relief) return '<b class="cw">rozkręć nogi – opór zmniejszony</b>';
  const left = Math.ceil(r.left);
  const nx = r.next;
  if (nx && left <= 10 && session.running) return `<b class="cw">za ${left} s:</b> ${fmt(nx.from * r.scale * ftpW())} W · ${fmtClock(nx.dur)}`;
  return esc(s.name);
}

/** Pod prędkością: ostrzeżenie przed zakrętem (jak na prawdziwej trasie trzeba zwolnić) albo średnia. */
function speedSubText(d) {
  const c = session.running ? route.nextSlow(d, 250) : null;
  if (c && (physics.v * 3.6 > c.vmax - 3 || c.dist < 40)) {
    const what = c.deg >= 150 ? 'nawrót' : 'zakręt';
    const where = c.dist > 8 ? ` za ${fmt(Math.round(c.dist / 10) * 10)} m` : '';
    return `<b class="cw">${what}${where}</b> · max ${c.vmax} km/h`;
  }
  return `śr. <b>${session.movingTime > 5 ? fmt(session.avgSpeed * 3.6, 1) : '—'}</b> km/h`;
}

function diagText() {
  const head = `bieg ${gear + 1} (przełożenie ${fmt(GEAR_RATIOS[gear], 2)})`;
  if (!trainer?.connected) return `${head}, trenażer niepołączony`;
  if (ergOn) {
    return `ERG: ${fmt(ergSentW)} W przez ${ergVia === 'ftms' ? 'FTMS' : 'protokół Zwift'}` +
      `${ergGov.relief ? ', opór zmniejszony (niska kadencja)' : ''}, ${ergText()}`;
  }
  if (trainer.mode === 'native') {
    const s = trainer.nativeSent;
    return `${head}, natywne biegi` +
      (trainer.ackRatio != null ? `, trenażer potwierdził ${fmt(trainer.ackRatio, 2)}${garminSync.k !== 1 ? ` (= ${fmt(GEAR_RATIOS[gear], 2)} × ${fmt(garminSync.k, 2)} dla zegarka)` : ''}` : ', czekam na potwierdzenie') +
      (s ? `, wysłano: nachylenie ${fmt(s.grade, 2)}%, Cw ${fmt(s.cw, 2)}, masa ${fmt(s.riderKg + s.bikeKg, 1)} kg` : '') +
      (performance.now() - live.speedAt < 3000 ? `, prędkość trenażera (zegarek) ${fmt(live.speedKmh, 1)} km/h` : '');
  }
  if (trainer.mode === 'ftms') {
    const p = control.last;
    return `${head}, symulacja FTMS, przełożenie fizyczne ${control.rpEff ? fmt(control.rpEff, 2) : '?'}` +
      `${control.calibrated ? '' : ' (kalibracja)'}, ` +
      (p ? `wysłano: nachylenie ${fmt(p.grade, 2)}%, Cw ${fmt(p.cw, 2)}` : 'brak wysłanych parametrów');
  }
  return `${head}, ustalanie sposobu sterowania…`;
}

function renderStartButton() {
  const b = $('btn-start');
  b.classList.toggle('resume', session.state === 'paused');
  b.textContent = session.state === 'paused' ? 'Wznów' : 'Pauza';
}

// ---------- Jazda: start / pauza (Wznów albo Zakończ) / koniec ----------
function startRide() {
  if (session.state !== 'idle' || !route) return;
  if (isWorkout() && (!run || run.plan !== workout)) { run = new WorkoutRun(workout); run.begin(workout.test ? 1 : fit.factor); }
  rec = new RideRecorder({ ftp: ftpW(), workout: isWorkout() });
  makeCoach();
  session.start();
  if (isWorkout()) {
    log(`Start treningu: ${workout.name} (FTP ${ftpW()} W, intensywność ${fmt(run.scale * 100)}%, ${ergMethod() === 'off' ? 'ręcznie' : `ERG przez ${ergMethod() === 'ftms' ? 'FTMS' : 'protokół Zwift'}`}` +
      `${coach ? `, dopasowanie: ${coach.model ? `tętno (${coach.model.rides} jazd) i kadencja` : 'kadencja'}` : ''})`);
    toast(trainer?.connected ? `Start! ${ergDash() ? 'Trenażer sam ustawi moc.' : 'Dobieraj biegi, żeby trzymać cel.'}` : 'Start – ale trenażer nie jest połączony', 3500);
  } else {
    log(`Start jazdy: ${route.name}`);
    toast(!trainer?.connected ? 'Start – ale trenażer nie jest połączony' : route.id === DEFAULT_ROUTE ? 'Start! Powodzenia w Hamburgu' : 'Start! Powodzenia', 3500);
  }
  requestWakeLock();
  syncCockpit();
  autosave();
}

/** Automat dopasowania mocy: tylko w treningu trzymanym przez trenażer, poza testem i gdy jest włączony. */
function makeCoach() {
  coach = isWorkout() && !workout.test && settings.adapt && ergDash() ? new Coach({ model: fit.model, hrMax: fit.hrMax }) : null;
}

function togglePause() {
  if (session.state === 'running') {
    session.pause();
    pausedAt = Date.now();
    showPause();
    renderStartButton();
    autosave();
  } else resumeRide();
}

function resumeRide() {
  if (session.state !== 'paused') return;
  if (Date.now() - pausedAt > 10000) rec.gap(); // po dłuższej przerwie „najlepsze 20 minut” liczy się od nowa
  session.resume();
  requestWakeLock();
  renderStartButton();
  autosave();
}

/** Pauza: okno z wyborem „Wznów” albo „Zakończ” (podsumowanie). */
function showPause() {
  const dlg = $('pause-dlg');
  if (dlg.open) return;
  const parts = [`<b>${fmtTime(isWorkout() ? run.t : session.movingTime)}</b>`];
  if (isWorkout()) parts.push(esc(workout.name), `zostało ${fmtClock(Math.max(0, run.plan.total - run.t))}`);
  else parts.push(`${fmt(session.distance / 1000, 2)} z ${fmt(route.total / 1000, 1)} km`);
  if (session.powerTime > 5) parts.push(`śr. ${fmt(session.avgPower)} W`);
  $('pause-text').innerHTML = parts.join(' · ');
  dlg.returnValue = '';
  dlg.showModal();
}

function newRide() {
  session = new RideSession();
  run = isWorkout() ? new WorkoutRun(workout) : null;
  run?.begin(run.plan.test ? 1 : fit?.factor ?? 1);
  rec = null;
  coach = null;
  physics.v = 0;
  remove('ride');
  syncCockpit();
}

function finishRide(reachedFinish) {
  if (!rideInProgress()) return;
  const w = isWorkout() && run;
  if (!w && reachedFinish && session.laps.length < route.laps) session.markLap();
  if (w && run.plan.test === 'ramp' && !run.rampEnded) run.finishRamp();
  session.finish();
  log(w
    ? `Koniec treningu: ${workout.name}, ${fmtTime(run.t)}, śr. ${fmt(session.avgPower)} W, NP ${fmt(session.np)} W`
    : `Koniec jazdy: ${fmt(session.distance / 1000, 2)} km, ${fmtTime(session.movingTime)}`);
  if (session.elapsed < 60) {
    newRide();
    pushTrainer(performance.now(), true);
    toast('Jazda krótsza niż minuta – nie zapisuję jej', 4000);
    return;
  }
  const saved = rides.add(rideEntry(reachedFinish), rec.series(session.distance));
  view = 'start';
  newRide();
  refit();
  setView('start');
  pushTrainer(performance.now(), true); // koniec ERG – trenażer wraca do płaskiej symulacji
  logFtpChange(saved.id);
  openSummary(saved.id, true);
  if (rides.full) {
    log('Brak miejsca w pamięci przeglądarki – jazda nie zapisała się na stałe');
    toast('Brak miejsca w telefonie: tej jazdy nie da się zapisać na stałe. Usuń starsze jazdy lub trasy.', 9000);
  }
}

function logFtpChange(id) {
  const c = fit.changes.find((x) => x.id === id);
  if (c) log(`FTP ${c.from} → ${c.to} W: ${c.why}`);
}

function rideEntry(complete) {
  const ftp = ftpW();
  const IF = session.np / ftp;
  const e = {
    date: new Date().toISOString(),
    distance: Math.round(session.distance * 10) / 10,
    movingTime: Math.round(session.movingTime),
    avgSpeed: session.avgSpeed,
    avgPower: session.avgPower,
    np: session.np,
    avgHr: session.avgHr,
    hrMax: session.hrMax,
    avgCadence: session.avgCadence,
    kj: session.kj,
    ftp, if: IF, tss: (session.movingTime / 3600) * IF * IF * 100,
    complete, ...rec.summary(), ...(settings.demo ? { demo: true } : {}),
  };
  if (isWorkout()) {
    const key = run.keyWork();
    return {
      ...e, kind: 'workout', route: workout.name, workoutId: workout.id, elapsed: Math.round(run.t),
      intensity: run.intensity, base: run.base, user: run.user, coach: run.coach, relief: run.relief,
      groups: run.summary(), result: run.result, ...(key ? { key } : {}),
    };
  }
  const climb = route.climbedTo(session.distance);
  return {
    ...e, kind: 'route', route: route.name, routeId: route.id, nLaps: route.laps,
    gain: Math.round(complete ? route.totalGain : climb.up), loss: Math.round(climb.down), trainerDistance: Math.round(session.trainerDistance || 0), laps: session.laps,
  };
}

// ---------- Podsumowanie ----------
let summary = null; // { id, justFinished, view }

function openSummary(id, justFinished = false) {
  const dlg = $('summary');
  if (!dlg.open) dlg.showModal();
  mountRide(id, justFinished, 0);
}

function mountRide(id, justFinished, scroll) {
  const entry = rides.get(id);
  if (!entry) return;
  summary?.view.destroy();
  const list = rides.list();
  const change = justFinished || summary?.changed ? fit.changes.find((c) => c.id === id) : null;
  summary = {
    id, justFinished, changed: summary?.id === id && summary.changed,
    view: mountSummary($('sum'), {
      entry, series: rides.series(id), route: routeFor(entry), prev: previousSimilar(list, entry), records: bestOf(list, id),
      fit, change, justFinished, tiles: !!settings.tiles, on: (act, v) => onSummary(id, act, v),
    }),
  };
  $('summary').scrollTop = scroll;
}

function onSummary(id, act, v) {
  const e = rides.get(id);
  const again = () => { summary.changed = true; mountRide(id, summary.justFinished, $('summary').scrollTop); };
  if (act === 'close') { $('summary').close(); return; }
  if (act === 'rpe') {
    rides.update(id, { rpe: v });
    refit();
    logFtpChange(id);
    again();
    toast('Ocena zapisana', 1500);
  } else if (act === 'ftp') {
    setFtp(e.result.ftp, 'test rampy');
    toast(`FTP ${ftpW()} W – od teraz treningi liczone od tej mocy`, 4000);
    $('summary').close();
  } else if (act === 'undo') {
    const c = fit.changes.find((x) => x.id === id);
    if (c) setFtp(c.from, 'cofnięta zmiana po jeździe');
    again();
    toast(`FTP zostaje ${ftpW()} W`, 3000);
  } else if (act === 'delete') {
    rides.remove(id);
    refit();
    $('summary').close();
    toast('Jazda usunięta', 2000);
  }
}

// ---------- Zapis / wznowienie ----------
function autosave() {
  if (!rideInProgress()) return;
  const common = { session: session.toJSON(), rec: rec?.toJSON(), at: Date.now() };
  if (isWorkout() && run) save('ride', { kind: 'workout', workoutId: workout.id, run: run.toJSON(), ...common });
  else save('ride', { gear, routeId: route.id, routeName: route.name, laps: route.laps, ...common });
}

function offerResume() {
  const saved = load('ride', null);
  if (!saved?.session) return;
  let text;
  let apply;
  const when = new Date(saved.at).toLocaleString('pl-PL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  if (saved.kind === 'workout') {
    const w = getWorkout(saved.workoutId);
    if (!w || !saved.run || !(saved.run.t >= 30)) return;
    text = `Trening „${w.name}”: ${fmtTime(saved.run.t)} z ${fmtTime(w.total)} (${when}). Wznowić od tego miejsca?`;
    apply = () => {
      setPlan({ kind: 'workout', id: w.id });
      run = WorkoutRun.fromJSON(w, saved.run);
    };
  } else {
    if (saved.session.distance < 50) return;
    const id = saved.routeId ?? DEFAULT_ROUTE;
    if (!library.has(id)) return;
    text = `Przejechane ${fmt(saved.session.distance / 1000, 2)} km w czasie ${fmtTime(saved.session.movingTime)} (${when}). Wznowić od tego miejsca?`;
    apply = () => {
      if (saved.laps && saved.laps !== library.lapsFor(id)) library.setLaps(id, saved.laps);
      library.setActive(id);
      route = library.route(id);
      setPlan({ kind: 'route' });
      run = null;
      gear = clampGear(saved.gear ?? gear);
    };
  }
  $('resume-text').textContent = text;
  const dlg = $('resume');
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'resume') {
      remove('ride');
      return;
    }
    apply();
    session = RideSession.fromJSON(saved.session);
    session.state = 'paused';
    pausedAt = 0;
    rec = saved.rec ? RideRecorder.fromJSON(saved.rec)
      : new RideRecorder({ ftp: ftpW(), workout: isWorkout(), d0: session.distance, t0: session.elapsed });
    makeCoach();
    syncCockpit();
    toast('Wznowione – naciśnij „Wznów”, gdy zaczniesz kręcić', 4000);
  }, { once: true });
  dlg.showModal();
}

// ---------- Ekran zawsze włączony ----------
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* przeglądarka nie obsługuje – ustaw Autoblokadę: Nigdy */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (session.state === 'running') requestWakeLock();
    else if (session.state === 'idle' && fit) { refit(); renderView(); } // nowy dzień = nowa forma
  } else { autosave(); flushLog(); } // np. połączenie telefoniczne, zamknięcie Bluefy
});
window.addEventListener('pagehide', () => { autosave(); flushLog(); });

// ---------- Komunikaty ----------
let toastTimer = null;
function toast(msg, ms = 2500) {
  const el = $('toast');
  // Otwarte okno dialogowe zasłania resztę strony – komunikat musi być w nim.
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  if (el.parentElement !== host) host.append(el);
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- Ustawienia ----------
function adaptText() {
  if (!settings.adapt) return 'wyłączone – moce zawsze od wpisanego FTP';
  const f = fit.form;
  return `dziś ${fmt(f.factor * 100)}%${f.reasons.length ? ` (${f.reasons.join(', ')})` : ''}`;
}

function fillMenu() {
  $('set-ride').hidden = !rideInProgress();
  $('s-demo').checked = !!settings.demo;
  $('s-rider').value = settings.riderMass;
  $('s-bike').value = settings.bikeMass;
  $('s-position').value = settings.position;
  $('s-diff').value = settings.difficulty;
  $('s-diff-v').textContent = `${settings.difficulty}%`;
  $('s-shift').value = settings.shiftMode;
  $('s-match').checked = !!settings.garminMatch;
  $('m-match').textContent = matchText();
  $('s-tiles').checked = !!settings.tiles;
  $('s-ftp').value = ftpW();
  $('m-ftp').textContent = !ftpKnown() ? 'wartość na start – wpisz swoje albo zrób „Test FTP – rampa”'
    : fit.ftp !== fit.base ? `wpisane albo z testu: ${fit.base} W, po ostatnich jazdach ${fit.ftp} W` : 'od niej liczone są moce we wszystkich treningach';
  $('s-hrmax').value = settings.hrMax || '';
  const seen = fit.hrMax;
  $('m-hrmax').textContent = settings.hrMax ? 'wpisane' : seen ? `z jazd: ${seen}` : 'opcjonalnie; aplikacja odczyta je z jazd';
  $('s-erg').value = ['auto', 'ftms', 'off'].includes(settings.erg) ? settings.erg : 'auto';
  $('m-erg').textContent = ergText();
  $('m-adapt').textContent = adaptText();
  syncAdapt();
  renderFullscreen();
  $('m-log').value = getLog();
  $('m-diag').textContent = diagText();
  renderChips();
}

const syncAdapt = () => { for (const el of document.querySelectorAll('.s-adapt')) el.checked = !!settings.adapt; };

function saveSettings() {
  settings.riderMass = Math.max(35, Math.min(160, Number($('s-rider').value) || DEFAULTS.riderMass));
  settings.bikeMass = Math.max(5, Math.min(30, Number($('s-bike').value) || DEFAULTS.bikeMass));
  settings.position = $('s-position').value;
  settings.difficulty = Number($('s-diff').value) || 100;
  $('s-diff-v').textContent = `${settings.difficulty}%`;
  save('settings', settings);
  control.reset();
}

function openMenu(section = null) {
  fillMenu();
  $('menu').showModal();
  if (section) requestAnimationFrame(() => $(section)?.scrollIntoView({ block: 'start' }));
}

function bindUi() {
  // Ikony i nazwy zakładek
  const TABS = { start: ['ride', 'Start'], workouts: ['workouts', 'Treningi'], routes: ['routes', 'Trasy'], progress: ['progress', 'Postępy'] };
  for (const b of document.querySelectorAll('.tabs button')) b.innerHTML = `${ICONS[TABS[b.dataset.go][0]]}<span>${TABS[b.dataset.go][1]}</span>`;
  for (const id of ['btn-settings', 'btn-menu']) $(id).innerHTML = ICONS.settings;
  $('btn-full').innerHTML = ICONS.expand;
  for (const b of document.querySelectorAll('.sheet-head .icon-btn')) b.innerHTML = ICONS.close;
  document.addEventListener('click', (ev) => {
    const go = ev.target.closest('[data-go]')?.dataset.go;
    if (go) setView(go);
  });

  // Start
  $('btn-go').addEventListener('click', startRide);
  $('btn-settings').addEventListener('click', () => openMenu());
  $('today').addEventListener('click', () => { if (selectWorkout($('today').dataset.id)) setView('start'); });
  $('btn-to-route').addEventListener('click', () => { if (switchRoute(route.id)) setView('start'); });
  $('start-laps').addEventListener('click', (ev) => {
    const d = ev.target.closest('button')?.dataset.d;
    if (d) setRouteLaps(route.id, Number(d));
  });
  $('feel').addEventListener('click', (ev) => {
    const v = ev.target.closest('button')?.dataset.feel;
    if (!v) return;
    save('feel', { day: dayNo(Date.now()), v: v === 'ok' ? null : v });
    refit();
    renderStart();
  });
  $('lamp-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : openMenu()));
  $('lamp-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : openMenu()));
  $('lamp-click').addEventListener('click', () => { const u = clicks.nextFree(); if (u) choose(u); else openMenu(); });

  // Jazda
  $('btn-start').addEventListener('click', togglePause);
  $('btn-up').addEventListener('click', () => shift(+1));
  $('btn-down').addEventListener('click', () => shift(-1));
  $('btn-menu').addEventListener('click', () => openMenu());
  $('btn-full').addEventListener('click', toggleFullscreen);
  $('chip-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : openMenu()));
  $('chip-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : openMenu()));
  $('chip-click').addEventListener('click', () => { const u = clicks.nextFree(); if (u) choose(u); else openMenu(); });
  // Pauza: „Wznów” albo „Zakończ i pokaż podsumowanie”. Zamknięcie bez wyboru = jazda zostaje na pauzie.
  $('pause-dlg').addEventListener('close', () => {
    const v = $('pause-dlg').returnValue;
    if (v === 'resume') resumeRide();
    else if (v === 'finish') finishRide(false);
  });
  $('summary').addEventListener('close', () => {
    summary?.view.destroy();
    summary = null;
    renderView();
  });

  // Treningi
  $('view-workouts').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.cat) { workoutCat = b.dataset.cat; renderWorkouts(); }
    else if (b.dataset.time) { workoutTime = b.dataset.time; renderWorkouts(); }
    else if (b.dataset.act === 'workout' && selectWorkout(b.dataset.id)) setView('start');
  });

  // Trasy
  const dialog = new RouteDialog({
    library, toast, busy: rideInProgress,
    onSaved: ({ id, name, replaced }) => {
      if (!switchRoute(id)) return;
      setView('start');
      toast(`${replaced ? 'Zaktualizowano' : 'Gotowe'}: ${name}`, 4000);
    },
  });
  $('routes').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-act]');
    const id = btn?.closest('[data-id]')?.dataset.id;
    if (!id) return;
    if (btn.dataset.act === 'use') { if (switchRoute(id)) setView('start'); }
    else if (btn.dataset.act === 'laps') setRouteLaps(id, Number(btn.dataset.d));
    else if (btn.dataset.act === 'del') deleteRoute(id, btn);
  });
  $('m-btn-gpx').addEventListener('click', () => $('f-gpx').click());
  $('f-gpx').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (file) await dialog.open(file);
  });

  // Postępy
  $('view-progress').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'ride') openSummary(b.dataset.id);
    else if (b.dataset.act === 'week') { weekSel = Number(b.dataset.i); renderWeeks(); }
    else if (b.dataset.act === 'more') { ridesShown += 30; renderProgress(); }
  });
  for (const el of document.querySelectorAll('.s-adapt')) {
    el.addEventListener('change', () => {
      settings.adapt = el.checked;
      save('settings', settings);
      if (rideInProgress()) { if (isWorkout()) makeCoach(); } else refit();
      syncAdapt();
      $('m-adapt').textContent = adaptText();
      renderView();
    });
  }

  // Ustawienia: sprzęt
  $('m-btn-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : trainer.disconnect()));
  $('m-btn-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : hrm.disconnect()));
  clicks.units.forEach((u, i) => $(`m-btn-click-${i}`).addEventListener('click', () => (deviceState(u) === 'off' ? choose(u) : u.disconnect())));
  // Ustawienia: zawodnik
  for (const id of ['s-rider', 's-bike', 's-position', 's-diff']) {
    $(id).addEventListener('change', saveSettings);
    $(id).addEventListener('input', () => { if (id === 's-diff') $('s-diff-v').textContent = `${$('s-diff').value}%`; });
  }
  $('s-ftp').addEventListener('change', () => {
    const v = Math.round(Number($('s-ftp').value));
    if (!(v >= 80 && v <= 600)) {
      $('s-ftp').value = ftpW();
      toast('FTP: wpisz od 80 do 600 W');
      return;
    }
    if (rideInProgress()) { fit.ftp = v; settings.ftp = v; settings.ftpAt = Date.now(); save('settings', settings); log(`FTP: ${v} W (w trakcie jazdy)`); } else setFtp(v, 'wpisane');
    $('m-ftp').textContent = 'od niej liczone są moce we wszystkich treningach';
    pushTrainer(performance.now(), true);
  });
  $('s-hrmax').addEventListener('change', () => {
    const v = Math.round(Number($('s-hrmax').value));
    settings.hrMax = v >= 120 && v <= 220 ? v : 0;
    save('settings', settings);
    if (!rideInProgress()) refit();
    $('s-hrmax').value = settings.hrMax || '';
    $('m-hrmax').textContent = settings.hrMax ? 'wpisane' : 'aplikacja odczyta je z jazd';
  });
  // Ustawienia: moc, opór, zegarek, mapa
  $('s-erg').addEventListener('change', () => {
    const v = $('s-erg').value;
    settings.erg = ['auto', 'ftms', 'off'].includes(v) ? v : 'auto';
    save('settings', settings);
    const all = load(ERG_KEY, {});
    delete all[matchKey || 'trenazer']; // nowy wybór = sprawdzamy od nowa
    save(ERG_KEY, all);
    ergCheck.reset();
    ergOn = false;
    if (rideInProgress() && isWorkout()) makeCoach();
    $('m-erg').textContent = ergText();
    applyDashMode();
    pushTrainer(performance.now(), true);
  });
  $('s-match').addEventListener('change', () => {
    settings.garminMatch = $('s-match').checked;
    save('settings', settings);
    $('m-match').textContent = matchText();
    pushTrainer(performance.now(), true);
  });
  $('s-tiles').addEventListener('change', () => { settings.tiles = $('s-tiles').checked; save('settings', settings); });
  $('s-shift').addEventListener('change', () => {
    settings.shiftMode = $('s-shift').value === 'ftms' ? 'ftms' : 'auto';
    save('settings', settings);
    if (settings.demo || !(trainer instanceof FtmsTrainer)) return;
    trainer.hubWanted = settings.shiftMode !== 'ftms';
    if (trainer.device && trainer.state !== 'off') {
      // Ponowne połączenie, żeby trenażer przeszedł na wybrany sposób sterowania.
      trainer.disconnect();
      setTimeout(() => trainer.connect(), 800);
      toast('Łączę trenażer ponownie…');
    }
  });
  $('s-demo').addEventListener('change', () => {
    settings.demo = $('s-demo').checked;
    save('settings', settings);
    createDevices();
    updateBanner();
    toast(settings.demo ? 'Tryb demo: strzałki ↑/↓ zmieniają moc wirtualnego zawodnika' : 'Tryb demo wyłączony');
  });
  // Ustawienia: trwająca jazda
  $('m-btn-finish').addEventListener('click', () => { $('menu').close(); finishRide(false); });
  // Potwierdzenie drugim naciśnięciem (bez okna confirm, które w niektórych przeglądarkach nie działa).
  let resetArmed = 0;
  $('m-btn-reset').addEventListener('click', () => {
    const btn = $('m-btn-reset');
    if (Date.now() - resetArmed < 4000) {
      resetArmed = 0;
      btn.textContent = 'Odrzuć';
      $('menu').close();
      newRide();
      refit();
      setView('start');
      pushTrainer(performance.now(), true);
      toast('Jazda odrzucona');
    } else {
      resetArmed = Date.now();
      btn.textContent = 'Na pewno? Naciśnij ponownie';
      setTimeout(() => { if (Date.now() - resetArmed >= 4000) btn.textContent = 'Odrzuć'; }, 4100);
    }
  });
  $('menu').addEventListener('close', renderView);
  // Ustawienia: jak aplikacja, dziennik
  $('m-btn-full').addEventListener('click', toggleFullscreen);
  $('m-shortcut-url').textContent = shortcutUrl();
  $('m-btn-shortcut').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shortcutUrl());
      toast('Skopiowano link – wklej go w aplikacji Skróty', 4000);
    } catch {
      selectText($('m-shortcut-url'));
      toast('Link zaznaczony – skopiuj go ręcznie', 4000);
    }
  });
  $('m-btn-icon').addEventListener('click', () => window.open('icons/icon-512.png', '_blank'));
  renderFullscreen();
  $('m-btn-copy').addEventListener('click', async () => {
    const text = getLog();
    try { await navigator.clipboard.writeText(text); toast('Skopiowano dziennik'); } catch {
      const ta = $('m-log'); ta.value = text; ta.focus(); ta.select(); toast('Zaznaczono – skopiuj ręcznie');
    }
  });
  onLog(() => { if ($('menu').open) $('m-log').value = getLog(); });

  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (document.querySelector('dialog[open]')) return; // w oknach klawisze działają normalnie
    if (settings.demo && trainer instanceof DemoTrainer && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && rideInProgress()) {
      e.preventDefault();
      trainer.targetPower = Math.max(50, Math.min(500, trainer.targetPower + (e.key === 'ArrowUp' ? 10 : -10)));
      toast(`Demo: moc docelowa ${trainer.targetPower} W`, 1200);
      return;
    }
    if (!rideInProgress()) return;
    if (e.key === '+' || e.key === '=' || e.key === 'ArrowRight') shift(+1);
    else if (e.key === '-' || e.key === 'ArrowLeft') shift(-1);
    else if (e.key === ' ') { e.preventDefault(); togglePause(); }
  });
  const redraw = () => { lastDraw = 0; if (view === 'start') renderView(); };
  window.addEventListener('resize', redraw);
  // Po obróceniu telefonu iOS zmienia wymiary z opóźnieniem – narysuj wykresy jeszcze raz.
  window.addEventListener('orientationchange', () => { redraw(); setTimeout(redraw, 500); });
}

// ---------- Ostrzeżenie o manetkach ----------
// Manetka wybrana przez użytkownika, a niepołączona dłużej niż 5 s, albo zablokowana lewa: widoczny pasek u góry
// z tym, co zrobić w trakcie jazdy (lżejszy bieg przyciskiem B na prawej, −/+ na ekranie, ponowne połączenie).
const clickLostAt = [0, 0];
const alertDismissed = new Set();

function clickAlert() {
  const now = Date.now();
  const ok = (u) => u && deviceState(u) === 'on' && !u.locked;
  const problems = [];
  clicks.units.forEach((u, i) => {
    const down = u.device && !u.userDisconnect && deviceState(u) !== 'on';
    clickLostAt[i] = down ? clickLostAt[i] || now : 0;
    if (clickLostAt[i] && now - clickLostAt[i] > 5000) problems.push({ u, i, kind: 'lost' });
    else if (u.locked && deviceState(u) === 'on') problems.push({ u, i, kind: 'locked' });
  });
  for (const k of [...alertDismissed]) if (!problems.some((p) => `${p.i}:${p.kind}` === k)) alertDismissed.delete(k);
  const p = problems.find((x) => !alertDismissed.has(`${x.i}:${x.kind}`));
  if (!p) return null;
  const other = p.u.peer;
  const rightOk = ok(other) && other.side !== 'left';
  const what = ergDash() ? 'Mniejsza intensywność' : 'Lżejszy bieg';
  let fix;
  if (p.u.side === 'left' && rightOk) fix = `${what}: przycisk <b>B</b> na prawej manetce albo − na ekranie.`;
  else if (p.u.side === 'right' && ok(other)) fix = `${ergDash() ? 'Większa intensywność' : 'Cięższy bieg'}: + na ekranie.`;
  else fix = `${ergDash() ? 'Intensywność' : 'Biegi'} zmienisz przyciskami −/+ na ekranie.`;
  const name = p.u.displayName;
  const html = p.kind === 'locked'
    ? `<span><b>${name} zablokowana</b> – bez odblokowania w aplikacji Zwift nie wysyła przycisków. ${fix}</span>`
    : `<span><b>${name} rozłączona.</b> Naciśnij na niej przycisk – połączy się sama. ${fix}</span>` +
      `<button type="button" class="banner-act" id="banner-connect">Połącz</button>`;
  return { key: `${p.i}:${p.kind}`, html, unit: p.u };
}

let bannerKey = '';
function updateBanner() {
  const b = $('banner');
  const was = !b.hidden;
  let key = '', html = '', cls = '', alert = null;
  if (!navigator.bluetooth && !settings.demo) {
    key = 'nobt';
    html = 'Ta przeglądarka nie obsługuje Bluetooth. Na iPhonie otwórz tę stronę w darmowej aplikacji <b>Bluefy</b> (App Store). Bez sprzętu możesz włączyć <b>tryb demo</b> w ustawieniach.';
  } else if ((alert = clickAlert())) {
    key = `click:${alert.key}`;
    cls = 'warn';
    html = alert.html + '<button type="button" class="banner-x" id="banner-x" aria-label="Ukryj">✕</button>';
  } else if (isIos() && navigator.bluetooth && !isStandalone() && !fsActive() && !load('hint.full', false)) {
    // Jednorazowa podpowiedź: jak ukryć pasek Bluefy i dodać ikonę na ekran początkowy.
    key = 'hint';
    cls = 'info';
    html = '<span>Bez paska przeglądarki: w Bluefy dotknij <b>☰</b> w prawym dolnym rogu → <b>Pełny ekran</b>. ' +
      'Ikona na ekranie początkowym: Ustawienia → „Jak aplikacja”.</span>' +
      '<button type="button" class="banner-x" id="banner-x" aria-label="Zamknij podpowiedź">✕</button>';
  }
  if (key !== bannerKey) {
    bannerKey = key;
    b.className = cls ? `banner ${cls}` : 'banner';
    b.innerHTML = html;
    b.hidden = !key;
    if (key === 'hint') $('banner-x').addEventListener('click', () => { save('hint.full', true); updateBanner(); });
    if (alert) {
      $('banner-x').addEventListener('click', () => { alertDismissed.add(alert.key); updateBanner(); });
      $('banner-connect')?.addEventListener('click', () => choose(alert.unit).then(updateBanner));
    }
  }
  if (was !== !b.hidden) lastDraw = 0; // zmiana wysokości – narysuj wykresy od nowa
}

// ---------- Tryb aplikacji: pełny ekran i ikona na ekranie początkowym ----------
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const fsEnabled = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const fsActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const shortcutUrl = () => `bluefy://open?url=${location.origin}${location.pathname}`;

async function toggleFullscreen() {
  try {
    if (fsActive()) {
      await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fsEnabled() || !req) throw new Error('pełny ekran nieobsługiwany');
    await req.call(el, { navigationUI: 'hide' });
  } catch {
    toast('Pełny ekran włączysz w menu Bluefy: ☰ w prawym dolnym rogu → Pełny ekran', 6000);
  }
}

function renderFullscreen() {
  const native = isStandalone();
  $('btn-full').hidden = native || !fsEnabled();
  $('btn-full').classList.toggle('on', fsActive());
  $('m-btn-full').hidden = native || !fsEnabled();
  $('m-btn-full').textContent = fsActive() ? 'Wyłącz' : 'Włącz';
  $('m-full').textContent = native || fsActive() ? 'włączony' : fsEnabled() ? 'wyłączony' : 'włączasz w menu Bluefy, opis niżej';
}

function onFullscreenChange() {
  renderFullscreen();
  updateBanner();
  lastDraw = 0;
}
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

function selectText(el) {
  const r = document.createRange();
  r.selectNodeContents(el);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

// ---------- Start aplikacji ----------
async function init() {
  bindUi();
  updateBanner();
  try {
    route = await loadRoute();
  } catch (e) {
    const b = $('banner');
    b.textContent = `Błąd: ${e.message}. Sprawdź połączenie z internetem i odśwież stronę.`;
    b.hidden = false;
    return;
  }
  log(`Trasa: ${routeInfoText()}`);
  migrateFtp();
  refit();
  log(`Forma: ${fit.rides} jazd, FTP ${fit.ftp} W${fit.ftp !== fit.base ? ` (wpisane ${fit.base} W)` : ftpKnown() ? '' : ' (domyślne)'}, moc na dziś ${fmt(fit.factor * 100)}%${fit.form.reasons.length ? ` – ${fit.form.reasons.join(', ')}` : ''}`);
  // Domyślnie trasa; trening mocy wybrany w tej sesji (np. przed odświeżeniem strony) zostaje wybrany.
  setPlan(plan?.kind === 'workout' && getWorkout(plan.id) ? { kind: 'workout', id: plan.id } : { kind: 'route' });
  if (isWorkout()) {
    run = new WorkoutRun(workout);
    run.begin(workout.test ? 1 : fit.factor);
    log(`Trening: ${workout.name}`);
  }
  createDevices();
  applyDashMode();
  setView('start');
  offerResume();
  setInterval(tick, 250);
  tick();
  window.trenazerReady = true;
}

init();
