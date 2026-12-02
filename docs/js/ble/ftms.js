// Trenażer Wahoo KICKR CORE 2 (i inne trenażery Bluetooth FTMS).
//
// Sterowanie oporem:
//  - „native”: natywne wirtualne biegi trenażera (protokół Zwift, jak w Zwift i Rouvy) – trenażer dostaje
//    przełożenie i nachylenie i sam od razu ustawia opór. Używane automatycznie, gdy trenażer to obsługuje.
//  - „ftms”: standardowa symulacja FTMS (0x11) – bieg wliczany w nachylenie i opór powietrza (awaryjnie).
//  - ERG (treningi mocy): trenażer sam trzyma zadaną moc – PowerTarget w protokole Zwift albo
//    „Set Target Power” (0x05) w FTMS. Aplikacja sprawdza, czy działa, i w razie potrzeby zmienia sposób.
// Dane (moc, kadencja, prędkość) zawsze przez standard FTMS (Indoor Bike Data).
import { BleDevice } from './device.js';
import { uuid16, bytesOf, toHex, writeWithResponse, writeWithoutResponse } from './bytes.js';
import {
  HUB_SERVICE, HUB_SERVICE_OLD, HUB_ASYNC, HUB_SYNC_RX, HUB_SYNC_TX,
  HELLO, HELLO_SHORT, INFO_REQUEST, STATUS_REQUEST,
  physicalCommand, simulationCommand, powerTargetCommand, parseHubMessage,
} from './zwiftHub.js';
import { log } from '../util/log.js';

export const FTMS_SERVICE = uuid16(0x1826);
const CH_INDOOR_BIKE = uuid16(0x2ad2);
const CH_CONTROL = uuid16(0x2ad9);
const CH_STATUS = uuid16(0x2ada);

export const OP = {
  REQUEST_CONTROL: 0x00,
  RESET: 0x01,
  SET_TARGET_POWER: 0x05,
  START: 0x07,
  SET_SIM: 0x11,
  RESPONSE: 0x80,
};

const RESULT_TEXT = { 1: 'OK', 2: 'nieobsługiwane', 3: 'zły parametr', 4: 'operacja nieudana', 5: 'brak kontroli' };
const HUB_KEEPALIVE_MS = 2000; // nachylenie / moc ERG ponawiane co 2 s, żeby trenażer nie wyszedł z trybu jazdy
const RECOVER_AFTER_MS = 3000; // zapisy nie przechodzą tyle czasu → połączenie zerwane po cichu, łączymy od nowa

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await sleep(40);
  }
  return cond();
}

/** Dekodowanie charakterystyki Indoor Bike Data (0x2AD2). */
export function parseIndoorBikeData(input) {
  const b = bytesOf(input);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 2) return {};
  const flags = dv.getUint16(0, true);
  const has = (bit) => (flags & (1 << bit)) !== 0;
  const out = {};
  let o = 2;
  const fits = (n) => o + n <= b.length;
  // Bit 0 = „More Data”: gdy 0, pole prędkości chwilowej JEST obecne.
  if (!has(0)) { if (!fits(2)) return out; out.speedKmh = dv.getUint16(o, true) / 100; o += 2; }
  if (has(1)) o += 2; // średnia prędkość
  if (has(2)) { if (!fits(2)) return out; out.cadence = dv.getUint16(o, true) / 2; o += 2; }
  if (has(3)) o += 2; // średnia kadencja
  if (has(4)) { if (!fits(3)) return out; out.distance = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); o += 3; }
  if (has(5)) { if (!fits(2)) return out; out.resistance = dv.getInt16(o, true); o += 2; }
  if (has(6)) { if (!fits(2)) return out; out.power = dv.getInt16(o, true); o += 2; }
  if (has(7)) o += 2; // średnia moc
  if (has(8)) o += 5; // energia
  if (has(9)) { if (!fits(1)) return out; out.heartRate = b[o]; o += 1; }
  return out;
}

/** Ramka „Set Indoor Bike Simulation Parameters” (0x11). grade w %, cw w kg/m. */
export function simPayload({ windSpeed = 0, grade = 0, crr = 0, cw = 0 }) {
  const buf = new ArrayBuffer(7);
  const dv = new DataView(buf);
  dv.setUint8(0, OP.SET_SIM);
  dv.setInt16(1, Math.max(-32768, Math.min(32767, Math.round(windSpeed * 1000))), true);
  dv.setInt16(3, Math.max(-32768, Math.min(32767, Math.round(grade * 100))), true);
  dv.setUint8(5, Math.max(0, Math.min(255, Math.round(crr * 10000))));
  dv.setUint8(6, Math.max(0, Math.min(255, Math.round(cw * 100))));
  return new Uint8Array(buf);
}

/** Ramka „Set Target Power” (0x05): moc [W] jako int16. */
export function targetPowerPayload(watts) {
  const w = Math.max(0, Math.min(4000, Math.round(Number(watts) || 0)));
  return new Uint8Array([OP.SET_TARGET_POWER, w & 0xff, (w >> 8) & 0xff]);
}

export class FtmsTrainer extends BleDevice {
  constructor() {
    super('Trenażer');
    this.cp = null;
    this.queue = [];
    this.inflight = null;
    this.lastSim = null;
    this.data = {};
    // Natywne biegi (protokół Zwift)
    this.hubWanted = true; // ustawienie „Zmiana biegów”: false = zawsze symulacja FTMS
    this.hub = null; // { rx } – charakterystyka poleceń
    this.mode = null; // 'native' | 'ftms' | null (ustalanie)
    this.native = null; // żądany stan { ratio, grade, riderKg, bikeKg, cw, crr }
    this.nativeSent = null; // ostatnio wysłany stan
    this.hubPending = new Map();
    this.hubWriting = false;
    this.hubHello = false;
    this.hubErrors = 0;
    this.ackRatio = null; // przełożenie potwierdzone przez trenażer
    this.acks = 0;
    this.hubData = null;
    this.logged = new Set();
    // ERG – treningi mocy
    this.erg = null; // zadana moc [W]; null = symulacja / natywne biegi
    this.ergVia = 'hub'; // 'hub' – protokół Zwift, 'ftms' – FTMS
    this.ergSent = null; // { w, at, via } – ostatnio wysłana moc
    this.ftmsCtl = null; // sterowanie FTMS: null (nie przejęte) | 'pending' | true | false
    this.ftmsCtlAt = 0;
    // Połączenie zerwane po cichu: zapisy nie przechodzą, a przeglądarka nie zgłasza rozłączenia.
    this.writeFails = 0;
    this.failSince = 0;
    this.recoveredAt = -Infinity;
  }

  requestOptions() {
    return {
      filters: [{ services: [FTMS_SERVICE] }, { namePrefix: 'KICKR' }],
      optionalServices: [FTMS_SERVICE, uuid16(0x1818), uuid16(0x180a), HUB_SERVICE, HUB_SERVICE_OLD],
    };
  }

  async setup(server) {
    const svc = await server.getPrimaryService(FTMS_SERVICE);
    const data = await svc.getCharacteristic(CH_INDOOR_BIKE);
    this.cp = await svc.getCharacteristic(CH_CONTROL);
    await this.cp.startNotifications();
    this.listen(this.cp, (v) => this.onControlResponse(v));
    try {
      const st = await svc.getCharacteristic(CH_STATUS);
      await st.startNotifications();
      this.listen(st, (v) => this.onStatus(v));
    } catch { /* status opcjonalny */ }
    await data.startNotifications();
    this.listen(data, (v) => this.onData(v));
    this.mode = null;
    this.hub = this.hubWanted ? await this.setupHub(server) : null;
  }

  async setupHub(server) {
    let svc = null;
    for (const id of [HUB_SERVICE, HUB_SERVICE_OLD]) {
      try { svc = await server.getPrimaryService(id); break; } catch { /* brak tej usługi */ }
    }
    if (!svc) {
      log('Trenażer: brak usługi natywnych biegów (Zwift) – biegi przez symulację FTMS');
      return null;
    }
    try {
      const rx = await svc.getCharacteristic(HUB_SYNC_RX);
      const tx = await svc.getCharacteristic(HUB_SYNC_TX);
      const asyncCh = await svc.getCharacteristic(HUB_ASYNC);
      await tx.startNotifications();
      this.listen(tx, (v) => this.onHub(v));
      await asyncCh.startNotifications();
      this.listen(asyncCh, (v) => this.onHub(v));
      return { rx };
    } catch (e) {
      log(`Trenażer: usługa natywnych biegów niedostępna (${e?.message || e}) – biegi przez symulację FTMS`);
      return null;
    }
  }

  afterConnect() {
    this.nativeSent = null;
    this.ergSent = null;
    this.ackRatio = null;
    this.hubErrors = 0;
    this.writeFails = 0;
    if (this.hub) this.startNative();
    else this.startFtms();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    log(mode === 'native'
      ? 'Trenażer: natywne biegi włączone (protokół Zwift) – opór zmienia sam trenażer, od razu'
      : 'Trenażer: sterowanie przez symulację FTMS (biegi wliczane w nachylenie)');
    this.dispatchEvent(new CustomEvent('mode', { detail: mode }));
  }

  // ---------- Natywne biegi (protokół Zwift) ----------
  async startNative() {
    const ok = await this.hubHandshake();
    if (!this.connected) return;
    if (!ok) {
      log('Trenażer: brak odpowiedzi na „RideOn” – przechodzę na symulację FTMS');
      this.hub = null;
      this.startFtms();
      return;
    }
    this.setMode('native'); // aplikacja od razu wysyła stan jazdy (symulacja albo ERG)
    this.hubSend(INFO_REQUEST, 'info');
    if (this.erg == null) this.applyNative();
  }

  async hubHandshake() {
    for (const hello of [HELLO, HELLO_SHORT]) {
      if (!this.hub || !this.connected) return false;
      this.hubHello = false;
      try {
        await writeWithoutResponse(this.hub.rx, hello);
      } catch (e) {
        log(`Trenażer: nie wysłano „RideOn” (${e?.message || e})`);
        return false;
      }
      if (await waitFor(() => this.hubHello || !this.connected, 2500) && this.hubHello) return true;
    }
    return false;
  }

  /**
   * Stan jazdy dla natywnych biegów: ratio (przełożenie), grade [%], riderKg, bikeKg, cw [kg/m], crr.
   * Wysyła tylko to, co się zmieniło. Zmiana biegu idzie od razu. Kończy tryb ERG, jeśli był.
   */
  setNative(state) {
    this.native = { ...this.native, ...state };
    if (this.erg != null) this.leaveErg();
    if (this.mode === 'native' && this.connected) this.applyNative();
  }

  applyNative() {
    const n = this.native;
    if (!n || !this.hub || n.ratio == null) return;
    const now = Date.now();
    const s = this.nativeSent;
    if (!s) {
      // Pełna konfiguracja jak w Zwift: przełożenie z masami, parametry trasy, jeszcze raz przełożenie
      // (trenażer przyjmuje biegi dopiero po pierwszym nachyleniu), na koniec pytanie o przyjęte przełożenie.
      this.hubSend(physicalCommand({ ratio: n.ratio, bikeKg: n.bikeKg, riderKg: n.riderKg }), 'phys');
      this.hubSend(simulationCommand({ wind: 0, grade: n.grade, cw: n.cw, crr: n.crr }), 'sim');
      this.hubSend(physicalCommand({ ratio: n.ratio }), 'gear');
      this.hubSend(STATUS_REQUEST, 'status');
      this.nativeSent = { ...n, at: now };
      return;
    }
    if (n.riderKg !== s.riderKg || n.bikeKg !== s.bikeKg) {
      this.hubSend(physicalCommand({ ratio: n.ratio, bikeKg: n.bikeKg, riderKg: n.riderKg }), 'phys');
    } else if (n.ratio !== s.ratio) {
      this.hubSend(physicalCommand({ ratio: n.ratio }), 'gear');
    }
    let at = s.at;
    if (n.cw !== s.cw || n.crr !== s.crr) {
      this.hubSend(simulationCommand({ grade: n.grade, cw: n.cw, crr: n.crr }), 'sim');
      at = now;
    } else if (Math.abs(n.grade - s.grade) >= 0.05 || now - s.at >= HUB_KEEPALIVE_MS) {
      this.hubSend(simulationCommand({ grade: n.grade }), 'sim');
      at = now;
    }
    this.nativeSent = { ...n, grade: at === now ? n.grade : s.grade, at };
  }

  /** Kolejka zapisów do trenażera; nowsze polecenie tego samego rodzaju zastępuje starsze. */
  hubSend(bytes, key) {
    if (!this.hub) return;
    this.hubPending.set(key ?? Symbol('cmd'), bytes);
    this.hubFlush();
  }

  async hubFlush() {
    if (this.hubWriting) return;
    this.hubWriting = true;
    try {
      while (this.hubPending.size && this.hub && this.connected) {
        const [key, bytes] = this.hubPending.entries().next().value;
        this.hubPending.delete(key);
        try {
          await writeWithoutResponse(this.hub.rx, bytes);
          this.writeFails = 0;
        } catch (e) {
          this.onWriteFail(e, bytes);
        }
        await sleep(12);
      }
    } finally {
      this.hubWriting = false;
    }
  }

  /**
   * Zapis nie przeszedł. Gdy zapisy nie przechodzą od kilku sekund, a przeglądarka nie zgłosiła rozłączenia,
   * połączenie zerwało się po cichu (opór przestaje się zmieniać) – łączymy od nowa (najwyżej raz na minutę).
   */
  onWriteFail(e, bytes, now = Date.now()) {
    if (!this.writeFails) this.failSince = now;
    this.writeFails++;
    if (++this.hubErrors <= 5) log(`Trenażer: błąd zapisu (${e?.message || e}) ${toHex(bytes)}`);
    if (this.writeFails >= 3 && now - this.failSince >= RECOVER_AFTER_MS && now - this.recoveredAt >= 60000) {
      this.recoveredAt = now;
      const s = Math.round((now - this.failSince) / 1000);
      this.writeFails = 0;
      this.recover(`zapisy nie dochodzą od ${s} s`);
    }
  }

  onHub(value) {
    const m = parseHubMessage(value);
    if (m.type === 'rideOn') {
      if (!this.hubHello) log('Trenażer: uzgodnienie „RideOn” przyjęte');
      this.hubHello = true;
    } else if (m.type === 'gear') {
      this.ackRatio = m.ratio;
      this.acks++;
      if (this.acks <= 3) log(`Trenażer: przyjął przełożenie ${m.ratio.toFixed(2).replace('.', ',')}`);
    } else if (m.type === 'riding') {
      this.hubData = { ...m, t: Date.now() };
      this.logOnce('riding', `Trenażer: dane jazdy (Zwift) ${toHex(value)}`);
    } else if (m.type === 'text' || m.type === 'info') {
      if (m.text) this.logOnce(`t:${m.text}`, `Trenażer: ${m.text}`);
    } else {
      const b = bytesOf(value);
      this.logOnce(`u:${b[0]}`, `Trenażer: nieznana wiadomość ${toHex(b)}`);
    }
  }

  logOnce(key, text) {
    if (this.logged.has(key) || this.logged.size > 60) return;
    this.logged.add(key);
    log(text);
  }

  // ---------- ERG: trenażer trzyma zadaną moc ----------
  /** Stała moc [W]. via: 'hub' (protokół Zwift – przy natywnych biegach) albo 'ftms'. Wysyła zmiany i co 2 s. */
  setErg(watts, { via = 'hub' } = {}) {
    this.erg = Math.max(0, Math.min(4000, Math.round(Number(watts) || 0)));
    this.ergVia = via;
    if (!this.connected || !this.mode) return;
    if (this.mode === 'native' && via === 'hub' && this.hub) this.applyErgHub();
    else this.applyErgFtms();
  }

  applyErgHub(now = Date.now()) {
    const w = this.erg;
    const s = this.ergSent;
    if (s?.via === 'ftms') this.releaseFtms();
    if (s?.via === 'hub' && Math.abs(w - s.w) < 3 && now - s.at < HUB_KEEPALIVE_MS) return;
    if (s?.via !== 'hub') {
      // Świeże połączenie prosto w ERG: najpierw masy i przełożenie, jak na początku jazdy w Zwift.
      const n = this.native;
      if (!this.nativeSent && n?.ratio != null) this.hubSend(physicalCommand({ ratio: n.ratio, bikeKg: n.bikeKg, riderKg: n.riderKg }), 'phys');
      this.logOnce('erg:hub', 'Trenażer: ERG – moc trzyma trenażer (protokół Zwift)');
    }
    this.hubSend(powerTargetCommand(w), 'erg');
    this.ergSent = { w, at: now, via: 'hub' };
    this.nativeSent = null; // po ERG wraca pełna konfiguracja symulacji
  }

  applyErgFtms(now = Date.now()) {
    if (!this.cp) return;
    const w = this.erg;
    const s = this.ergSent;
    if (this.ftmsCtl !== true) {
      // Najpierw przejęcie sterowania FTMS (przy natywnych biegach aplikacja steruje protokołem Zwift).
      if (this.ftmsCtl !== 'pending' && now - this.ftmsCtlAt > 5000) {
        this.ftmsCtl = 'pending';
        this.ftmsCtlAt = now;
        this.requestControl().then((ok) => {
          if (!ok) return;
          this.command(new Uint8Array([OP.START])).catch(() => { /* nie każdy trenażer wymaga */ });
          this.ergSent = null;
        });
      }
      return;
    }
    if (s?.via === 'ftms' && Math.abs(w - s.w) < 3 && now - s.at < 5000) return;
    if (s?.via !== 'ftms') this.logOnce('erg:ftms', 'Trenażer: ERG – moc trzyma trenażer (FTMS)');
    this.command(targetPowerPayload(w), 'erg').catch((e) => {
      if (e.message !== 'zastąpione') log(`Trenażer: ERG (FTMS) – ${e.message}`);
    });
    this.ergSent = { w, at: now, via: 'ftms' };
    if (this.mode === 'native') this.nativeSent = null;
  }

  /** Koniec ERG – dalej symulacja (natywne biegi albo FTMS). */
  leaveErg() {
    const viaFtms = this.ergSent?.via === 'ftms';
    this.erg = null;
    this.ergSent = null;
    this.nativeSent = null; // pełna konfiguracja symulacji, jak po połączeniu
    if (viaFtms && this.mode === 'native') this.releaseFtms();
  }

  /** Oddanie sterowania FTMS (po ERG przez FTMS przy natywnych biegach) – dalej steruje protokół Zwift. */
  releaseFtms() {
    if (this.ftmsCtl == null) return;
    this.ftmsCtl = null;
    if (this.cp) this.command(new Uint8Array([OP.RESET])).catch(() => { /* bez znaczenia */ });
  }

  // ---------- Symulacja FTMS (awaryjnie) ----------
  startFtms() {
    // Kolejność w kolejce: przejęcie sterowania, start, dopiero potem parametry symulacji (albo moc ERG).
    this.ftmsCtl = 'pending';
    this.ftmsCtlAt = Date.now();
    const control = this.requestControl();
    this.command(new Uint8Array([OP.START])).catch(() => { /* nie każdy trenażer wymaga */ });
    this.setMode('ftms');
    control.then((ok) => { if (ok && this.lastSim && this.erg == null) this.setSimulation(this.lastSim); });
  }

  onLost() {
    this.cp = null;
    this.hub = null;
    this.mode = null;
    this.hubPending.clear();
    this.hubHello = false;
    this.ergSent = null;
    this.ftmsCtl = null;
    this.writeFails = 0;
    if (this.inflight) { clearTimeout(this.inflight.timer); this.inflight.reject(new Error('rozłączono')); }
    this.inflight = null;
    for (const q of this.queue) q.reject(new Error('rozłączono'));
    this.queue = [];
  }

  async requestControl() {
    try {
      await this.command(new Uint8Array([OP.REQUEST_CONTROL]));
      this.ftmsCtl = true;
      log('Trenażer: sterowanie FTMS przejęte');
      return true;
    } catch (e) {
      this.ftmsCtl = false;
      log(`Trenażer: nie przejęto sterowania FTMS (${e.message}). Zamknij Zwift/aplikację Wahoo, jeśli są połączone.`);
      this.dispatchEvent(new CustomEvent('warning', { detail: 'Trenażer jest sterowany przez inną aplikację – zamknij Zwift / aplikację Wahoo.' }));
      return false;
    }
  }

  /** Parametry symulacji FTMS (grade w %, cw w kg/m). Starsze nieprzesłane zastępuje nowszymi. Kończy ERG. */
  setSimulation(params) {
    this.lastSim = params;
    if (this.erg != null) { this.erg = null; this.ergSent = null; }
    if (!this.connected || this.mode !== 'ftms') return;
    this.command(simPayload(params), 'sim').catch((e) => {
      if (e.message !== 'zastąpione') log(`Trenażer: symulacja – ${e.message}`);
    });
  }

  command(bytes, key) {
    return new Promise((resolve, reject) => {
      if (key) {
        this.queue = this.queue.filter((q) => {
          if (q.key === key) { q.reject(new Error('zastąpione')); return false; }
          return true;
        });
      }
      this.queue.push({ bytes, resolve, reject, key });
      this.pump();
    });
  }

  async pump() {
    if (this.inflight || !this.queue.length || !this.cp) return;
    const item = this.queue.shift();
    this.inflight = item;
    item.timer = setTimeout(() => {
      if (this.inflight !== item) return;
      this.inflight = null;
      item.reject(new Error('brak odpowiedzi'));
      this.pump();
    }, 2500);
    try {
      await writeWithResponse(this.cp, item.bytes);
      this.writeFails = 0;
    } catch (e) {
      clearTimeout(item.timer);
      if (this.inflight === item) this.inflight = null;
      item.reject(e);
      this.onWriteFail(e, item.bytes);
      setTimeout(() => this.pump(), 150);
    }
  }

  onControlResponse(value) {
    const b = bytesOf(value);
    if (b[0] !== OP.RESPONSE) return;
    const req = b[1];
    const result = b[2];
    const item = this.inflight;
    if (item && item.bytes[0] === req) {
      clearTimeout(item.timer);
      this.inflight = null;
      if (result === 1) item.resolve(result);
      else item.reject(Object.assign(new Error(RESULT_TEXT[result] || `kod ${result}`), { code: result }));
      this.pump();
    } else {
      log(`Trenażer: odpowiedź bez zapytania ${toHex(b)}`);
    }
    if (result === 5 && req !== OP.REQUEST_CONTROL && this.mode === 'ftms') setTimeout(() => this.requestControl(), 300);
  }

  onStatus(value) {
    const b = bytesOf(value);
    if (b[0] === 0xff) {
      if (this.ftmsCtl === true) this.ftmsCtl = null;
      if (this.mode === 'ftms') {
        log('Trenażer: utracono sterowanie – przejmuję ponownie');
        setTimeout(() => this.requestControl(), 500);
      } else {
        this.logOnce('st:ff', 'Trenażer: inna aplikacja/urządzenie przejęło sterowanie FTMS');
      }
    } else {
      // Np. 0x12 = zmieniono parametry symulacji, 0x08 = zmieniono moc docelową (także przez inne urządzenie).
      this.logOnce(`st:${b[0]}`, `Trenażer: status FTMS ${toHex(b)}`);
    }
  }

  onData(value) {
    const d = parseIndoorBikeData(value);
    Object.assign(this.data, d);
    this.dispatchEvent(new CustomEvent('data', { detail: { ...this.data, t: performance.now() } }));
  }
}
