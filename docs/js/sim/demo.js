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
 * i dopasowuje kadencję do oporu ustawionego przez aplikację – jak człowiek na trenażerze.
 */
export class DemoTrainer extends DemoDevice {
  constructor() {
    super('Trenażer (demo)');
    this.targetPower = 200;
    this.cadence = 85;
    this.rp = 3.2; // fizyczne przełożenie (np. 45/14)
    this.sim = { grade: 0, cw: 0.15 };
    this.power = 0;
  }

  setSimulation(p) { this.sim = p; }

  tick() {
    const vt = (this.cadence / 60) * this.rp * WHEEL;
    const need = (TRAINER_ASSUMED_MASS * G * (this.sim.grade / 100) + this.sim.cw * vt * vt) * vt;
    const err = (this.targetPower - need) / Math.max(60, this.targetPower);
    this.cadence = Math.max(55, Math.min(115, this.cadence * (1 + 0.05 * err)));
    this.power = Math.max(0, need + (Math.random() - 0.5) * 14);
    this.dispatchEvent(new CustomEvent('data', {
      detail: { power: Math.round(this.power), cadence: Math.round(this.cadence), speedKmh: vt * 3.6, t: performance.now() },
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
