// Trenażer – IRONMAN Hamburg. Główna logika aplikacji.
import { Route } from './sim/route.js';
import { decodeRouteFile, parseRouteFile } from './sim/routeFile.js';
import { analyzeTrack, buildRouteData, elevationSamples, fetchElevations, shapePath, MAX_LAPS, ELEVATION_CREDIT } from './sim/routeImport.js';
import { RouteLibrary, DEFAULT_ROUTE } from './routeLibrary.js';
import { MAX_GRADE } from './sim/routeMath.js';
import { BikePhysics, DEFAULT_PARAMS } from './sim/physics.js';
import { GarminSpeedSync, transformNative } from './sim/garminSpeed.js';
import { CATEGORIES, getWorkout, listWorkouts, WorkoutRun, zoneColor } from './sim/workouts.js';
import { ErgGovernor, ErgCheck } from './sim/erg.js';
import { GEAR_RATIOS, DEFAULT_GEAR, clampGear } from './sim/gears.js';
import { TrainerControl } from './sim/trainerControl.js';
import { RideSession } from './sim/session.js';
import { DemoTrainer, DemoHrm } from './sim/demo.js';
import { FtmsTrainer } from './ble/ftms.js';
import { HeartRateMonitor } from './ble/hrm.js';
import { ZwiftClickPair } from './ble/zwiftClick.js';
import { drawFullProfile, drawAhead, gradeColor } from './ui/profile.js';
import { drawWorkout, workoutSpark } from './ui/workoutChart.js';
import { fmt, fmtTime, fmtGrade, fmtClock, fmtDur } from './ui/format.js';
import { load, save, remove } from './util/storage.js';
import { log, getLog, onLog, flushLog } from './util/log.js';

const $ = (id) => document.getElementById(id);
const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
const POSITIONS = { tt: 0.25, drops: 0.30, hoods: 0.36 };
const DEFAULTS = { riderMass: 75, bikeMass: 11, position: 'tt', difficulty: 100, demo: false, shiftMode: 'auto', garminMatch: true, ftp: 200, erg: 'auto' };

const settings = { ...DEFAULTS, ...load('settings', {}) };
const library = new RouteLibrary({ load, save, remove });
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
const ftpW = () => Math.max(80, Math.min(600, Math.round(Number(settings.ftp) || DEFAULTS.ftp)));
const ftpSet = () => load('settings', {})?.ftp != null;

// ---------- Trasa ----------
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

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Polska odmiana: 1 pętla, 2–4 pętle, 5 pętli (12–14 pętli). */
function plural(n, one, few, many) {
  const t = n % 100, u = n % 10;
  if (n === 1) return one;
  return u >= 2 && u <= 4 && (t < 12 || t > 14) ? few : many;
}
const lapsText = (n) => `${n} ${plural(n, 'pętla', 'pętle', 'pętli')}`;
const KINDS = { laps: 'pętle w pliku', loop: 'pętla', outback: 'tam i z powrotem', line: 'z punktu A do B' };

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

/** Trwająca jazda blokuje zmianę trasy i treningu (dystans i średnie dotyczą bieżącego wyboru). */
const rideInProgress = () => session.state === 'running' || session.state === 'paused';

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
  const r = library.route(id);
  library.setActive(id);
  route = r;
  setPlan({ kind: 'route' });
  newRide();
  applyDashMode();
  lastDraw = 0;
  log(`Trasa: ${routeInfoText()}`);
  pushTrainer(performance.now(), true);
  renderRoutes();
  renderWorkouts();
  return true;
}

function setRouteLaps(id, delta) {
  if (id === route.id && rideInProgress() && !isWorkout()) {
    toast('Liczbę pętli zmienisz po zakończeniu jazdy', 4000);
    return;
  }
  library.setLaps(id, library.lapsFor(id) + delta);
  if (id === route.id) {
    route = library.route(id);
    lastDraw = 0;
  }
  renderRoutes();
}

let deleteArmed = { id: null, at: 0 };
function deleteRoute(id, btn) {
  if (id === route.id && rideInProgress() && !isWorkout()) {
    toast('Nie można usunąć trasy w trakcie jazdy', 4000);
    return;
  }
  if (deleteArmed.id !== id || Date.now() - deleteArmed.at > 4000) {
    deleteArmed = { id, at: Date.now() };
    btn.textContent = 'Na pewno? Naciśnij ponownie';
    setTimeout(() => { if (deleteArmed.id === id && Date.now() - deleteArmed.at >= 4000) renderRoutes(); }, 4100);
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
  renderRoutes();
  toast(`Usunięto: ${name}`);
}

function sparkSvg(vals) {
  if (!vals?.length) return '<svg class="spark" aria-hidden="true"></svg>';
  const w = 64, h = 32;
  let mn = Infinity, mx = -Infinity;
  for (const v of vals) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const span = Math.max(15, mx - mn);
  const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - mn) / span) * (h - 6)).toFixed(1)}`);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${h} ${pts.join(' ')} ${w},${h}"/></svg>`;
}

function routeCardHtml(r) {
  const active = !isWorkout() && r.id === route.id;
  const laps = r.closed ? library.lapsFor(r.id) : 1;
  const dist = laps > 1 ? `${laps} × ${fmt(r.lapLength / 1000, 1)} km` : `${fmt(r.lapLength / 1000, 1)} km`;
  const facts = [dist, `↑ ${fmt((r.gain || 0) * laps)} m`];
  if (r.maxGrade != null) facts.push(`do ${fmt(r.maxGrade, 1)}%`);
  facts.push(KINDS[r.kind] && r.kind !== 'laps' ? KINDS[r.kind] : 'pętla');
  return `<div class="rc${active ? ' on' : ''}" data-id="${esc(r.id)}">${sparkSvg(r.spark)}
    <div class="rc-main">
      <div class="rc-name">${esc(r.name)}</div>
      <small>${facts.join(' · ')}</small>
      <div class="rc-actions">
        ${r.closed ? `<span class="stepper"><button type="button" data-act="laps" data-d="-1" aria-label="Mniej pętli"${laps <= 1 ? ' disabled' : ''}>−</button><span>${lapsText(laps)}</span><button type="button" data-act="laps" data-d="1" aria-label="Więcej pętli"${laps >= MAX_LAPS ? ' disabled' : ''}>+</button></span>` : ''}
        ${active ? '<span class="rc-tag">✓ wybrana</span>' : '<button type="button" data-act="use">Jedź tą trasą</button>'}
        ${r.builtin ? '' : '<button type="button" data-act="del" class="danger">Usuń</button>'}
      </div>
    </div>
  </div>`;
}

function renderRoutes() {
  if (!$('menu').open || !route) return;
  $('m-routes').innerHTML = library.list().map(routeCardHtml).join('');
  $('m-route').textContent = routeDetailText();
}

// ---------- Treningi mocy: lista w ustawieniach ----------
let workoutCat = 'all';

function workoutCardHtml(p) {
  const on = isWorkout() && workout.id === p.id;
  const facts = [`${p.test ? '~' : ''}${fmtDur(p.typical)}`, `TSS ${fmt(p.tss)}`];
  const main = p.steps.filter((s) => s.kind === 'work' || s.kind === 'steady');
  if (!p.test && main.length) facts.push(`do ${fmt(Math.max(...main.map((s) => Math.max(s.from, s.to))) * ftpW())} W`);
  return `<div class="rc wc${on ? ' on' : ''}" data-id="${esc(p.id)}">${workoutSpark(p)}
    <div class="rc-main">
      <div class="rc-name">${esc(p.name)}</div>
      <small>${facts.join(' · ')}</small>
      <p class="wc-desc">${esc(p.desc)}</p>
      <div class="rc-actions">${on ? '<span class="rc-tag">✓ wybrany – naciśnij Start</span>' : '<button type="button" data-act="use">Wybierz</button>'}</div>
    </div>
  </div>`;
}

function renderWorkouts() {
  if (!$('menu').open) return;
  $('w-cats').innerHTML = [{ id: 'all', name: 'Wszystkie' }, ...CATEGORIES]
    .map((c) => `<button type="button" data-cat="${c.id}"${c.id === workoutCat ? ' class="on"' : ''}>${c.name}</button>`).join('');
  const all = listWorkouts();
  let html = '';
  for (const c of CATEGORIES) {
    if (workoutCat !== 'all' && workoutCat !== c.id) continue;
    html += `<div class="wcat">${c.name}<small>${c.hint}</small></div>` + all.filter((p) => p.cat === c.id).map(workoutCardHtml).join('');
  }
  $('m-workouts').innerHTML = html;
  $('m-ftp').textContent = ftpSet()
    ? 'od niej liczone są moce we wszystkich treningach'
    : `jeszcze nieustawione – na razie ${DEFAULTS.ftp} W; wpisz swoje albo zrób „Test FTP – rampa”`;
  $('m-erg').textContent = ergText();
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
  applyDashMode();
  lastDraw = 0;
  log(`Trening: ${w.name} (${fmtDur(w.typical)}, FTP ${ftpW()} W)`);
  pushTrainer(performance.now(), true);
  renderRoutes();
  renderWorkouts();
  return true;
}

// ---------- Wczytanie nowej trasy z pliku (GPX / TCX) ----------
let pending = null; // { analysis, eleSamples, data, laps, abort }

async function onRouteFile(file) {
  try {
    const parsed = parseRouteFile(decodeRouteFile(new Uint8Array(await file.arrayBuffer())), file.name);
    const analysis = analyzeTrack(parsed);
    pending = { analysis, eleSamples: null, data: null, laps: analysis.laps, abort: null };
    log(`Plik trasy ${file.name}: ${parsed.format.toUpperCase()}, ${parsed.points.length} punktów, ${KINDS[analysis.kind]}, ` +
      `${analysis.laps} × ${fmt(analysis.lapLength / 1000, 2)} km, wysokości: ${analysis.eleOk ? 'tak' : 'brak'}`);
    $('r-name').value = analysis.name;
    $('route-dlg').showModal();
    renderPending();
  } catch (e) {
    toast(`Nie wczytano trasy: ${e.message}`, 7000);
    log(`Plik trasy ${file?.name}: ${e.message}`);
  }
}

function pendingData() {
  const p = pending;
  if (!p.data && (p.analysis.eleOk || p.eleSamples)) p.data = buildRouteData(p.analysis, { eleSamples: p.eleSamples });
  return p.data;
}

function renderPending() {
  if (!pending) return;
  const a = pending.analysis;
  const data = pendingData();
  const laps = a.closed ? pending.laps : 1;
  const r = data ? new Route({ ...data, laps }) : null;
  // Kształt trasy
  const shape = shapePath(a.lapPoints);
  $('r-shape').innerHTML = `<path d="${shape.d}"/><circle class="end" cx="${shape.end[0].toFixed(1)}" cy="${shape.end[1].toFixed(1)}" r="4"/>` +
    `<circle class="start" cx="${shape.start[0].toFixed(1)}" cy="${shape.start[1].toFixed(1)}" r="4"/>`;
  // Fakty
  const cell = (label, value, sub = '', cls = '') => `<div class="${cls}"><span class="label">${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const total = a.lapLength * laps;
  let html = cell('Dystans', `${fmt(total / 1000, 1)} km`, laps > 1 ? `${lapsText(laps)} × ${fmt(a.lapLength / 1000, 1)} km` : '');
  html += cell('Rodzaj trasy', a.kind === 'laps' ? `${a.laps} ${plural(a.laps, 'pętla', 'pętle', 'pętli')}` : KINDS[a.kind], a.kind === 'laps' ? 'rozpoznane w pliku' : a.closed ? 'start = meta' : 'meta w innym miejscu');
  if (data) {
    const s = data.stats;
    html += cell('Przewyższenie', `↑ ${fmt(s.gain * laps)} m`, laps > 1 ? `${fmt(s.gain)} m na pętlę` : `${fmt(s.minEle)}–${fmt(s.maxEle)} m n.p.m.`);
    html += cell('Nachylenie', `do ${fmtGrade(s.maxGrade / 100)}%`, `zjazdy do ${fmt(s.minGrade, 1)}%`);
    const top = [...data.climbs].sort((x, y) => y.gain - x.gain).slice(0, 3).sort((x, y) => x.start - y.start);
    html += cell('Podjazdy', data.climbs.length ? String(data.climbs.length) : 'brak',
      top.map((c) => `km ${fmt(c.start / 1000, 1)}: ${fmt(c.length / 1000, c.length < 10000 ? 1 : 0)} km, śr. ${fmt(c.grade * 100, 1)}%`).join('<br>') || 'bez dłuższych podjazdów');
  } else {
    html += cell('Przewyższenie', '—', 'po pobraniu wysokości');
    html += cell('Podjazdy', '—', 'po pobraniu wysokości');
  }
  const corners = data ? data.slow : [];
  const slowest = corners.reduce((m, c) => (!m || c.vmax < m.vmax ? c : m), null);
  html += cell('Zakręty do zwolnienia', data ? String(corners.length) : '…', slowest ? `najwolniejszy do ${slowest.vmax} km/h` : data ? 'brak ostrych' : 'po pobraniu wysokości');
  if (data) html += cell('Wysokości', data.source.ele === 'dem' ? 'z mapy terenu' : 'z pliku', data.source.ele === 'dem' ? ELEVATION_CREDIT : 'oczyszczone z błędów i wygładzone pod trenażer', 'full');
  $('r-facts').innerHTML = html;
  // Wysokości z mapy terenu
  $('r-ele-row').hidden = !!data;
  if (!data) {
    $('r-ele-why').textContent = a.eleReason === 'flat' ? 'Wysokości w pliku są wszędzie takie same (puste).' : 'Plik nie ma wysokości.';
  }
  // Pętle
  $('r-laps-row').hidden = !a.closed;
  $('r-laps').textContent = String(laps);
  $('r-total').textContent = `${fmt(total / 1000, 1)} km łącznie`;
  $('r-laps-minus').disabled = laps <= 1;
  $('r-laps-plus').disabled = laps >= MAX_LAPS;
  const notes = [...a.warnings];
  if (data && (data.stats.maxGrade >= MAX_GRADE * 100 - 0.05 || data.stats.minGrade <= -MAX_GRADE * 100 + 0.05)) {
    notes.push(`Są odcinki bardziej strome niż ${fmt(MAX_GRADE * 100)}% – na trenażerze i w symulacji nachylenie jest ograniczone do ${fmt(MAX_GRADE * 100)}%.`);
  }
  $('r-note').textContent = notes.join(' ');
  $('r-note').hidden = !notes.length;
  $('r-btn-save').disabled = !data;
  $('r-btn-save').textContent = rideInProgress() ? 'Zapisz' : 'Zapisz i jedź';
  requestAnimationFrame(() => {
    const cv = $('r-profile');
    if (r) drawFullProfile(cv, r, 0, { preview: true });
    else {
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, cv.width, cv.height);
    }
  });
}

async function downloadElevation() {
  if (!pending || pending.abort) return;
  const p = pending;
  const btn = $('r-btn-ele');
  const samples = elevationSamples(p.analysis);
  p.abort = new AbortController();
  btn.disabled = true;
  btn.textContent = 'Pobieram… 0%';
  try {
    const ele = await fetchElevations(samples, {
      signal: p.abort.signal,
      onProgress: (done, all) => { btn.textContent = `Pobieram… ${Math.round((done / all) * 100)}%`; },
    });
    if (pending !== p) return;
    p.eleSamples = samples.map((s, i) => ({ d: s.d, ele: ele[i] }));
    p.data = null;
    log(`Wysokości z mapy terenu: ${samples.length} punktów`);
    renderPending();
  } catch (e) {
    if (pending === p && !p.abort.signal.aborted) toast(`Nie pobrano wysokości: ${e.message}`, 6000);
  } finally {
    p.abort = null;
    btn.disabled = false;
    btn.textContent = 'Pobierz wysokości';
  }
}

function savePending() {
  const p = pending;
  const data = p && pendingData();
  if (!data) return;
  const laps = p.analysis.closed ? p.laps : 1;
  try {
    const name = $('r-name').value.replace(/\s+/g, ' ').trim() || p.analysis.name;
    const { id, replaced } = library.save({ ...data, name: name.slice(0, 80), laps });
    library.setLaps(id, laps);
    pending = null;
    $('route-dlg').close();
    log(`Zapisano trasę „${name}” (${id})`);
    if (rideInProgress()) {
      renderRoutes();
      toast(`Zapisano „${name}”. Wybierzesz ją po zakończeniu bieżącej jazdy.`, 6000);
      return;
    }
    switchRoute(id);
    $('menu').close();
    toast(`${replaced ? 'Zaktualizowano' : 'Gotowe'}: ${name} – ${fmt(route.total / 1000, 1)} km. Naciśnij Start.`, 5000);
  } catch (e) {
    toast(e.message, 6000);
  }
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
  clicks.units.forEach((u, i) => { $(`dot-click-${i}`).dataset.state = u.locked && deviceState(u) === 'on' ? 'warn' : deviceState(u); });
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
  const el = $('v-gear');
  el.textContent = String(gear + 1);
  setText('v-ratio', fmt(GEAR_RATIOS[gear], 2));
  el.parentElement.parentElement.animate?.([{ background: '#22344a' }, { background: '' }], { duration: 350 });
}

/** Intensywność treningu ±2% (przyciski −/+ i manetki). W teście FTP moc rośnie według planu. */
function adjustIntensity(dir) {
  if (!run) return;
  if (run.plan.test) {
    toast('W teście moc rośnie sama – intensywności nie zmienisz', 2500);
    return;
  }
  const before = run.intensity;
  if (run.setIntensity(before + dir * 0.02) === before) return;
  pushTrainer(performance.now(), true);
  const el = $('v-gear');
  el.textContent = fmt(run.intensity * 100);
  el.parentElement.parentElement.animate?.([{ background: '#22344a' }, { background: '' }], { duration: 350 });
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
    if (ergGov.relief && !reliefShown) toast('Za niska kadencja – zmniejszam opór. Rozkręć nogi, moc wróci sama.', 4000);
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
  } else if (session.state !== 'finished') {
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
  render(now, { power, cadence, hr: hrShown });
  if (now - lastSave > 5000) { lastSave = now; autosave(); }
}

function tickRoute(dt, power, hr, cadence, trainerKmh) {
  const prevLap = route.lapIndex(session.distance);
  physics.step(power, route.gradeAt(session.distance), dt, route.speedCap(session.distance));
  session.update({ dt, power, hr, cadence, speed: physics.v, trainerSpeed: trainerKmh / 3.6 });
  if (session.distance >= route.total) {
    session.distance = route.total;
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
  const prev = run.index;
  const ev = run.update({ dt, power, hr, cadence, targetW: Math.round(run.frac() * ftpW()) });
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
  // Zapowiedź mocnego odcinka 10 s wcześniej.
  const nx = run.next;
  if (nx && nx.kind === 'work' && nx.dur >= 60 && run.left <= 10 && run.left + dt > 10) {
    toast(`Za 10 s: ${nx.name} – ${fmt(nx.from * run.scale * ftpW())} W przez ${fmtClock(nx.dur)}`, 3000);
  }
}

/** Komunikat na początku odcinka (serie krótkich odcinków – raz, na początku serii). */
function announceStep(s) {
  const ftp = ftpW();
  if (s.g != null && s.dur < 60) {
    if (run.plan.steps.find((x) => x.g === s.g) !== s) return;
    const work = run.plan.steps.filter((x) => x.g === s.g && x.kind === 'work');
    toast(`${s.set}: ${work.length} × ${fmtClock(work[0].dur)} – ${fmt(work[0].from * run.scale * ftp)} W`, 4000);
    return;
  }
  const w1 = Math.round(s.from * run.scale * ftp);
  const w2 = Math.round(s.to * run.scale * ftp);
  const parts = [`${s.name}: ${w1 === w2 ? w1 : `${w1}→${w2}`} W`, fmtClock(s.dur)];
  if (s.cad) parts.push(`${s.cad[0]}–${s.cad[1]} obr./min`);
  toast(parts.join(' · ') + (s.text ? ` – ${s.text}` : ''), s.text ? 6000 : 3500);
}

function power3s(now) {
  const recent = powerHist.filter((x) => now - x.t <= 3000);
  if (!recent.length || now - live.trainerAt > 3000) return null;
  return recent.reduce((s, x) => s + x.p, 0) / recent.length;
}

// ---------- Ekran: trasa albo trening mocy ----------
const DASH = {
  route: { 'l-grade': 'Nachylenie', 'u-grade': '%', 'l-speed': 'Prędkość', 'u-speed': 'km/h', 'l-power': 'Moc 3 s', 'u-power': 'W', 'l-a-speed': 'Śr. prędkość', 'u-a-speed': 'km/h' },
  workout: { 'l-grade': 'Cel', 'u-grade': 'W', 'l-speed': 'Moc 3 s', 'u-speed': 'W', 'l-power': 'Prędkość', 'u-power': 'km/h', 'l-a-speed': 'TSS', 'u-a-speed': '' },
};
const SUBS = {
  gear: '<span class="lw">przełożenie</span><span class="sw">przeł.</span> <b id="v-ratio">—</b>',
  dist: '<span class="lw">do mety</span><span class="sw">meta</span> <b id="v-togo">—</b>',
  time: 'meta ~<b id="v-eta">—</b>',
};
let dashMode = 'route';

/** Kafelki pod trasę ('route'), trening z ERG ('erg') albo trening ręczny – biegami ('manual'). */
function applyDashMode() {
  const m = !isWorkout() ? 'route' : ergDash() ? 'erg' : 'manual';
  if (m === dashMode) return;
  dashMode = m;
  for (const [id, text] of Object.entries(m === 'route' ? DASH.route : DASH.workout)) $(id).textContent = text;
  $('l-gear').textContent = m === 'erg' ? 'Intensywność' : 'Bieg';
  $('u-gear').textContent = m === 'erg' ? '%' : '/24';
  $('s-gear').innerHTML = m === 'erg' ? '' : SUBS.gear;
  if (m === 'route') {
    $('s-dist').innerHTML = SUBS.dist;
    $('s-time').innerHTML = SUBS.time;
    $('l-cad').textContent = 'Kadencja';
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
  if (now - lastDraw > 1000) {
    lastDraw = now;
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
    $('m-diag').textContent = diagText();
    updateBanner();
    if ($('menu').open) {
      $('m-match').textContent = matchText();
      $('m-erg').textContent = ergText();
    }
  }
}

function renderRoute(now, cur) {
  const d = session.distance;
  const g = route.gradeAt(d);
  $('v-grade').textContent = fmtGrade(g);
  const col = gradeColor(g);
  const tile = $('tile-grade');
  tile.style.borderColor = col;
  tile.style.backgroundColor = `color-mix(in srgb, ${col} 14%, #141a22)`;
  const climb = route.nextClimb(d);
  $('v-grade-sub').textContent = climb
    ? (climb.in < 30 ? `podjazd ${fmt(climb.length)} m, śr. ${fmtGrade(climb.grade)}%` : `za ${fmt(climb.in)} m: ${fmtGrade(climb.grade)}% (${fmt(climb.length)} m)`)
    : `następny 1 km: ${fmtGrade(route.gradeAhead(d, 1000))}%`;

  $('v-speed').textContent = fmt(physics.v * 3.6, 1);
  $('v-speed-sub').innerHTML = speedSubText(d);
  const p3 = power3s(now);
  $('v-power').textContent = p3 == null ? '—' : fmt(p3);
  $('v-hr').textContent = cur.hr ? fmt(cur.hr) : '—';
  $('v-cad').textContent = now - live.trainerAt < 3000 ? fmt(cur.cadence) : '—';
  $('v-gear').textContent = String(gear + 1);
  setText('v-ratio', fmt(GEAR_RATIOS[gear], 2));
  $('v-dist').textContent = fmt(d / 1000, 2);
  const togo = Math.max(0, route.total - d);
  setText('v-togo', `${fmt(togo / 1000, 1)} km`);
  $('v-time').textContent = fmtTime(session.movingTime);
  const avg = session.avgSpeed;
  setText('v-eta', session.movingTime > 60 && avg > 1 ? fmtTime(session.movingTime + togo / avg) : '—');
  $('a-power').textContent = session.powerTime > 5 ? fmt(session.avgPower) : '—';
  $('a-speed').textContent = session.movingTime > 5 ? fmt(avg * 3.6, 1) : '—';
  $('a-hr').textContent = session.hrTime > 5 ? fmt(session.avgHr) : '—';
  $('a-np').textContent = session.powerTime > 30 ? fmt(session.np) : '—';
  $('v-lap').textContent = route.laps > 1 ? `Pętla ${route.lapIndex(d) + 1}/${route.laps}` : route.name;
  $('v-lap').classList.toggle('name', route.laps === 1);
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
  const col = zoneColor(frac);
  const tile = $('tile-grade');
  tile.style.borderColor = col;
  tile.style.backgroundColor = `color-mix(in srgb, ${col} 14%, #141a22)`;
  $('v-grade-sub').innerHTML = targetSubText(r, s, relief);
  const p3 = power3s(now);
  $('v-speed').textContent = p3 == null ? '—' : fmt(p3);
  const avg = session.running ? r.stepAvg() : null;
  $('v-speed-sub').innerHTML = avg == null ? `cel <b>${fmt(target)}</b> W` : `śr. odcinka <b>${fmt(avg)}</b> W`;
  $('v-power').textContent = fmt(physics.v * 3.6, 1);
  $('v-hr').textContent = cur.hr ? fmt(cur.hr) : '—';
  const cadFresh = now - live.trainerAt < 3000;
  $('v-cad').textContent = cadFresh ? fmt(cur.cadence) : '—';
  $('l-cad').textContent = s.cad ? `Kadencja ${s.cad[0]}–${s.cad[1]}` : 'Kadencja';
  $('v-cad').classList.toggle('off', !!(s.cad && cadFresh && session.running && (cur.cadence < s.cad[0] - 3 || cur.cadence > s.cad[1] + 3)));
  if (dashMode === 'erg') {
    $('v-gear').textContent = fmt(r.scale * 100);
    $('s-gear').innerHTML = `FTP <b>${fmt(ftp)}</b> W`;
  } else {
    $('v-gear').textContent = String(gear + 1);
    setText('v-ratio', fmt(GEAR_RATIOS[gear], 2));
  }
  $('v-dist').textContent = fmt(session.distance / 1000, 2);
  $('s-dist').innerHTML = `śr. <b>${session.movingTime > 5 ? fmt(session.avgSpeed * 3.6, 1) : '—'}</b> km/h`;
  $('v-time').textContent = fmtTime(r.t);
  $('s-time').innerHTML = r.plan.test === 'ramp' && !r.rampEnded
    ? 'koniec: <b>do odmowy</b>'
    : `do końca <b>${fmtClock(Math.ceil(r.plan.total - r.t))}</b>`;
  $('a-power').textContent = session.powerTime > 5 ? fmt(session.avgPower) : '—';
  $('a-speed').textContent = session.powerTime > 30 ? fmt(tssNow()) : '—';
  $('a-hr').textContent = session.hrTime > 5 ? fmt(session.avgHr) : '—';
  $('a-np').textContent = session.powerTime > 30 ? fmt(session.np) : '—';
  $('v-lap').textContent = r.plan.name;
  $('v-lap').classList.add('name');
}

/** Pod celem: odcinek i czas do jego końca, zapowiedź następnego albo prośba o rozkręcenie nóg. */
function targetSubText(r, s, relief) {
  if (session.state === 'idle') return `${r.plan.test ? '~' : ''}${fmtDur(r.plan.typical)} · naciśnij <b>Start</b>`;
  if (relief) return '<b class="cw">rozkręć nogi – opór zmniejszony</b>';
  const left = Math.ceil(r.left);
  const nx = r.next;
  if (nx && left <= 10 && session.running) {
    return `<b class="cw">za ${left} s:</b> ${fmt(nx.from * r.scale * ftpW())} W · ${fmtClock(nx.dur)}`;
  }
  return `${esc(s.name)} · <b>${fmtClock(left)}</b>`;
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
  b.classList.toggle('paused', session.state === 'running');
  b.textContent = ({ idle: 'Start', running: 'Pauza', paused: 'Wznów', finished: isWorkout() ? 'Nowy trening' : 'Nowa jazda' })[session.state];
}

// ---------- Jazda: start / pauza (Wznów albo Zakończ) / meta ----------
function onStartButton() {
  if (session.state === 'idle') {
    if (isWorkout() && (!run || run.plan !== workout)) run = new WorkoutRun(workout);
    session.start();
    if (isWorkout()) {
      log(`Start treningu: ${workout.name} (FTP ${ftpW()} W, ${ergMethod() === 'off' ? 'ręcznie' : `ERG przez ${ergMethod() === 'ftms' ? 'FTMS' : 'protokół Zwift'}`})`);
      toast(`Start! ${workout.name} – trenażer sam ustawi moc 💪`, 3500);
    } else {
      log(`Start jazdy: ${route.name}`);
      toast(route.id === DEFAULT_ROUTE ? 'Start! Powodzenia w Hamburgu 💪' : 'Start! Powodzenia 💪');
    }
    requestWakeLock();
  } else if (session.state === 'running') {
    session.pause();
    showPause();
  } else if (session.state === 'paused') {
    resumeRide();
  } else {
    newRide();
  }
  renderStartButton();
  autosave();
}

function resumeRide() {
  if (session.state !== 'paused') return;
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
  physics.v = 0;
  remove('ride');
  renderStartButton();
}

function finishRide(reachedFinish) {
  if (session.state === 'finished' || session.state === 'idle') return;
  const w = isWorkout() && run;
  if (!w && reachedFinish && session.laps.length < route.laps) session.markLap();
  if (w && run.plan.test === 'ramp' && !run.rampEnded) run.finishRamp();
  session.finish();
  physics.v = 0;
  log(w
    ? `Koniec treningu: ${workout.name}, ${fmtTime(run.t)}, śr. ${fmt(session.avgPower)} W, NP ${fmt(session.np)} W`
    : `Koniec jazdy: ${fmt(session.distance / 1000, 2)} km, ${fmtTime(session.movingTime)}`);
  const entry = summaryEntry();
  const hist = load('history', []);
  hist.unshift(entry);
  save('history', hist.slice(0, 30));
  remove('ride');
  renderStartButton();
  pushTrainer(performance.now(), true); // koniec ERG – trenażer wraca do płaskiej symulacji
  const title = w ? (reachedFinish ? 'Trening ukończony! 💪' : 'Podsumowanie treningu') : (reachedFinish ? 'META! 🏁' : 'Podsumowanie jazdy');
  showSummary(entry, title);
}

function summaryEntry() {
  const e = {
    date: new Date().toISOString(),
    route: route.name,
    distance: session.distance,
    movingTime: session.movingTime,
    avgSpeed: session.avgSpeed,
    avgPower: session.avgPower,
    np: session.np,
    avgHr: session.avgHr,
    hrMax: session.hrMax,
    avgCadence: session.avgCadence,
    kj: session.kj,
    trainerDistance: session.trainerDistance || 0,
    laps: session.laps,
  };
  if (isWorkout() && run) {
    const ftp = ftpW();
    const IF = session.np / ftp;
    Object.assign(e, {
      kind: 'workout', route: workout.name, workoutId: workout.id, elapsed: run.t, ftp,
      if: IF, tss: (session.movingTime / 3600) * IF * IF * 100, intensity: run.intensity,
      groups: run.summary(), result: run.result, laps: [], trainerDistance: 0,
    });
  }
  return e;
}

const GARMIN_NOTE = '<div class="full"><span class="label">Garmin i Strava</span><small>Trening do Garmin Connect (Training Status) i na Stravę trafia z zegarka – zapisz aktywność na zegarku.</small></div>';
const cell = (label, value, cls = '') => `<div class="${cls}"><span class="label">${label}</span><b>${value}</b></div>`;

function routeSummaryHtml(e) {
  let html = cell('Dystans', `${fmt(e.distance / 1000, 2)} km`) + cell('Czas', fmtTime(e.movingTime)) +
    cell('Śr. prędkość', `${fmt(e.avgSpeed * 3.6, 1)} km/h`) + cell('Śr. moc', `${fmt(e.avgPower)} W`) +
    cell('NP', `${fmt(e.np)} W`) + cell('Śr. tętno', e.avgHr ? `${fmt(e.avgHr)} bpm` : '—') +
    cell('Maks. tętno', e.hrMax ? `${fmt(e.hrMax)} bpm` : '—') + cell('Śr. kadencja', e.avgCadence ? `${fmt(e.avgCadence)} rpm` : '—') +
    cell('Praca', `${fmt(e.kj)} kJ`);
  if (e.trainerDistance > 0) {
    html += cell('Zegarek Garmin (prędkość z trenażera)', `${fmt(e.trainerDistance / 1000, 2)} km`, 'full');
  }
  if (e.laps?.length) {
    const rows = e.laps.map((l) => `<tr><td>${l.lap}</td><td>${fmtTime(l.time)}</td><td>${fmt(l.avgSpeed * 3.6, 1)}</td><td>${fmt(l.avgPower)}</td><td>${l.avgHr ? fmt(l.avgHr) : '—'}</td></tr>`).join('');
    html += `<div class="full"><table><tr><th>Pętla</th><th>Czas</th><th>km/h</th><th>W</th><th>bpm</th></tr>${rows}</table></div>`;
  }
  return html + GARMIN_NOTE;
}

function workoutSummaryHtml(e) {
  let html = cell('Czas', fmtTime(e.elapsed ?? e.movingTime)) + cell('Śr. moc', `${fmt(e.avgPower)} W`) +
    cell('NP', `${fmt(e.np)} W`) + cell('IF · TSS', `${fmt(e.if, 2)} · ${fmt(e.tss)}`) +
    cell('Śr. tętno', e.avgHr ? `${fmt(e.avgHr)} bpm` : '—') + cell('Maks. tętno', e.hrMax ? `${fmt(e.hrMax)} bpm` : '—') +
    cell('Śr. kadencja', e.avgCadence ? `${fmt(e.avgCadence)} rpm` : '—') + cell('Praca', `${fmt(e.kj)} kJ`);
  if (e.result) {
    html += `<div class="full res"><span class="label">Wynik testu – FTP</span><b>${fmt(e.result.ftp)} W</b>` +
      `<small>75% najlepszej minuty (${fmt(e.result.best60)} W). Dotychczasowe FTP: ${fmt(e.ftp)} W.</small>` +
      `<button type="button" id="sum-ftp" class="primary">Zapisz FTP ${fmt(e.result.ftp)} W</button></div>`;
  } else if (e.workoutId === 'ramp') {
    html += '<div class="full"><span class="label">Test FTP</span><small>Za krótko, żeby policzyć FTP – test liczy najlepszą pełną minutę.</small></div>';
  }
  if (e.groups?.length) {
    const rows = e.groups.slice(0, 16).map((g) => `<tr><td>${esc(g.name)}</td><td>${fmtClock(g.time)}</td><td>${fmt(g.target)}</td><td>${fmt(g.power)}</td>` +
      `<td>${g.hr ? fmt(g.hr) : '—'}</td><td>${g.cad ? fmt(g.cad) : '—'}</td></tr>`).join('');
    html += `<div class="full"><table class="w"><tr><th>Odcinek</th><th>Czas</th><th>Cel W</th><th>Śr. W</th><th>bpm</th><th>rpm</th></tr>${rows}</table></div>`;
  }
  const intensity = e.intensity && Math.abs(e.intensity - 1) > 0.001 ? `, intensywność na koniec ${fmt(e.intensity * 100)}%` : '';
  html += `<div class="full"><span class="label">FTP i dystans</span><small>Moce liczone od FTP ${fmt(e.ftp)} W${intensity}. Dystans wirtualny (płaska droga): ${fmt(e.distance / 1000, 1)} km.</small></div>`;
  return html + GARMIN_NOTE;
}

function showSummary(e, title) {
  $('sum-title').textContent = title;
  $('sum-body').innerHTML = e.kind === 'workout' ? workoutSummaryHtml(e) : routeSummaryHtml(e);
  const b = $('sum-ftp');
  if (b && e.result) {
    b.addEventListener('click', () => {
      settings.ftp = e.result.ftp;
      save('settings', settings);
      log(`FTP zapisane: ${e.result.ftp} W (test rampy)`);
      b.disabled = true;
      b.textContent = `Zapisano – FTP ${e.result.ftp} W`;
      toast(`FTP ${e.result.ftp} W – od teraz treningi liczone od tej mocy`, 4000);
      lastDraw = 0;
    });
  }
  $('summary').showModal();
}

function showHistory() {
  const hist = load('history', []);
  $('sum-title').textContent = 'Poprzednie jazdy i treningi';
  if (!hist.length) {
    $('sum-body').innerHTML = '<div class="full">Brak zapisanych jazd.</div>';
  } else {
    const rows = hist.map((e) => {
      const dt = new Date(e.date);
      const km = e.kind === 'workout' ? `TSS ${fmt(e.tss ?? 0)}` : fmt(e.distance / 1000, 1);
      return `<tr><td>${dt.toLocaleDateString('pl-PL')}${e.route ? `<small class="rt">${esc(e.route)}</small>` : ''}</td><td>${km}</td><td>${fmtTime(e.elapsed ?? e.movingTime)}</td><td>${fmt(e.avgPower)}</td><td>${fmt(e.np)}</td><td>${e.avgHr ? fmt(e.avgHr) : '—'}</td></tr>`;
    }).join('');
    $('sum-body').innerHTML = `<div class="full"><table><tr><th>Data</th><th>km / TSS</th><th>Czas</th><th>Śr. W</th><th>NP</th><th>bpm</th></tr>${rows}</table></div>`;
  }
  $('menu').close();
  $('summary').showModal();
}

// ---------- Zapis / wznowienie ----------
function autosave() {
  if (!rideInProgress()) return;
  if (isWorkout() && run) {
    save('ride', { kind: 'workout', workoutId: workout.id, session: session.toJSON(), run: run.toJSON(), at: Date.now() });
  } else {
    save('ride', { session: session.toJSON(), gear, routeId: route.id, routeName: route.name, laps: route.laps, at: Date.now() });
  }
}

function offerResume() {
  const saved = load('ride', null);
  if (!saved?.session) return;
  let text;
  let apply;
  const when = new Date(saved.at).toLocaleString('pl-PL');
  if (saved.kind === 'workout') {
    const w = getWorkout(saved.workoutId);
    if (!w || !saved.run || !(saved.run.t >= 30)) return;
    text = `Trening „${w.name}”: ${fmtTime(saved.run.t)} z ${fmtTime(w.total)} (${when}). Wznowić od tego miejsca?`;
    apply = () => {
      setPlan({ kind: 'workout', id: w.id });
      session = RideSession.fromJSON(saved.session);
      run = WorkoutRun.fromJSON(w, saved.run);
    };
  } else {
    if (saved.session.distance < 50) return;
    if (saved.routeId ? saved.routeId !== route.id || (saved.laps && saved.laps !== route.laps) : saved.routeName !== route.name) return;
    text = `Przejechane ${fmt(saved.session.distance / 1000, 2)} km w czasie ${fmtTime(saved.session.movingTime)} (${when}). Wznowić od tego miejsca?`;
    apply = () => {
      setPlan({ kind: 'route' });
      session = RideSession.fromJSON(saved.session);
      run = null;
      gear = clampGear(saved.gear ?? gear);
    };
  }
  $('resume-text').textContent = text;
  const dlg = $('resume');
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'resume') {
      apply();
      session.state = 'paused';
      applyDashMode();
      lastDraw = 0;
      toast('Wznowione – naciśnij „Wznów”, gdy zaczniesz kręcić');
    } else {
      remove('ride');
    }
    renderStartButton();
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
  if (document.visibilityState === 'visible' && session.state === 'running') requestWakeLock();
  if (document.visibilityState === 'hidden') { autosave(); flushLog(); } // np. połączenie telefoniczne, zamknięcie Bluefy
});
window.addEventListener('pagehide', () => { autosave(); flushLog(); });

// ---------- Komunikaty ----------
let toastTimer = null;
function toast(msg, ms = 2500) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- Ustawienia ----------
function fillMenu() {
  $('s-demo').checked = !!settings.demo;
  $('s-rider').value = settings.riderMass;
  $('s-bike').value = settings.bikeMass;
  $('s-position').value = settings.position;
  $('s-diff').value = settings.difficulty;
  $('s-diff-v').textContent = `${settings.difficulty}%`;
  $('s-shift').value = settings.shiftMode;
  $('s-match').checked = !!settings.garminMatch;
  $('m-match').textContent = matchText();
  $('s-ftp').value = ftpW();
  $('s-erg').value = ['auto', 'ftms', 'off'].includes(settings.erg) ? settings.erg : 'auto';
  renderFullscreen();
  $('m-log').value = getLog();
  renderChips();
}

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
  renderRoutes();
  renderWorkouts();
  if (section) requestAnimationFrame(() => $(section)?.scrollIntoView({ block: 'start' }));
}

function bindUi() {
  $('btn-start').addEventListener('click', onStartButton);
  $('btn-up').addEventListener('click', () => shift(+1));
  $('btn-down').addEventListener('click', () => shift(-1));
  $('btn-menu').addEventListener('click', () => openMenu());
  $('v-lap').addEventListener('click', () => openMenu(isWorkout() ? 'm-workouts-sec' : 'm-route-sec'));
  $('btn-full').addEventListener('click', toggleFullscreen);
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
  $('chip-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : openMenu()));
  $('chip-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : openMenu()));
  $('chip-click').addEventListener('click', () => { const u = clicks.nextFree(); if (u) choose(u); else openMenu(); });

  $('m-btn-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : trainer.disconnect()));
  $('m-btn-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : hrm.disconnect()));
  clicks.units.forEach((u, i) => $(`m-btn-click-${i}`).addEventListener('click', () => (deviceState(u) === 'off' ? choose(u) : u.disconnect())));
  $('s-demo').addEventListener('change', () => {
    settings.demo = $('s-demo').checked;
    save('settings', settings);
    createDevices();
    updateBanner();
    toast(settings.demo ? 'Tryb demo: strzałki ↑/↓ zmieniają moc wirtualnego zawodnika' : 'Tryb demo wyłączony');
  });
  $('s-match').addEventListener('change', () => {
    settings.garminMatch = $('s-match').checked;
    save('settings', settings);
    $('m-match').textContent = matchText();
    pushTrainer(performance.now(), true);
  });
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
  for (const id of ['s-rider', 's-bike', 's-position', 's-diff']) {
    $(id).addEventListener('change', saveSettings);
    $(id).addEventListener('input', () => { if (id === 's-diff') $('s-diff-v').textContent = `${$('s-diff').value}%`; });
  }
  // Treningi mocy: FTP, sposób sterowania, kategorie, wybór.
  $('s-ftp').addEventListener('change', () => {
    const v = Math.round(Number($('s-ftp').value));
    if (!(v >= 80 && v <= 600)) {
      $('s-ftp').value = ftpW();
      toast('FTP: wpisz od 80 do 600 W');
      return;
    }
    settings.ftp = v;
    save('settings', settings);
    log(`FTP: ${v} W`);
    renderWorkouts();
    lastDraw = 0;
    pushTrainer(performance.now(), true);
  });
  $('s-erg').addEventListener('change', () => {
    const v = $('s-erg').value;
    settings.erg = ['auto', 'ftms', 'off'].includes(v) ? v : 'auto';
    save('settings', settings);
    const all = load(ERG_KEY, {});
    delete all[matchKey || 'trenazer']; // nowy wybór = sprawdzamy od nowa
    save(ERG_KEY, all);
    ergCheck.reset();
    ergOn = false;
    $('m-erg').textContent = ergText();
    applyDashMode();
    pushTrainer(performance.now(), true);
  });
  $('w-cats').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-cat]');
    if (!b) return;
    workoutCat = b.dataset.cat;
    renderWorkouts();
  });
  $('m-workouts').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-act="use"]');
    const id = btn?.closest('.wc')?.dataset.id;
    if (!id || !selectWorkout(id)) return;
    $('menu').close();
    toast(`${workout.name} – naciśnij Start${ftpSet() ? '' : `. FTP na razie ${ftpW()} W – ustaw swoje w ☰`}`, 5000);
  });
  // Trasy: lista w ustawieniach i wczytywanie plików.
  $('m-routes').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-act]');
    const id = btn?.closest('.rc')?.dataset.id;
    if (!btn || !id) return;
    if (btn.dataset.act === 'use') {
      if (switchRoute(id)) {
        $('menu').close();
        toast(`Trasa: ${route.name} – ${fmt(route.total / 1000, 1)} km. Naciśnij Start.`, 3500);
      }
    } else if (btn.dataset.act === 'laps') setRouteLaps(id, Number(btn.dataset.d));
    else if (btn.dataset.act === 'del') deleteRoute(id, btn);
  });
  $('m-btn-gpx').addEventListener('click', () => $('f-gpx').click());
  $('f-gpx').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (file) await onRouteFile(file);
  });
  $('r-btn-ele').addEventListener('click', downloadElevation);
  $('r-btn-save').addEventListener('click', savePending);
  for (const [id, d] of [['r-laps-minus', -1], ['r-laps-plus', 1]]) {
    $(id).addEventListener('click', () => {
      if (!pending) return;
      pending.laps = Math.max(1, Math.min(MAX_LAPS, pending.laps + d));
      renderPending();
    });
  }
  // Enter w polu nazwy nie zamyka okna (formularz okna dialogowego).
  $('r-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  $('route-dlg').addEventListener('close', () => {
    pending?.abort?.abort();
    pending = null;
  });
  // Pauza: „Wznów” albo „Zakończ i pokaż podsumowanie”. Zamknięcie bez wyboru = jazda zostaje na pauzie.
  $('pause-dlg').addEventListener('close', () => {
    const v = $('pause-dlg').returnValue;
    if (v === 'resume') resumeRide();
    else if (v === 'finish' && rideInProgress()) finishRide(false);
  });
  $('m-btn-finish').addEventListener('click', () => {
    if (rideInProgress()) { $('menu').close(); finishRide(false); } else toast('Brak trwającej jazdy');
  });
  // Potwierdzenie drugim naciśnięciem (bez okna confirm, które w niektórych przeglądarkach nie działa).
  let resetArmed = 0;
  $('m-btn-reset').addEventListener('click', () => {
    const btn = $('m-btn-reset');
    if (Date.now() - resetArmed < 4000) {
      resetArmed = 0;
      btn.textContent = 'Wyzeruj';
      newRide();
      $('menu').close();
      toast(isWorkout() ? 'Wyzerowano – trening od początku' : 'Wyzerowano – trasa od km 0');
    } else {
      resetArmed = Date.now();
      btn.textContent = 'Na pewno? Naciśnij ponownie';
      setTimeout(() => { if (Date.now() - resetArmed >= 4000) btn.textContent = 'Wyzeruj'; }, 4100);
    }
  });
  $('m-btn-history').addEventListener('click', showHistory);
  $('m-btn-copy').addEventListener('click', async () => {
    const text = getLog();
    try { await navigator.clipboard.writeText(text); toast('Skopiowano dziennik'); } catch {
      const ta = $('m-log'); ta.value = text; ta.focus(); ta.select(); toast('Zaznaczono – skopiuj ręcznie');
    }
  });
  onLog(() => { if ($('menu').open) $('m-log').value = getLog(); });

  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (document.querySelector('dialog[open]')) return; // w oknach ustawień klawisze działają normalnie
    if (e.key === '+' || e.key === '=' || e.key === 'ArrowRight') shift(+1);
    else if (e.key === '-' || e.key === 'ArrowLeft') shift(-1);
    else if (e.key === ' ') { e.preventDefault(); onStartButton(); }
    else if (settings.demo && trainer instanceof DemoTrainer && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      trainer.targetPower = Math.max(50, Math.min(500, trainer.targetPower + (e.key === 'ArrowUp' ? 10 : -10)));
      toast(`Demo: moc docelowa ${trainer.targetPower} W`, 1200);
    }
  });
  window.addEventListener('resize', () => { lastDraw = 0; });
  // Po obróceniu telefonu iOS zmienia wymiary z opóźnieniem – narysuj wykresy jeszcze raz.
  window.addEventListener('orientationchange', () => { lastDraw = 0; setTimeout(() => { lastDraw = 0; }, 500); });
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
    html = 'Ta przeglądarka nie obsługuje Bluetooth. Na iPhonie otwórz tę stronę w darmowej aplikacji <b>Bluefy</b> (App Store). Bez sprzętu możesz włączyć <b>tryb demo</b> w ustawieniach (☰).';
  } else if ((alert = clickAlert())) {
    key = `click:${alert.key}`;
    cls = 'warn';
    html = alert.html + '<button type="button" class="banner-x" id="banner-x" aria-label="Ukryj">✕</button>';
  } else if (isIos() && navigator.bluetooth && !isStandalone() && !fsActive() && !load('hint.full', false)) {
    // Jednorazowa podpowiedź: jak ukryć pasek Bluefy i dodać ikonę na ekran początkowy.
    key = 'hint';
    cls = 'info';
    html = '<span>Bez paska przeglądarki: w Bluefy dotknij <b>☰</b> w prawym dolnym rogu → <b>Pełny ekran</b>. ' +
      'Ikona na ekranie początkowym: ☰ tutaj → „Jak aplikacja”.</span>' +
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
  // Domyślnie trasa; trening mocy wybrany w tej sesji (np. przed odświeżeniem strony) zostaje wybrany.
  setPlan(plan?.kind === 'workout' && getWorkout(plan.id) ? { kind: 'workout', id: plan.id } : { kind: 'route' });
  if (isWorkout()) {
    run = new WorkoutRun(workout);
    log(`Trening: ${workout.name} (FTP ${ftpW()} W)`);
  }
  createDevices();
  applyDashMode();
  renderStartButton();
  offerResume();
  setInterval(tick, 250);
  tick();
}

init();
