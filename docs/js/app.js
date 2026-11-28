// Trenażer – IRONMAN Hamburg. Główna logika aplikacji.
import { Route } from './sim/route.js';
import { parseGpx, routeFromPoints } from './sim/routeMath.js';
import { BikePhysics, DEFAULT_PARAMS } from './sim/physics.js';
import { GEAR_RATIOS, DEFAULT_GEAR, clampGear } from './sim/gears.js';
import { TrainerControl } from './sim/trainerControl.js';
import { RideSession } from './sim/session.js';
import { DemoTrainer, DemoHrm } from './sim/demo.js';
import { FtmsTrainer } from './ble/ftms.js';
import { HeartRateMonitor } from './ble/hrm.js';
import { ZwiftClick } from './ble/zwiftClick.js';
import { drawFullProfile, drawAhead, gradeColor } from './ui/profile.js';
import { fmt, fmtTime, fmtGrade } from './ui/format.js';
import { load, save, remove } from './util/storage.js';
import { log, getLog, onLog } from './util/log.js';

const $ = (id) => document.getElementById(id);
const POSITIONS = { tt: 0.25, drops: 0.30, hoods: 0.36 };
const DEFAULTS = { riderMass: 75, bikeMass: 11, position: 'tt', difficulty: 100, demo: false, shiftMode: 'auto' };

const settings = { ...DEFAULTS, ...load('settings', {}) };
let route = null;
let session = new RideSession();
const physics = new BikePhysics();
const control = new TrainerControl();
let gear = clampGear(load('gear', DEFAULT_GEAR));
const live = { power: 0, cadence: 0, speedKmh: 0, trainerAt: 0, hr: 0, hrAt: 0, trainerHr: 0 };
let powerHist = [];
let trainer = null;
let hrm = null;
const click = new ZwiftClick();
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

// ---------- Trasa ----------
async function loadRoute() {
  const custom = load('route.custom', null);
  if (custom) {
    try { return new Route(custom); } catch { log('Własna trasa uszkodzona – wracam do Hamburga'); remove('route.custom'); }
  }
  const res = await fetch('route/hamburg.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Nie udało się wczytać trasy (${res.status})`);
  return new Route(await res.json());
}

function routeInfoText() {
  const s = route.stats || {};
  return `${route.name}: ${route.laps} × ${fmt(route.lapLength / 1000, 1)} km = ${fmt(route.total / 1000, 1)} km, ` +
    `przewyższenie ~${fmt(route.totalGain)} m, nachylenia od ${fmt(s.minGrade ?? 0, 1)}% do ${fmt(s.maxGrade ?? 0, 1)}%.`;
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
    if (d.speedKmh !== undefined) live.speedKmh = d.speedKmh;
    if (d.heartRate) live.trainerHr = d.heartRate;
    live.trainerAt = d.t;
    powerHist.push({ t: d.t, p: live.power });
    if (powerHist.length > 60) powerHist = powerHist.filter((x) => d.t - x.t <= 3000);
  });
  trainer.addEventListener('state', () => { control.reset(); renderChips(); });
  trainer.addEventListener('warning', (e) => toast(e.detail, 6000));
  hrm.addEventListener('data', (e) => { live.hr = e.detail.hr; live.hrAt = e.detail.t; });
  hrm.addEventListener('state', renderChips);
  if (settings.demo) { trainer.connect(); hrm.connect(); }
  renderChips();
}

click.addEventListener('shift', (e) => shift(e.detail));
click.addEventListener('state', renderChips);
click.addEventListener('warning', (e) => toast(e.detail, 6000));

async function choose(dev) {
  try {
    await dev.choose();
  } catch (e) {
    if (e?.name === 'NotFoundError') return; // użytkownik anulował wybór
    toast(e?.message || String(e), 5000);
    log(`Wybór urządzenia: ${e?.message || e}`);
  }
}

function deviceState(dev) {
  if (dev === click && click.renewing) return 'on';
  return dev?.state || 'off';
}

function renderChips() {
  $('chip-trainer').dataset.state = deviceState(trainer);
  $('chip-hrm').dataset.state = deviceState(hrm);
  $('chip-click').dataset.state = deviceState(click);
  const txt = (dev) => ({ on: `połączony${dev.name ? ` – ${dev.name}` : ''}`, connecting: 'łączenie…', off: 'niepołączony' })[deviceState(dev)];
  if (trainer) { $('m-trainer').textContent = txt(trainer); $('m-btn-trainer').textContent = trainer.state === 'off' ? 'Połącz' : 'Rozłącz'; }
  $('m-shift').textContent = !trainer?.connected ? 'trenażer niepołączony'
    : trainer.mode === 'native' ? 'teraz: natywne biegi w trenażerze'
      : trainer.mode === 'ftms' ? 'teraz: symulacja FTMS' : 'ustalanie…';
  if (hrm) { $('m-hrm').textContent = txt(hrm); $('m-btn-hrm').textContent = hrm.state === 'off' ? 'Połącz' : 'Rozłącz'; }
  $('m-click').textContent = txt(click) + (click.battery != null ? `, bateria ${click.battery}%` : '');
  $('m-btn-click').textContent = click.state === 'off' && !click.renewing ? 'Połącz' : 'Rozłącz';
}

// ---------- Biegi ----------
function shift(dir) {
  const ng = clampGear(gear + dir);
  if (ng === gear) return;
  gear = ng;
  pushTrainer(performance.now(), true); // najpierw trenażer – opór ma się zmienić od razu
  save('gear', gear);
  const el = $('v-gear');
  el.textContent = String(gear + 1);
  $('v-ratio').textContent = fmt(GEAR_RATIOS[gear], 2);
  el.parentElement.parentElement.animate?.([{ background: '#22344a' }, { background: '' }], { duration: 350 });
}

function pushTrainer(now, force = false) {
  if (!trainer?.connected || !route) return;
  const params = physicsParams();
  const grade = session.running ? route.gradeAt(session.distance) : 0;
  const difficulty = settings.difficulty / 100;
  if (trainer.mode === 'native') {
    // Natywne biegi: trenażer dostaje przełożenie i nachylenie i sam liczy opór (jak w Zwift i Rouvy).
    trainer.setNative({
      ratio: GEAR_RATIOS[gear],
      grade: Math.round(grade * difficulty * 10000) / 100, // % z dokładnością 0,01
      riderKg: params.riderMass,
      bikeKg: params.bikeMass,
      cw: Math.round(params.rho * params.cda * 1000) / 1000, // kg/m (siła = ½·Cw·v², jak ANT+ FE-C)
      crr: params.crr,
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

  physics.setParams(physicsParams());
  if (session.running) {
    const prevLap = route.lapIndex(session.distance);
    physics.step(power, route.gradeAt(session.distance), dt, route.speedCap(session.distance));
    session.update({ dt, power, hr, cadence, speed: physics.v });
    if (session.distance >= route.total) {
      session.distance = route.total;
      finishRide(true);
    } else {
      const lap = route.lapIndex(session.distance);
      if (lap > prevLap) {
        session.markLap();
        const l = session.laps[session.laps.length - 1];
        toast(`Pętla ${lap + 1}/${route.laps}! Poprzednia: ${fmtTime(l.time)}, śr. ${fmt(l.avgPower)} W`, 6000);
      }
    }
  } else if (session.state !== 'finished') {
    physics.step(power, 0, dt); // rozgrzewka: prędkość na płaskim, bez naliczania dystansu
  }

  if (fresh) control.observe(cadence, live.speedKmh);
  pushTrainer(now);
  render(now, { power, cadence, hr });
  if (now - lastSave > 5000) { lastSave = now; autosave(); }
}

function power3s(now) {
  const recent = powerHist.filter((x) => now - x.t <= 3000);
  if (!recent.length || now - live.trainerAt > 3000) return null;
  return recent.reduce((s, x) => s + x.p, 0) / recent.length;
}

function render(now, cur) {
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
  $('v-ratio').textContent = fmt(GEAR_RATIOS[gear], 2);
  $('v-dist').textContent = fmt(d / 1000, 2);
  const togo = Math.max(0, route.total - d);
  $('v-togo').textContent = `${fmt(togo / 1000, 1)} km`;
  $('v-time').textContent = fmtTime(session.movingTime);
  const avg = session.avgSpeed;
  $('v-eta').textContent = session.movingTime > 60 && avg > 1 ? fmtTime(session.movingTime + togo / avg) : '—';
  $('a-power').textContent = session.powerTime > 5 ? fmt(session.avgPower) : '—';
  $('a-speed').textContent = session.movingTime > 5 ? fmt(avg * 3.6, 1) : '—';
  $('a-hr').textContent = session.hrTime > 5 ? fmt(session.avgHr) : '—';
  $('a-np').textContent = session.powerTime > 30 ? fmt(session.np) : '—';
  $('v-lap').textContent = `Pętla ${route.lapIndex(d) + 1}/${route.laps}`;

  if (now - lastDraw > 1000) {
    lastDraw = now;
    drawAhead($('c-ahead'), route, d);
    drawFullProfile($('c-profile'), route, d);
    $('m-diag').textContent = diagText();
  }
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
  if (trainer.mode === 'native') {
    const s = trainer.nativeSent;
    return `${head}, natywne biegi` +
      (trainer.ackRatio != null ? `, trenażer potwierdził ${fmt(trainer.ackRatio, 2)}` : ', czekam na potwierdzenie') +
      (s ? `, wysłano: nachylenie ${fmt(s.grade, 2)}%, Cw ${fmt(s.cw, 2)}, masa ${fmt(s.riderKg + s.bikeKg, 1)} kg` : '');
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
  b.textContent = ({ idle: 'Start', running: 'Pauza', paused: 'Wznów', finished: 'Nowa jazda' })[session.state];
}

// ---------- Jazda: start / pauza / meta ----------
function onStartButton() {
  if (session.state === 'idle') {
    session.start();
    log('Start jazdy');
    toast('Start! Powodzenia w Hamburgu 💪');
    requestWakeLock();
  } else if (session.state === 'running') {
    session.pause();
    toast('Pauza');
  } else if (session.state === 'paused') {
    session.resume();
    requestWakeLock();
  } else {
    newRide();
  }
  renderStartButton();
  autosave();
}

function newRide() {
  session = new RideSession();
  physics.v = 0;
  remove('ride');
  renderStartButton();
}

function finishRide(reachedFinish) {
  if (session.state === 'finished' || session.state === 'idle') return;
  if (reachedFinish && session.laps.length < route.laps) session.markLap();
  session.finish();
  physics.v = 0;
  log(`Koniec jazdy: ${fmt(session.distance / 1000, 2)} km, ${fmtTime(session.movingTime)}`);
  const entry = summaryEntry();
  const hist = load('history', []);
  hist.unshift(entry);
  save('history', hist.slice(0, 30));
  remove('ride');
  renderStartButton();
  showSummary(entry, reachedFinish ? 'META! 🏁' : 'Podsumowanie jazdy');
}

function summaryEntry() {
  return {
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
    laps: session.laps,
  };
}

function showSummary(e, title) {
  $('sum-title').textContent = title;
  const cell = (label, value, cls = '') => `<div class="${cls}"><span class="label">${label}</span><b>${value}</b></div>`;
  let html = cell('Dystans', `${fmt(e.distance / 1000, 2)} km`) + cell('Czas', fmtTime(e.movingTime)) +
    cell('Śr. prędkość', `${fmt(e.avgSpeed * 3.6, 1)} km/h`) + cell('Śr. moc', `${fmt(e.avgPower)} W`) +
    cell('NP', `${fmt(e.np)} W`) + cell('Śr. tętno', e.avgHr ? `${fmt(e.avgHr)} bpm` : '—') +
    cell('Maks. tętno', e.hrMax ? `${fmt(e.hrMax)} bpm` : '—') + cell('Śr. kadencja', e.avgCadence ? `${fmt(e.avgCadence)} rpm` : '—') +
    cell('Praca', `${fmt(e.kj)} kJ`);
  if (e.laps?.length) {
    const rows = e.laps.map((l) => `<tr><td>${l.lap}</td><td>${fmtTime(l.time)}</td><td>${fmt(l.avgSpeed * 3.6, 1)}</td><td>${fmt(l.avgPower)}</td><td>${l.avgHr ? fmt(l.avgHr) : '—'}</td></tr>`).join('');
    html += `<div class="full"><table><tr><th>Pętla</th><th>Czas</th><th>km/h</th><th>W</th><th>bpm</th></tr>${rows}</table></div>`;
  }
  html += '<div class="full"><span class="label">Garmin i Strava</span><small>Trening do Garmin Connect (Training Status) i na Stravę trafia z zegarka – zapisz aktywność na zegarku.</small></div>';
  $('sum-body').innerHTML = html;
  $('summary').showModal();
}

function showHistory() {
  const hist = load('history', []);
  $('sum-title').textContent = 'Poprzednie jazdy';
  if (!hist.length) {
    $('sum-body').innerHTML = '<div class="full">Brak zapisanych jazd.</div>';
  } else {
    const rows = hist.map((e) => {
      const dt = new Date(e.date);
      return `<tr><td>${dt.toLocaleDateString('pl-PL')}</td><td>${fmt(e.distance / 1000, 1)}</td><td>${fmtTime(e.movingTime)}</td><td>${fmt(e.avgPower)}</td><td>${fmt(e.np)}</td><td>${e.avgHr ? fmt(e.avgHr) : '—'}</td></tr>`;
    }).join('');
    $('sum-body').innerHTML = `<div class="full"><table><tr><th>Data</th><th>km</th><th>Czas</th><th>Śr. W</th><th>NP</th><th>bpm</th></tr>${rows}</table></div>`;
  }
  $('menu').close();
  $('summary').showModal();
}

// ---------- Zapis / wznowienie ----------
function autosave() {
  if (session.state === 'running' || session.state === 'paused') {
    save('ride', { session: session.toJSON(), gear, routeName: route.name, at: Date.now() });
  }
}

function offerResume() {
  const saved = load('ride', null);
  if (!saved?.session || saved.session.distance < 50 || saved.routeName !== route.name) return;
  $('resume-text').textContent = `Przejechane ${fmt(saved.session.distance / 1000, 2)} km w czasie ${fmtTime(saved.session.movingTime)} ` +
    `(${new Date(saved.at).toLocaleString('pl-PL')}). Wznowić od tego miejsca?`;
  const dlg = $('resume');
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'resume') {
      session = RideSession.fromJSON(saved.session);
      session.state = 'paused';
      gear = clampGear(saved.gear ?? gear);
      toast('Jazda wznowiona – naciśnij „Wznów”, gdy zaczniesz kręcić');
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
  if (document.visibilityState === 'hidden') autosave(); // np. połączenie telefoniczne, zamknięcie Bluefy
});
window.addEventListener('pagehide', () => autosave());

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
  $('m-route').textContent = routeInfoText();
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

function bindUi() {
  $('btn-start').addEventListener('click', onStartButton);
  $('btn-up').addEventListener('click', () => shift(+1));
  $('btn-down').addEventListener('click', () => shift(-1));
  $('btn-menu').addEventListener('click', () => { fillMenu(); $('menu').showModal(); });
  $('chip-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : ($('btn-menu').click())));
  $('chip-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : ($('btn-menu').click())));
  $('chip-click').addEventListener('click', () => (click.state === 'off' && !click.renewing ? choose(click) : ($('btn-menu').click())));

  $('m-btn-trainer').addEventListener('click', () => (trainer.state === 'off' ? choose(trainer) : trainer.disconnect()));
  $('m-btn-hrm').addEventListener('click', () => (hrm.state === 'off' ? choose(hrm) : hrm.disconnect()));
  $('m-btn-click').addEventListener('click', () => (click.state === 'off' && !click.renewing ? choose(click) : click.disconnect()));
  $('s-demo').addEventListener('change', () => {
    settings.demo = $('s-demo').checked;
    save('settings', settings);
    createDevices();
    updateBanner();
    toast(settings.demo ? 'Tryb demo: strzałki ↑/↓ zmieniają moc wirtualnego zawodnika' : 'Tryb demo wyłączony');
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
  $('m-btn-gpx').addEventListener('click', () => $('f-gpx').click());
  $('f-gpx').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const pts = parseGpx(await file.text());
      const laps = Math.max(1, Math.min(10, Number($('s-laps').value) || 1));
      const data = routeFromPoints(pts, { name: file.name.replace(/\.gpx$/i, ''), laps });
      new Route(data); // walidacja
      if (!save('route.custom', data)) throw new Error('Za mało miejsca w pamięci przeglądarki');
      toast('Wczytano trasę – przeładowuję…');
      setTimeout(() => location.reload(), 800);
    } catch (e) {
      toast(`Błąd pliku GPX: ${e.message}`, 6000);
    } finally {
      ev.target.value = '';
    }
  });
  $('m-btn-route-reset').addEventListener('click', () => {
    remove('route.custom');
    toast('Przywrócono trasę IRONMAN Hamburg – przeładowuję…');
    setTimeout(() => location.reload(), 800);
  });
  $('m-btn-finish').addEventListener('click', () => {
    if (session.state === 'running' || session.state === 'paused') { $('menu').close(); finishRide(false); }
    else toast('Brak trwającej jazdy');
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
      toast('Wyzerowano – trasa od km 0');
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

function updateBanner() {
  const b = $('banner');
  if (!navigator.bluetooth && !settings.demo) {
    b.innerHTML = 'Ta przeglądarka nie obsługuje Bluetooth. Na iPhonie otwórz tę stronę w darmowej aplikacji <b>Bluefy</b> (App Store). Bez sprzętu możesz włączyć <b>tryb demo</b> w ustawieniach (☰).';
    b.hidden = false;
  } else {
    b.hidden = true;
  }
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
  createDevices();
  renderStartButton();
  offerResume();
  setInterval(tick, 250);
  tick();
}

init();
