// Wspólna obsługa urządzenia Bluetooth: wybór, połączenie, automatyczne ponawianie.
import { log } from '../util/log.js';

export class BleDevice extends EventTarget {
  constructor(label) {
    super();
    this.label = label;
    this.device = null;
    this.state = 'off'; // off | connecting | on
    this.userDisconnect = false;
    this.silentReconnect = false;
    this.reconnectTimer = null;
    this.backoff = 1500;
    this._listeners = [];
    this._onDisc = () => this.handleDisconnect();
  }

  get name() { return this.device?.name || ''; }
  get connected() { return this.state === 'on'; }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.dispatchEvent(new CustomEvent('state', { detail: s }));
  }

  /** Opcje navigator.bluetooth.requestDevice – w klasach pochodnych. */
  requestOptions() { throw new Error('requestOptions() nie zaimplementowane'); }

  /** Konfiguracja usług po połączeniu – w klasach pochodnych. */
  async setup(_server) { throw new Error('setup() nie zaimplementowane'); }

  /** Wywoływać tylko z kliknięcia (wymóg przeglądarki). */
  async choose() {
    if (!navigator.bluetooth) throw new Error('Ta przeglądarka nie obsługuje Bluetooth');
    const device = await navigator.bluetooth.requestDevice(this.requestOptions());
    this.attach(device);
    await this.connect();
  }

  attach(device) {
    if (this.device === device) return;
    if (this.device) {
      try { this.device.removeEventListener('gattserverdisconnected', this._onDisc); } catch { /* ignoruj */ }
    }
    this.device = device;
    device.addEventListener('gattserverdisconnected', this._onDisc);
  }

  listen(ch, fn) {
    const h = (e) => fn(e.target.value);
    ch.addEventListener('characteristicvaluechanged', h);
    this._listeners.push([ch, h]);
  }

  clearListeners() {
    for (const [ch, h] of this._listeners) {
      try { ch.removeEventListener('characteristicvaluechanged', h); } catch { /* ignoruj */ }
    }
    this._listeners = [];
  }

  async connect() {
    if (!this.device || this.state === 'connecting') return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.userDisconnect = false;
    this.setState('connecting');
    try {
      const server = this.device.gatt.connected ? this.device.gatt : await this.device.gatt.connect();
      this.clearListeners();
      await this.setup(server);
      this.backoff = 1500;
      this.failures = 0;
      this.setState('on');
      if (!this.silentReconnect) {
        const gap = this.lostAt ? ` ponownie po ${((Date.now() - this.lostAt) / 1000).toFixed(1).replace('.', ',')} s` : '';
        log(`${this.label}: połączono${gap} (${this.name || 'bez nazwy'})`);
      }
      this.lostAt = 0;
      this.silentReconnect = false;
      this.afterConnect();
    } catch (e) {
      this.failures = (this.failures || 0) + 1;
      // Planowe odnowienie (np. restart manetki): urządzenie wraca po chwili – próbuj szybciej i bez wpisów w dzienniku.
      const quiet = this.silentReconnect && this.failures < 4;
      if (!quiet) log(`${this.label}: błąd połączenia – ${e?.message || e}${e?.name && e.name !== 'Error' ? ` (${e.name})` : ''}`);
      try { this.device.gatt.disconnect(); } catch { /* ignoruj */ }
      this.setState('off');
      this.scheduleReconnect(quiet ? 500 * this.failures : undefined);
    }
  }

  afterConnect() { /* opcjonalnie w klasach pochodnych */ }
  onLost() { /* opcjonalnie w klasach pochodnych */ }

  handleDisconnect() {
    this.lastDiscAt = Date.now();
    this.clearListeners();
    this.onLost();
    this.setState('off');
    if (this.userDisconnect) {
      log(`${this.label}: rozłączono`);
      return;
    }
    if (!this.silentReconnect) {
      this.drops = (this.drops || 0) + 1;
      if (!this.lostAt) this.lostAt = Date.now();
      log(`${this.label}: utracono połączenie (${this.drops}. raz) – ponawiam`);
    }
    // Pierwsza próba od razu: urządzenie zwykle jest w zasięgu i wraca po chwili.
    this.scheduleReconnect(this.silentReconnect ? 300 : 500);
  }

  scheduleReconnect(delay) {
    if (this.userDisconnect || !this.device || this.reconnectTimer) return;
    const d = delay ?? this.backoff;
    this.backoff = Math.min(10000, this.backoff * 1.5);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, d);
  }

  /**
   * Połączenie „wisi” (np. zapisy nie przechodzą), a przeglądarka nie zgłosiła rozłączenia: rozłącz i połącz
   * od nowa, jak po zwykłej przerwie. Gdy przeglądarka nie zgłosi rozłączenia w 1,5 s – obsłuż je samemu.
   */
  recover(reason) {
    if (this.state !== 'on' || this.userDisconnect || !this.device) return;
    log(`${this.label}: ${reason} – łączę ponownie`);
    const at = Date.now();
    try { this.device.gatt.disconnect(); } catch { /* ignoruj */ }
    setTimeout(() => {
      if (this.state === 'on' && !this.userDisconnect && (this.lastDiscAt || 0) < at) this.handleDisconnect();
    }, 1500);
  }

  disconnect() {
    this.userDisconnect = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    try { this.device?.gatt.disconnect(); } catch { /* ignoruj */ }
    this.setState('off');
  }
}
