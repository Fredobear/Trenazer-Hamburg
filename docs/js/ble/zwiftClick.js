// Manetki Zwift Click v2 (z zestawu KICKR CORE 2 Zwift Cog & Click): lewa i prawa to dwa osobne
// urządzenia Bluetooth – każda łączy się osobno, obie mogą działać naraz.
// Protokół rozpracowany przez społeczność (publiczne projekty open source: smart-trainer, OpenRadlr,
// BikeControl, qdomyos-zwift):
//  - usługa 0xFC82 (starsze kontrolery: 00000001-19ca-4651-86e5-fa29dcdd09d1); „RideOn” zapisywany do
//    charakterystyki 00000003-…, odpowiedź na 00000004-…, przyciski i stan na 00000002-…,
//  - przyciski: wiadomość 0x23, pole protobuf nr 1 = mapa bitów, bit WYZEROWANY = wciśnięty (kolejność jak
//    w Zwift Ride): prawa „+” = bit 12, „B” = bit 5 (A = 4, Y = 6, Z = 7); lewa „−” = bit 8.
//    Lewa przekazuje też naciśnięcia prawej, więc przy dwóch połączonych ta sama zmiana przychodzi dwa razy,
//  - lewa bez odblokowania w aplikacji Zwift po ~60 s przechodzi w blokadę (stan ff 05 00 ea 05 …, pole 2 = 1,
//    albo prośba o odblokowanie ff 03 …) i przestaje wysyłać przyciski, choć połączenie zostaje.
//    Lewej NIGDY nie rozłączamy ani nie restartujemy: restart (0x18) zdarzał się w trakcie jazdy, a po nim
//    manetka potrafiła już nie wrócić (manetka przyjmuje tylko jedno połączenie; trenażer z KICKR Bridge
//    albo inna aplikacja mogą ją wtedy przejąć). Zablokowaną lewą pokazujemy, a lżejszy bieg daje „B” na prawej,
//  - prawa usypia ~60 s po połączeniu / ostatnim naciśnięciu: podtrzymujemy ją „RideOn” co 3 s, a jeśli to
//    nie wystarcza, odnawiamy połączenie co 50 s bez naciśnięć; gdy po odnowieniu nie wróci w 8 s – koniec odnowień.
import { BleDevice } from './device.js';
import { uuid16, bytesOf, toHex, protoVarints, bitSet, writeWithoutResponse } from './bytes.js';
import { log } from '../util/log.js';

const SERVICE_NEW = uuid16(0xfc82);
const SERVICE_OLD = '00000001-19ca-4651-86e5-fa29dcdd09d1';
const CH_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1';
const CH_SYNC_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1';
const CH_SYNC_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';
export const RIDE_ON = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"
const STATUS_HEADER = [0xff, 0x05, 0x00, 0xea, 0x05];

export const BIT_PLUS = 12;
export const BIT_MINUS = 8;
export const BIT_B = 5;
const LEFT_BITS = [0, 1, 2, 3, 8, 9, 10, 11]; // przyciski, które ma tylko lewa manetka

const KEEPALIVE_S = 3; // co ile sekund „RideOn” podtrzymujący połączenie
const RENEW_MS = 50000; // planowe odnowienie / restart po 50 s (blokada i uśpienie po ~60 s)
const QUIET_MS = 1500; // nie przerywaj, gdy przed chwilą był naciśnięty przycisk
const MERGE_MS = 200; // ta sama zmiana od drugiej manetki (przekazana przez lewą) w tym czasie = duplikat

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
  if (b.length >= 6 && STATUS_HEADER.every((x, i) => b[i] === x)) {
    return { type: 'status', locked: (protoVarints(b, 6).get(2) ?? 0) === 1 };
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

/** Czy naciśnięto przycisk, który ma tylko lewa manetka. */
export const leftOnlyPressed = (bitmap) => LEFT_BITS.some((bit) => !bitSet(bitmap, bit));

const startsWithRideOn = (b) => b.length >= 6 && RIDE_ON.every((x, i) => b[i] === x);

/** Czy nazwa urządzenia wygląda na trenażer (a nie manetkę). */
export const isTrainerName = (name = '') => /^(kickr|wahoo|zwift hub|hub one)/i.test(String(name).trim());

const SIDE_LABEL = { left: 'Lewa manetka', right: 'Prawa manetka' };

/** Jedna manetka (lewa albo prawa – rozpoznawana po zachowaniu). */
export class ZwiftClick extends BleDevice {
  constructor(index = 0, { store = null, now = () => Date.now() } = {}) {
    super(`Manetka ${index + 1}`);
    this.index = index;
    this.store = store; // { load, save } – zapamiętanie, czy podtrzymanie wystarcza
    this.now = now;
    this.peer = null; // druga manetka
    this.side = null; // 'left' | 'right' | null
    this.locked = false; // lewa bez odblokowania Zwift: połączona, ale nie wysyła przycisków
    this.keepAliveOk = null; // false = samo podtrzymanie nie wystarcza → odnawiamy połączenie co 50 s
    this.battery = null;
    this.renewing = false; // trwa planowe odnowienie / restart (bez komunikatu o rozłączeniu)
    this.renewStarted = 0;
    this.connectedAt = 0;
    this.lastActivity = 0;
    this.lastPress = 0;
    this.noRenew = false; // odnowienie raz się nie udało – w tej jeździe już nie rozłączamy
    this.rx = null;
    this.kaCount = 0;
    this.kaFails = 0; // kolejne nieudane podtrzymania
    this.btn ={ up: { pressed: false, repeatAt: 0 }, down: { pressed: false, repeatAt: 0 } };
    this.seenUnknown = new Set();
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer?.unref?.(); // w Node (testy) nie blokuj zakończenia procesu
  }

  get displayName() { return SIDE_LABEL[this.side] || `Manetka ${this.index + 1}`; }

  requestOptions() {
    return {
      filters: [{ services: [SERVICE_NEW] }, { namePrefix: 'Zwift' }],
      optionalServices: [SERVICE_NEW, SERVICE_OLD, uuid16(0x180f), uuid16(0x180a)],
    };
  }

  /** Trenażer z natywnymi biegami ma tę samą usługę – nie pozwól wybrać go jako manetki; ani drugi raz tej samej. */
  async choose() {
    if (!navigator.bluetooth) throw new Error('Ta przeglądarka nie obsługuje Bluetooth');
    const device = await navigator.bluetooth.requestDevice(this.requestOptions());
    if (isTrainerName(device.name)) {
      throw new Error(`„${device.name}” to trenażer, nie manetka. Wybierz „Zwift Click”.`);
    }
    const other = this.peer?.device;
    if (other && (other === device || (device.id && device.id === other.id))) {
      throw new Error('Ta manetka jest już połączona. Naciśnij przycisk na drugiej manetce, żeby się obudziła, i wybierz ją.');
    }
    this.attach(device);
    await this.connect();
  }

  attach(device) {
    if (this.device !== device) {
      this.side = null;
      this.locked = false;
      this.noRenew = false;
      this.battery = null;
      this.keepAliveOk = this.store?.load('click.renew', {})?.[device.id] ? false : null;
    }
    super.attach(device);
  }

  async setup(server) {
    let svc;
    try { svc = await server.getPrimaryService(SERVICE_NEW); } catch { svc = await server.getPrimaryService(SERVICE_OLD); }
    const asyncCh = await svc.getCharacteristic(CH_ASYNC);
    const txCh = await svc.getCharacteristic(CH_SYNC_TX);
    this.rx = await svc.getCharacteristic(CH_SYNC_RX);
    await asyncCh.startNotifications();
    this.listen(asyncCh, (v) => this.onAsync(v));
    await txCh.startNotifications();
    this.listen(txCh, (v) => this.onSync(v));
    await writeWithoutResponse(this.rx, RIDE_ON);
    this.connectedAt = this.lastActivity = this.now();
    this.kaCount = 0;
    this.kaFails = 0;
  }

  afterConnect() {
    this.renewing = false;
    this.dispatchEvent(new CustomEvent('state', { detail: this.state }));
  }

  /** Planowe odnowienie nie wróciło w 8 s: więcej nie rozłączamy i dajemy znać. */
  renewTimedOut() {
    this.noRenew = true;
    log(`${this.displayName}: nie wróciła po odnowieniu połączenia – w tej jeździe już jej nie rozłączam`);
    this.dispatchEvent(new CustomEvent('warning', { detail: `${this.displayName} nie wróciła – naciśnij na niej przycisk albo dotknij „Manetki”.` }));
  }

  /** Utrata połączenia: czy prawa zasnęła mimo podtrzymania (wtedy przechodzimy na odnawianie co 50 s). */
  onLost() {
    this.resetButtons();
    if (this.renewing || this.userDisconnect || this.side === 'left' || this.keepAliveOk === false) return;
    const idle = this.now() - Math.max(this.lastActivity, this.connectedAt);
    if (idle >= 50000 && idle <= 80000) {
      this.keepAliveOk = false;
      if (this.device?.id && this.store) {
        const all = this.store.load('click.renew', {}) || {};
        all[this.device.id] = true;
        this.store.save('click.renew', all);
      }
      log(`${this.displayName}: zasnęła po ${Math.round(idle / 1000)} s bez naciśnięć – odtąd odnawiam połączenie co 50 s, gdy nie naciskasz przycisków`);
    }
  }

  onSync(value) {
    const b = bytesOf(value);
    if (startsWithRideOn(b)) {
      if (!this.handshakeLogged) log(`${this.displayName}: uzgodnienie „RideOn” przyjęte`);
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
    } else if (msg.type === 'status') {
      this.setSide('left'); // tylko lewa wysyła stan blokady
      this.setLocked(msg.locked);
    } else if (msg.type === 'unlock') {
      this.setSide('left');
      this.setLocked(true);
    } else if (msg.type === 'unknown') {
      const b = bytesOf(value);
      if (!this.seenUnknown.has(b[0])) {
        this.seenUnknown.add(b[0]);
        log(`${this.displayName}: nieznana wiadomość ${toHex(b)}`);
      }
    }
  }

  setSide(side) {
    if (this.side === side) return;
    this.side = side;
    this.label = this.displayName;
    log(`${this.label} rozpoznana (${this.name || 'bez nazwy'})`);
    this.dispatchEvent(new CustomEvent('side', { detail: side }));
  }

  /** Lewa zablokowana (brak odblokowania w Zwift): zostaje połączona, ale nie wysyła przycisków. */
  setLocked(locked) {
    if (this.locked === locked) return;
    this.locked = locked;
    const after = Math.round((this.now() - this.connectedAt) / 1000);
    log(locked
      ? `${this.displayName}: zablokowana po ${after} s (brak odblokowania w aplikacji Zwift) – lżejszy bieg: „B” na prawej`
      : `${this.displayName}: znowu wysyła przyciski`);
    this.dispatchEvent(new CustomEvent('locked', { detail: locked }));
  }

  onButtons(bitmap) {
    if (leftOnlyPressed(bitmap)) this.setSide('left');
    const { up, down } = shiftButtons(bitmap);
    if ((up || down) && this.locked) this.setLocked(false); // przyciski dochodzą – nie jest zablokowana
    if (up || down) this.lastActivity = this.lastPress = this.now();
    this.handleButton('up', up, +1);
    this.handleButton('down', down, -1);
  }

  handleButton(key, pressed, dir) {
    const now = this.now();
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

  resetButtons() {
    this.btn.up.pressed = false;
    this.btn.down.pressed = false;
  }

  emitShift(dir) {
    this.lastActivity = this.lastPress = this.now();
    this.dispatchEvent(new CustomEvent('shift', { detail: dir }));
  }

  /** Druga manetka właśnie odnawia połączenie – poczekaj (do 57 s), żeby nie zniknęły obie naraz. */
  peerBusy(elapsed) {
    return !!(this.peer?.renewing && elapsed < 57000);
  }

  tick() {
    const now = this.now();
    if (this.renewing && now - this.renewStarted > 8000) {
      // Manetka nie wróciła po odnowieniu – pokaż prawdziwy stan; ponawianie trwa dalej, odnowień już nie będzie.
      this.renewing = false;
      this.silentReconnect = false;
      this.renewTimedOut();
      this.dispatchEvent(new CustomEvent('state', { detail: this.state }));
    }
    if (this.state !== 'on' || this.renewing) return;
    if (++this.kaCount >= KEEPALIVE_S) {
      this.kaCount = 0;
      this.keepAlive();
    }
    if (now - this.lastPress < QUIET_MS) return;
    // Odnawiamy tylko prawą (lewej nigdy) i tylko wtedy, gdy mimo podtrzymania zasypia.
    if (this.keepAliveOk === false && this.side !== 'left' && !this.locked && !this.noRenew) {
      const elapsed = now - Math.max(this.lastActivity, this.connectedAt);
      if (elapsed >= RENEW_MS && !this.peerBusy(elapsed)) this.renew();
    }
  }

  /** Podtrzymanie co 3 s. Gdy kilka razy z rzędu nie dochodzi – wpis w dzienniku (manetki nie rozłączamy). */
  keepAlive() {
    if (!this.rx) return;
    writeWithoutResponse(this.rx, RIDE_ON).then(() => {
      if (this.kaFails >= 3) log(`${this.displayName}: podtrzymanie znowu dochodzi`);
      this.kaFails = 0;
    }).catch((e) => {
      this.kaFails = (this.kaFails || 0) + 1;
      if (this.kaFails === 3) log(`${this.displayName}: podtrzymanie nie dochodzi (${e?.message || e}) – manetka może nie odpowiadać`);
    });
  }

  beginRenew() {
    this.renewing = true;
    this.renewStarted = this.now();
    this.silentReconnect = true;
  }

  /** Odnowienie połączenia (rozłącz i połącz) – prawa nie zdąży zasnąć. */
  renew() {
    if (this.renewing || this.state !== 'on' || this.side === 'left' || this.noRenew) return;
    this.beginRenew();
    try { this.device.gatt.disconnect(); } catch { this.renewing = false; this.silentReconnect = false; return; }
    // Gdyby przeglądarka nie zgłosiła rozłączenia wywołanego przez nas – obsłuż je ręcznie.
    setTimeout(() => {
      if (this.renewing && this.state === 'on' && !this.device?.gatt.connected) this.handleDisconnect();
    }, 1500);
  }

  disconnect() {
    this.renewing = false;
    this.silentReconnect = false;
    this.resetButtons();
    super.disconnect();
  }
}

/**
 * Para manetek: dwie niezależne manetki, wspólne zdarzenia. Ta sama zmiana biegu, która przychodzi
 * od obu (lewa przekazuje naciśnięcia prawej), liczy się raz.
 */
export class ZwiftClickPair extends EventTarget {
  constructor(opts = {}) {
    super();
    this.now = opts.now || (() => Date.now());
    this.units = [new ZwiftClick(0, opts), new ZwiftClick(1, opts)];
    const [a, b] = this.units;
    a.peer = b;
    b.peer = a;
    this.last = { 1: { at: -Infinity, unit: null }, '-1': { at: -Infinity, unit: null } };
    for (const u of this.units) {
      u.addEventListener('shift', (e) => this.onShift(u, e.detail));
      u.addEventListener('side', () => { this.inferSides(u); this.changed(); });
      for (const t of ['state', 'battery', 'locked']) u.addEventListener(t, () => this.changed());
      u.addEventListener('warning', (e) => this.dispatchEvent(new CustomEvent('warning', { detail: e.detail })));
    }
  }

  changed() { this.dispatchEvent(new CustomEvent('state')); }

  /** Lewa rozpoznana → druga połączona to prawa. */
  inferSides(u) {
    const other = u.peer;
    if (u.side === 'left' && other.device && !other.side) other.setSide('right');
  }

  onShift(unit, dir) {
    const now = this.now();
    const last = this.last[dir];
    if (last.unit && last.unit !== unit && now - last.at < MERGE_MS) return; // duplikat od drugiej manetki
    this.last[dir] = { at: now, unit };
    this.dispatchEvent(new CustomEvent('shift', { detail: dir }));
  }

  /** Stan widoczny dla użytkownika: odnawianie połączenia to nadal „połączona”. */
  static unitState(u) { return u.renewing ? 'on' : u.state; }

  /** Pierwsza manetka do połączenia (lub null, gdy obie są połączone). */
  nextFree() {
    return this.units.find((u) => ZwiftClickPair.unitState(u) === 'off') ?? null;
  }

  get connectedCount() { return this.units.filter((u) => ZwiftClickPair.unitState(u) === 'on').length; }
}
