// Manetki Zwift Click v2 (z zestawu KICKR CORE 2 Zwift Cog & Click).
// Protokół rozpracowany przez społeczność (publiczne projekty open source):
//  - usługa 0xFC82 (starsze kontrolery: 00000001-19ca-4651-86e5-fa29dcdd09d1),
//  - po połączeniu zapis „RideOn” do charakterystyki 00000003-…, odpowiedź „RideOn” na 00000004-…,
//  - przyciski: wiadomość 0x23, pole protobuf nr 1 = mapa bitów, bit WYZEROWANY = wciśnięty,
//    prawy kontroler: „+” = bit 12, „B” = bit 5; lewy (przekaźnik) dodatkowo „−” = bit 8,
//  - kontroler zrywa łączność ~60 s po połączeniu/ostatnim naciśnięciu, więc odnawiamy połączenie po 50 s.
import { BleDevice } from './device.js';
import { uuid16, bytesOf, toHex, protoVarints, bitSet, writeWithoutResponse } from './bytes.js';
import { log } from '../util/log.js';

const SERVICE_NEW = uuid16(0xfc82);
const SERVICE_OLD = '00000001-19ca-4651-86e5-fa29dcdd09d1';
const CH_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1';
const CH_SYNC_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1';
const CH_SYNC_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';
const RIDE_ON = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"

export const BIT_PLUS = 12;
export const BIT_MINUS = 8;
export const BIT_B = 5;

/** Rozpoznanie wiadomości z charakterystyki asynchronicznej. */
export function parseZwiftMessage(input) {
  const b = bytesOf(input);
  if (!b.length) return { type: 'empty' };
  const t = b[0];
  if (t === 0x23) {
    const bitmap = protoVarints(b, 1).get(1);
    return bitmap === undefined ? { type: 'unknown' } : { type: 'buttons', bitmap };
  }
  if (t === 0x19) {
    const level = protoVarints(b, 1).get(2);
    return level === undefined ? { type: 'ignore' } : { type: 'battery', level };
  }
  if (t === 0xff && b[1] === 0x03) return { type: 'unlock' };
  if (t === 0x15 || t === 0x2a || t === 0xff) return { type: 'ignore' };
  return { type: 'unknown' };
}

/** Które przyciski zmiany biegu są wciśnięte. */
export function shiftButtons(bitmap) {
  const pressed = (bit) => !bitSet(bitmap, bit);
  return { up: pressed(BIT_PLUS), down: pressed(BIT_MINUS) || pressed(BIT_B) };
}

const startsWithRideOn = (b) => b.length >= 6 && RIDE_ON.every((x, i) => b[i] === x);

/** Czy nazwa urządzenia wygląda na trenażer (a nie manetkę). */
export const isTrainerName = (name = '') => /^(kickr|wahoo|zwift hub|hub one)/i.test(String(name).trim());

export class ZwiftClick extends BleDevice {
  constructor() {
    super('Manetka');
    this.mode = 'side'; // side = prawy kontroler (bez blokady), relay = lewy/przekaźnik (blokada Zwift)
    this.battery = null;
    this.renewing = false;
    this.connectedAt = 0;
    this.lastActivity = 0;
    this.lastPress = 0;
    this.btn = { up: { pressed: false, repeatAt: 0 }, down: { pressed: false, repeatAt: 0 } };
    this.seenUnknown = new Set();
    this.renewTimer = setInterval(() => this.tickRenew(), 1000);
    this.renewTimer?.unref?.(); // w Node (testy) nie blokuj zakończenia procesu
  }

  requestOptions() {
    return {
      filters: [{ services: [SERVICE_NEW] }, { namePrefix: 'Zwift' }],
      optionalServices: [SERVICE_NEW, SERVICE_OLD, uuid16(0x180f), uuid16(0x180a)],
    };
  }

  /** Trenażer z natywnymi biegami ma tę samą usługę co manetka – nie pozwól wybrać go jako manetki. */
  async choose() {
    if (!navigator.bluetooth) throw new Error('Ta przeglądarka nie obsługuje Bluetooth');
    const device = await navigator.bluetooth.requestDevice(this.requestOptions());
    if (isTrainerName(device.name)) {
      throw new Error(`„${device.name}” to trenażer, nie manetka. Jako manetkę wybierz „Zwift Click”.`);
    }
    this.attach(device);
    await this.connect();
  }

  async setup(server) {
    let svc;
    try { svc = await server.getPrimaryService(SERVICE_NEW); } catch { svc = await server.getPrimaryService(SERVICE_OLD); }
    const asyncCh = await svc.getCharacteristic(CH_ASYNC);
    const txCh = await svc.getCharacteristic(CH_SYNC_TX);
    const rxCh = await svc.getCharacteristic(CH_SYNC_RX);
    await asyncCh.startNotifications();
    this.listen(asyncCh, (v) => this.onAsync(v));
    await txCh.startNotifications();
    this.listen(txCh, (v) => this.onSync(v));
    await writeWithoutResponse(rxCh, RIDE_ON);
    this.connectedAt = this.lastActivity = Date.now();
  }

  afterConnect() { this.renewing = false; }

  onSync(value) {
    const b = bytesOf(value);
    if (startsWithRideOn(b)) {
      if (!this.handshakeLogged) log('Manetka: uzgodnienie „RideOn” przyjęte');
      this.handshakeLogged = true;
    }
  }

  onAsync(value) {
    const msg = parseZwiftMessage(value);
    if (msg.type === 'buttons') this.onButtons(msg.bitmap);
    else if (msg.type === 'battery') {
      if (this.battery !== msg.level) {
        this.battery = msg.level;
        this.dispatchEvent(new CustomEvent('battery', { detail: msg.level }));
      }
    } else if (msg.type === 'unlock') {
      if (this.mode !== 'relay') {
        this.mode = 'relay';
        log('Manetka: to kontroler z blokadą Zwift (lewy) – odnawiam połączenie co 50 s. Prawy kontroler działa bez przerw.');
        this.dispatchEvent(new CustomEvent('warning', { detail: 'Połączono lewą manetkę – działa z krótkimi przerwami co minutę. Lepiej połącz prawą.' }));
      }
    } else if (msg.type === 'unknown') {
      const b = bytesOf(value);
      if (!this.seenUnknown.has(b[0])) {
        this.seenUnknown.add(b[0]);
        log(`Manetka: nieznana wiadomość ${toHex(b)}`);
      }
    }
  }

  onButtons(bitmap) {
    const { up, down } = shiftButtons(bitmap);
    this.handleButton('up', up, +1);
    this.handleButton('down', down, -1);
  }

  handleButton(key, pressed, dir) {
    const now = Date.now();
    const st = this.btn[key];
    if (pressed && !st.pressed) {
      st.pressed = true;
      st.repeatAt = now + 450;
      this.emitShift(dir);
    } else if (pressed && now >= st.repeatAt) {
      st.repeatAt = now + 220; // przytrzymanie = kolejne biegi
      this.emitShift(dir);
    } else if (!pressed) {
      st.pressed = false;
    }
  }

  emitShift(dir) {
    this.lastActivity = this.lastPress = Date.now();
    this.dispatchEvent(new CustomEvent('shift', { detail: dir }));
  }

  tickRenew() {
    if (this.state !== 'on' || this.renewing) return;
    const now = Date.now();
    const ref = this.mode === 'relay' ? this.connectedAt : this.lastActivity;
    if (now - ref < 50000 || now - this.lastPress < 1500) return;
    this.renewing = true;
    this.silentReconnect = true;
    try { this.device.gatt.disconnect(); } catch { this.renewing = false; this.silentReconnect = false; return; }
    // Gdyby przeglądarka nie zgłosiła rozłączenia wywołanego przez nas – obsłuż je ręcznie.
    setTimeout(() => {
      if (this.renewing && this.state === 'on' && !this.device?.gatt.connected) this.handleDisconnect();
    }, 1500);
  }

  disconnect() {
    this.renewing = false;
    this.silentReconnect = false;
    super.disconnect();
  }
}
