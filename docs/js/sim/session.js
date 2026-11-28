// Przebieg jazdy: czas, dystans, średnie (moc, prędkość, tętno, kadencja), NP, międzyczasy pętli.
export class RideSession {
  constructor() { this.reset(); }

  reset() {
    Object.assign(this, {
      state: 'idle', // idle | running | paused | finished
      distance: 0,
      trainerDistance: 0, // dystans z prędkości trenażera – tyle zapisze zegarek Garmin
      elapsed: 0,
      movingTime: 0,
      energyJ: 0,
      powerTime: 0,
      powerMax: 0,
      hrSum: 0,
      hrTime: 0,
      hrMax: 0,
      cadSum: 0,
      cadTime: 0,
      npBuf: [],
      npAcc: 0,
      npPow: 0,
      np4Sum: 0,
      np4Count: 0,
      laps: [],
      lapMark: { movingTime: 0, distance: 0, energyJ: 0, powerTime: 0, hrSum: 0, hrTime: 0 },
      startedAt: null,
      finishedAt: null,
    });
  }

  start() { this.state = 'running'; this.startedAt = this.startedAt || Date.now(); }
  pause() { if (this.state === 'running') this.state = 'paused'; }
  resume() { if (this.state === 'paused') this.state = 'running'; }
  finish() { this.state = 'finished'; this.finishedAt = Date.now(); }
  get running() { return this.state === 'running'; }

  update({ dt, power = 0, hr = 0, cadence = 0, speed = 0, trainerSpeed = 0 }) {
    if (this.state !== 'running') return;
    this.elapsed += dt;
    this.distance += speed * dt;
    this.trainerDistance = (this.trainerDistance || 0) + trainerSpeed * dt;
    const moving = speed > 0.3;
    if (moving) {
      this.movingTime += dt;
      this.energyJ += power * dt;
      this.powerTime += dt;
      this.npAcc += dt;
      this.npPow += power * dt;
      if (this.npAcc >= 1) {
        this.npBuf.push(this.npPow / this.npAcc);
        this.npAcc = 0;
        this.npPow = 0;
        if (this.npBuf.length > 30) this.npBuf.shift();
        if (this.npBuf.length === 30) {
          const mean = this.npBuf.reduce((s, x) => s + x, 0) / 30;
          this.np4Sum += mean ** 4;
          this.np4Count++;
        }
      }
    }
    if (power > this.powerMax) this.powerMax = power;
    if (hr > 0) { this.hrSum += hr * dt; this.hrTime += dt; if (hr > this.hrMax) this.hrMax = hr; }
    if (cadence > 0) { this.cadSum += cadence * dt; this.cadTime += dt; }
  }

  get avgPower() { return this.powerTime ? this.energyJ / this.powerTime : 0; }
  get avgSpeed() { return this.movingTime ? this.distance / this.movingTime : 0; } // m/s
  get avgHr() { return this.hrTime ? this.hrSum / this.hrTime : 0; }
  get avgCadence() { return this.cadTime ? this.cadSum / this.cadTime : 0; }
  get np() { return this.np4Count ? (this.np4Sum / this.np4Count) ** 0.25 : this.avgPower; }
  get kj() { return this.energyJ / 1000; }

  /** Zamknięcie pętli – zapis międzyczasu. */
  markLap() {
    const m = this.lapMark;
    const t = this.movingTime - m.movingTime;
    const pt = this.powerTime - m.powerTime;
    const ht = this.hrTime - m.hrTime;
    this.laps.push({
      lap: this.laps.length + 1,
      time: t,
      distance: this.distance - m.distance,
      avgSpeed: t ? (this.distance - m.distance) / t : 0,
      avgPower: pt ? (this.energyJ - m.energyJ) / pt : 0,
      avgHr: ht ? (this.hrSum - m.hrSum) / ht : 0,
    });
    this.lapMark = { movingTime: this.movingTime, distance: this.distance, energyJ: this.energyJ, powerTime: this.powerTime, hrSum: this.hrSum, hrTime: this.hrTime };
  }

  toJSON() {
    const o = {};
    for (const k of Object.keys(this)) o[k] = this[k];
    return o;
  }

  static fromJSON(obj) {
    const s = new RideSession();
    Object.assign(s, obj);
    return s;
  }
}
