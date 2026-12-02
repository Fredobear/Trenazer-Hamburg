// Tryb demo: symulowany trenażer i pulsometr – do sprawdzenia aplikacji bez sprzętu.
import { WHEEL } from './gears.js';
import { G } from './physics.js';
import { TRAINER_ASSUMED_MASS } from './trainerControl.js';

class DemoDevice extends EventTarget {
  constructor(label) { super(); this.label = label; this.state = 'off'; this.timer = null; this.name = 'Demo'; }
  get connected() { return this.state === 'on'; }
  setState(s) { this.state = s; this.dispatchEvent(new CustomEvent('state', { detail: s })); }
  async choose() { this.connect(); }
  connect() {
    if (this.timer) return;
    this.setState('on');
    this.timer = setInterval(() => this.tick(), 250);
  }
  disconnect() { clearInterval(this.timer); this.timer = null; this.setState('off'); }
}

/**
 * Wirtualny zawodnik: chce jechać z mocą docelową (strzałki ↑/↓ zmieniają ją o 10 W)
 * i dopasowuje kadencję do oporu – jak człowiek na trenażerze. Opór jak w KICKR z natywnymi biegami:
 * przy kadencji c i przełożeniu R prędkość wirtualna v = c·R·obwód koła, a moc jak na drodze przy tej prędkości.
 * W trybie ERG (treningi mocy) trenażer trzyma zadaną moc, a zawodnik kręci z zalecaną kadencją.
 */
export class DemoTrainer extends DemoDevice {
  constructor() {
    super('Trenażer (demo)');
    this.mode = null;
    this.targetPower = 200;
    this.cadence = 85;
    this.rp = 3.2; // fizyczne przełożenie (np. 45/14) – dla trybu FTMS
    this.sim = { grade: 0, cw: 0.3 };
    this.native = { ratio: 2.4, grade: 0, riderKg: 75, bikeKg: 9, cw: 0.3, crr: 0.004 };
    this.ackRatio = null;
    this.power = 0;
    this.erg = null; // tryb ERG: moc trzymana przez trenażer [W]
    this.cadenceHint = null; // zalecana kadencja w treningu mocy (np. 60 w odcinkach siłowych)
    // Jak bardzo model oporu trenażera różni się od fizyki aplikacji (1 = tak samo). Prawdziwy KICKR
    // w pierwszej jeździe liczył opór powietrza ~0,6× – do testów tej samej prędkości w zegarku.
    this.aeroFactor = 1;
  }

  connect() {
    if (this.timer) return;
    this.mode = 'native';
    super.connect();
    this.dispatchEvent(new CustomEvent('mode', { detail: this.mode }));
  }

  disconnect() { super.disconnect(); this.mode = null; }

  setNative(s) {
    this.native = { ...this.native, ...s };
    this.ackRatio = this.native.ratio;
    this.erg = null;
  }

  setSimulation(p) { this.sim = p; this.erg = null; }

  setErg(watts) { this.erg = Math.max(0, Math.round(watts)); }

  /** Prędkość widziana przez trenażer [m/s] i moc potrzebna przy obecnej kadencji [W]. */
  load() {
    if (this.mode === 'native') {
      const n = this.native;
      const v = (this.cadence / 60) * n.ratio * WHEEL;
      const th = Math.atan(n.grade / 100);
      const m = n.riderKg + n.bikeKg;
      return { v, need: (m * G * (Math.sin(th) + n.crr * Math.cos(th)) + 0.5 * n.cw * this.aeroFactor * v * v) * v };
    }
    const v = (this.cadence / 60) * this.rp * WHEEL;
    const th = Math.atan(this.sim.grade / 100);
    return { v, need: (TRAINER_ASSUMED_MASS * G * Math.sin(th) + 0.5 * this.sim.cw * v * v) * v };
  }

  tick() {
    if (this.erg != null) {
      // ERG: kadencja dąży do zalecanej, moc = zadana (trenażer dopasowuje opór).
      const want = this.cadenceHint || 88;
      this.cadence += (want - this.cadence) * 0.15 + (Math.random() - 0.5) * 1.5;
      this.power = this.cadence > 25 ? Math.max(0, this.erg + (Math.random() - 0.5) * 12) : 0;
    } else {
      const { need } = this.load();
      const err = (this.targetPower - need) / Math.max(60, this.targetPower);
      this.cadence = Math.max(55, Math.min(115, this.cadence * (1 + 0.05 * err)));
      this.power = Math.max(0, this.load().need + (Math.random() - 0.5) * 14);
    }
    const { v } = this.load();
    this.dispatchEvent(new CustomEvent('data', {
      detail: { power: Math.round(this.power), cadence: Math.round(this.cadence), speedKmh: v * 3.6, t: performance.now() },
    }));
  }
}

export class DemoHrm extends DemoDevice {
  constructor(trainer) {
    super('Pulsometr (demo)');
    this.trainer = trainer;
    this.hr = 95;
  }

  tick() {
    const target = 95 + 0.28 * (this.trainer?.power || 0);
    this.hr += (target - this.hr) * (0.25 / 30); // stała czasowa ~30 s
    this.dispatchEvent(new CustomEvent('data', { detail: { hr: Math.round(this.hr + (Math.random() - 0.5) * 2), t: performance.now() } }));
  }
}
