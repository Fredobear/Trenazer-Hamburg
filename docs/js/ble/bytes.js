// Pomocnicze funkcje bajtowe dla Bluetooth.

/** Pełny 128-bitowy UUID dla krótkiego (16-bit) identyfikatora Bluetooth SIG. */
export const uuid16 = (n) => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;

/** Bajty z DataView / ArrayBuffer / tablicy. */
export function bytesOf(input) {
  if (input instanceof DataView) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof Uint8Array) return input;
  return new Uint8Array(input);
}

export function toHex(input) {
  return Array.from(bytesOf(input), (x) => x.toString(16).padStart(2, '0')).join(' ');
}

/** Odczyt liczby varint (protobuf). Bez operacji bitowych, więc działa dla uint32. */
export function readVarint(bytes, offset) {
  let result = 0;
  let mult = 1;
  let i = offset;
  while (i < bytes.length) {
    const b = bytes[i++];
    result += (b & 0x7f) * mult;
    if ((b & 0x80) === 0) return { value: result, next: i };
    mult *= 128;
    if (mult > 2 ** 49) break;
  }
  return null;
}

/** Pola varint wiadomości protobuf: Map(numer pola → wartość). Inne typy pomija. */
export function protoVarints(bytes, start = 0) {
  const fields = new Map();
  let i = start;
  while (i < bytes.length) {
    const tag = readVarint(bytes, i);
    if (!tag) break;
    i = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value % 8;
    if (wire === 0) {
      const v = readVarint(bytes, i);
      if (!v) break;
      fields.set(field, v.value);
      i = v.next;
    } else if (wire === 2) {
      const len = readVarint(bytes, i);
      if (!len) break;
      i = len.next + len.value;
    } else if (wire === 5) {
      i += 4;
    } else if (wire === 1) {
      i += 8;
    } else {
      break;
    }
  }
  return fields;
}

/** Czy bit `n` liczby (do 2^53) jest ustawiony. */
export const bitSet = (value, n) => Math.floor(value / 2 ** n) % 2 === 1;

export function writeWithResponse(ch, data) {
  if (typeof ch.writeValueWithResponse === 'function') return ch.writeValueWithResponse(data);
  return ch.writeValue(data);
}

export function writeWithoutResponse(ch, data) {
  const p = ch.properties;
  if (typeof ch.writeValueWithoutResponse === 'function' && (!p || p.writeWithoutResponse)) return ch.writeValueWithoutResponse(data);
  if (typeof ch.writeValueWithResponse === 'function' && p?.write) return ch.writeValueWithResponse(data);
  return ch.writeValue(data);
}
