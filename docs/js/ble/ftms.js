// Trenażer przez standard Bluetooth FTMS (Fitness Machine Service) – np. Wahoo KICKR CORE 2.
import { BleDevice } from './device.js';
import { uuid16, bytesOf, toHex, writeWithResponse } from './bytes.js';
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

export class FtmsTrainer extends BleDevice {
  constructor() {
    super('Trenażer');
    this.cp = null;
    this.queue = [];
    this.inflight = null;
    this.lastSim = null;
    this.data = {};
  }

  requestOptions() {
    return {
      filters: [{ services: [FTMS_SERVICE] }, { namePrefix: 'KICKR' }],
      optionalServices: [FTMS_SERVICE, uuid16(0x1818), uuid16(0x180a)],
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
  }

  afterConnect() {
    // Przejęcie sterowania, start, i ponowne wysłanie ostatnich parametrów symulacji.
    this.requestControl().then(() => {
      this.command(new Uint8Array([OP.START])).catch(() => { /* nie każdy trenażer wymaga */ });
      if (this.lastSim) this.setSimulation(this.lastSim);
    });
  }

  onLost() {
    this.cp = null;
    if (this.inflight) { clearTimeout(this.inflight.timer); this.inflight.reject(new Error('rozłączono')); }
    this.inflight = null;
    for (const q of this.queue) q.reject(new Error('rozłączono'));
    this.queue = [];
  }

  async requestControl() {
    try {
      await this.command(new Uint8Array([OP.REQUEST_CONTROL]));
      log('Trenażer: sterowanie przejęte');
      return true;
    } catch (e) {
      log(`Trenażer: nie przejęto sterowania (${e.message}). Zamknij Zwift/aplikację Wahoo, jeśli są połączone.`);
      this.dispatchEvent(new CustomEvent('warning', { detail: 'Trenażer jest sterowany przez inną aplikację – zamknij Zwift / aplikację Wahoo.' }));
      return false;
    }
  }

  /** Parametry symulacji (grade w %, cw w kg/m). Starsze nieprzesłane zastępuje nowszymi. */
  setSimulation(params) {
    this.lastSim = params;
    if (!this.connected) return;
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
    } catch (e) {
      clearTimeout(item.timer);
      if (this.inflight === item) this.inflight = null;
      item.reject(e);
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
    if (result === 5 && req !== OP.REQUEST_CONTROL) setTimeout(() => this.requestControl(), 300);
  }

  onStatus(value) {
    const b = bytesOf(value);
    if (b[0] === 0xff) {
      log('Trenażer: utracono sterowanie – przejmuję ponownie');
      setTimeout(() => this.requestControl(), 500);
    }
  }

  onData(value) {
    const d = parseIndoorBikeData(value);
    Object.assign(this.data, d);
    this.dispatchEvent(new CustomEvent('data', { detail: { ...this.data, t: performance.now() } }));
  }
}
