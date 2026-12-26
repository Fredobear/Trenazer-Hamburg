#!/usr/bin/env node
// Ikony aplikacji (PNG) bez zewnętrznych bibliotek: profil trasy w kolorach nachylenia na ciemnym tle,
// jak na wykresach w aplikacji. Użycie: node tools/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'icons');
const BG = [13, 36, 48];
const GREEN = [127, 214, 189];
const YELLOW = [220, 188, 76];
const ORANGE = [224, 114, 44];
const BLUE = [74, 156, 230];
const WHITE = [255, 240, 214];
const LINE = [38, 74, 90];

// Profil (x, y w zakresie 0..1, y w dół): płasko, podjazd, zjazd, płasko – jak pętla w Hamburgu.
const PROFILE = [[0.10, 0.62], [0.26, 0.60], [0.36, 0.52], [0.47, 0.33], [0.53, 0.30], [0.58, 0.36], [0.68, 0.55], [0.80, 0.57], [0.90, 0.55]];
const BASE = 0.74;
const RIDER = [0.415, 0.425];

function profileY(x) {
  for (let i = 1; i < PROFILE.length; i++) {
    const [x0, y0] = PROFILE[i - 1];
    const [x1, y1] = PROFILE[i];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return null;
}

function slopeColor(x) {
  const dx = 0.004;
  const g = (profileY(x - dx) - profileY(x + dx)) / (2 * dx); // dodatnie = pod górę
  if (g > 1.2) return ORANGE;
  if (g > 0.35) return YELLOW;
  if (g < -0.35) return BLUE;
  return GREEN;
}

/** Kolor w punkcie (u, v) ikony; `scale` zmniejsza rysunek (ikona „maskable” ma margines bezpieczeństwa). */
function colorAt(u, v, scale) {
  const x = 0.5 + (u - 0.5) / scale;
  const y = 0.5 + (v - 0.5) / scale;
  const r = 0.042;
  const dr = Math.hypot(x - RIDER[0], y - RIDER[1]);
  if (dr < r) return WHITE;
  if (dr < r + 0.018) return BG; // obwódka wokół kropki
  if (x >= PROFILE[0][0] && x <= PROFILE[PROFILE.length - 1][0]) {
    const top = profileY(x);
    if (y >= top && y <= BASE) return slopeColor(x);
    if (y > BASE + 0.03 && y < BASE + 0.05) return LINE;
  }
  return BG;
}

function render(size, scale) {
  const ss = 4;
  const rgb = Buffer.alloc(size * size * 3);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = colorAt((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size, scale);
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const o = (py * size + px) * 3;
      rgb[o] = Math.round(r / (ss * ss));
      rgb[o + 1] = Math.round(g / (ss * ss));
      rgb[o + 2] = Math.round(b / (ss * ss));
    }
  }
  return rgb;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const x of buf) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bity na kanał
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filtr: brak
    rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(OUT, { recursive: true });
const files = [
  ['apple-touch-icon.png', 180, 1],
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.78],
];
for (const [name, size, scale] of files) {
  const buf = png(size, render(size, scale));
  fs.writeFileSync(path.join(OUT, name), buf);
  console.log(`${name}: ${size}×${size}, ${(buf.length / 1024).toFixed(1)} KB`);
}
