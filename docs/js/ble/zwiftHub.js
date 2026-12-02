// Natywne wirtualne biegi trenażera – protokół Zwift („Ride On”), którego Zwift i Rouvy używają
// z trenażerami Zwift Cog (Wahoo KICKR CORE 2, Zwift Hub i in.). Aplikacja podaje przełożenie,
// a trenażer sam, od razu, przelicza opór. Dlatego zmiana biegu działa natychmiast, jak w Rouvy.
//
// Format znany z publicznych projektów open source (qdomyos-zwift, SHIFTR, Kickr-Virtual-Shifting):
//  - usługa 0xFC82 (starsze urządzenia: 00000001-19ca-4651-86e5-fa29dcdd09d1),
//    00000003-… polecenia (zapis bez odpowiedzi), 00000004-… odpowiedzi (wskazania), 00000002-… dane (powiadomienia),
//  - uzgodnienie: „RideOn” + 02 01, trenażer odpowiada „RideOn” + 02 00,
//  - polecenie = bajt 0x04 + protobuf HubCommand:
//      pole 3 PowerTarget [W] – trenażer sam trzyma tę moc (tryb ERG, treningi mocy),
//      pole 4 SimulationParam { 1: wiatr, 2: nachylenie ×100 [%] (sint32), 3: Cw ×10000 [kg/m], 4: Crr ×100000 }
//      pole 5 PhysicalParam   { 2: przełożenie ×10000, 4: masa roweru ×100 [kg], 5: masa zawodnika ×100 [kg] }
//  - od trenażera: 0x03 dane jazdy { 1: moc, 2: kadencja, 3: prędkość ×100, 4: tętno },
//    0x3C stan (m.in. przyjęte przełożenie), 0x2A komunikat tekstowy.
import { bytesOf, readVarint } from './bytes.js';

export const HUB_SERVICE = '0000fc82-0000-1000-8000-00805f9b34fb';
export const HUB_SERVICE_OLD = '00000001-19ca-4651-86e5-fa29dcdd09d1';
export const HUB_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1';
export const HUB_SYNC_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1';
export const HUB_SYNC_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';

const RIDE_ON = [0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]; // "RideOn"
export const HELLO = new Uint8Array([...RIDE_ON, 0x02, 0x01]); // tak wita się Zwift
export const HELLO_SHORT = new Uint8Array(RIDE_ON); // tak wita się Rouvy
export const INFO_REQUEST = new Uint8Array([0x41, 0x08, 0x05]);
export const STATUS_REQUEST = new Uint8Array([0x00, 0x08, 0x88, 0x04]); // trenażer odsyła aktualne przełożenie

const GEAR_STATUS_ID = 520; // 0x08 0x88 0x04 – identyfikator odpowiedzi z przełożeniem

/** Liczba całkowita ≥ 0 jako varint (protobuf). */
export function varint(n) {
  let v = Math.max(0, Math.round(Number(n) || 0));
  const out = [];
  while (v >= 128) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
  return out;
}

/** Kodowanie ZigZag (sint32): 0 → 0, −1 → 1, 1 → 2, −2 → 3 … */
export const zigzag = (n) => { const v = Math.round(Number(n) || 0); return v >= 0 ? 2 * v : -2 * v - 1; };

const vField = (num, value) => [num * 8, ...varint(value)];
const lenField = (num, inner) => [num * 8 + 2, ...varint(inner.length), ...inner];

/** Przełożenie (i opcjonalnie masy) – PhysicalParam. */
export function physicalCommand({ ratio, bikeKg, riderKg }) {
  const inner = vField(2, ratio * 10000);
  if (bikeKg > 0) inner.push(...vField(4, bikeKg * 100));
  if (riderKg > 0) inner.push(...vField(5, riderKg * 100));
  return new Uint8Array([0x04, ...lenField(5, inner)]);
}

/** Nachylenie [%] (i opcjonalnie wiatr, Cw [kg/m], Crr) – SimulationParam. */
export function simulationCommand({ grade = 0, wind, cw, crr }) {
  const inner = [];
  if (wind != null) inner.push(...vField(1, zigzag(wind)));
  inner.push(...vField(2, zigzag(grade * 100)));
  if (cw != null) inner.push(...vField(3, cw * 10000));
  if (crr != null) inner.push(...vField(4, crr * 100000));
  return new Uint8Array([0x04, ...lenField(4, inner)]);
}

/** Stała moc [W] – tryb ERG (HubCommand pole 3, PowerTarget). Po ERG trenażer dostaje znów pełną konfigurację symulacji. */
export function powerTargetCommand(watts) {
  return new Uint8Array([0x04, ...vField(3, Math.max(0, Math.min(4000, Math.round(Number(watts) || 0))))]);
}

/** Pola protobuf jednego poziomu: [{ field, wire, value }] lub [{ field, wire, bytes }]. */
export function protoFields(b, start = 0, end = b.length) {
  const out = [];
  let i = start;
  while (i < end) {
    const tag = readVarint(b, i);
    if (!tag || tag.next > end) break;
    i = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value % 8;
    if (wire === 0) {
      const v = readVarint(b, i);
      if (!v || v.next > end) break;
      out.push({ field, wire, value: v.value });
      i = v.next;
    } else if (wire === 2) {
      const len = readVarint(b, i);
      if (!len || len.next + len.value > end) break;
      out.push({ field, wire, bytes: b.subarray(len.next, len.next + len.value) });
      i = len.next + len.value;
    } else if (wire === 5) {
      i += 4;
    } else if (wire === 1) {
      i += 8;
    } else {
      break;
    }
  }
  return out;
}

function asText(bytes) {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  if (end < 1) return null;
  for (let i = 0; i < end; i++) if (bytes[i] < 0x20 || bytes[i] > 0x7e) return null;
  return String.fromCharCode(...bytes.subarray(0, end));
}

/** Teksty zapisane w (zagnieżdżonych) polach protobuf – do dziennika. */
function texts(b, depth = 0, out = []) {
  for (const f of protoFields(b)) {
    if (f.wire !== 2 || !f.bytes.length) continue;
    const s = asText(f.bytes);
    if (s) out.push(s);
    else if (depth < 4) texts(f.bytes, depth + 1, out);
  }
  return out;
}

const first = (fields, num, wire) => fields.find((f) => f.field === num && f.wire === wire);

/** Rozpoznanie wiadomości od trenażera. */
export function parseHubMessage(input) {
  const b = bytesOf(input);
  if (!b.length) return { type: 'empty' };
  if (b.length >= 6 && RIDE_ON.every((x, i) => b[i] === x)) return { type: 'rideOn' };
  const body = b.subarray(1);
  if (b[0] === 0x03) {
    const f = protoFields(body);
    const v = (n) => first(f, n, 0)?.value;
    return { type: 'riding', power: v(1), cadence: v(2), speedX100: v(3), hr: v(4) };
  }
  if (b[0] === 0x3c) {
    const top = protoFields(body);
    const inner = first(top, 2, 2)?.bytes;
    const block = inner && first(protoFields(inner), 1, 2)?.bytes;
    const ratio = block && first(protoFields(block), 8, 0)?.value;
    if (first(top, 1, 0)?.value === GEAR_STATUS_ID && ratio != null) return { type: 'gear', ratio: ratio / 10000 };
    return { type: 'info', text: texts(body).join(' / ') };
  }
  if (b[0] === 0x2a) return { type: 'text', text: texts(body).join(' / ') };
  return { type: 'unknown' };
}
