// Pulsometr przez standard Bluetooth Heart Rate (0x180D) – np. Garmin HRM-Pro Plus / HRM 600.
import { BleDevice } from './device.js';
import { uuid16, bytesOf } from './bytes.js';

const HR_SERVICE = uuid16(0x180d);
const HR_MEASUREMENT = uuid16(0x2a37);

/** Tętno z charakterystyki Heart Rate Measurement (0x2A37). */
export function parseHeartRate(input) {
  const b = bytesOf(input);
  if (b.length < 2) return 0;
  return (b[0] & 0x01) ? (b[1] | (b[2] << 8)) : b[1];
}

export class HeartRateMonitor extends BleDevice {
  constructor() { super('Pulsometr'); }

  requestOptions() {
    return { filters: [{ services: [HR_SERVICE] }], optionalServices: [HR_SERVICE, uuid16(0x180f)] };
  }

  async setup(server) {
    const svc = await server.getPrimaryService(HR_SERVICE);
    const ch = await svc.getCharacteristic(HR_MEASUREMENT);
    await ch.startNotifications();
    this.listen(ch, (v) => {
      const hr = parseHeartRate(v);
      if (hr > 0) this.dispatchEvent(new CustomEvent('data', { detail: { hr, t: performance.now() } }));
    });
  }
}
