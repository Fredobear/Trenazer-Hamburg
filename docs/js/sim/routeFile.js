// Odczyt plików z trasą bez zewnętrznych bibliotek: GPX (ślad <trk> albo trasa <rte>) i TCX (kurs lub
// aktywność z Garmina). Działa na tekście XML – w przeglądarce i w Node (testy, tools/build-route.mjs).

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const NS = '(?:[\\w.-]+:)?'; // opcjonalny prefiks przestrzeni nazw, np. <gpxtpx:…>

/** Tekst elementu: CDATA, encje (&amp; &#233; &#xE9;), bez znaczników, pojedyncze spacje. */
export function xmlText(s) {
  if (s == null) return '';
  const plain = (t) => t.replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
  let out = '';
  let last = 0;
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
  let m;
  while ((m = re.exec(s))) {
    out += plain(s.slice(last, m.index)) + m[1];
    last = re.lastIndex;
  }
  out += plain(s.slice(last));
  return out.replace(/\s+/g, ' ').trim();
}

/** Zawartość pierwszego elementu `tag` w tekście (lub null). */
function inner(xml, tag) {
  const m = xml.match(new RegExp(`<${NS}${tag}\\b[^>]*>([\\s\\S]*?)</${NS}${tag}\\s*>`));
  return m ? m[1] : null;
}

const num = (s) => {
  const v = s == null ? NaN : parseFloat(String(s).trim());
  return Number.isFinite(v) ? v : NaN;
};
const time = (s) => {
  const v = s ? Date.parse(xmlText(s)) : NaN;
  return Number.isFinite(v) ? v : NaN;
};
// Wysokości spoza zakresu (np. −9999 jako „brak danych”) traktujemy jak brak.
const height = (s) => {
  const v = num(s == null ? s : xmlText(s));
  return v > -500 && v < 9000 ? v : NaN;
};

function gpxPoints(xml, tag) {
  const pts = [];
  const re = new RegExp(`<${NS}${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${NS}${tag}\\s*>)`, 'g');
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1] || '';
    const body = m[2] || '';
    const lat = num((attrs.match(/\blat\s*=\s*["']([^"']+)["']/) || [])[1]);
    const lon = num((attrs.match(/\blon\s*=\s*["']([^"']+)["']/) || [])[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    pts.push({ lat, lon, ele: height(inner(body, 'ele')), t: time(inner(body, 'time')) });
  }
  return pts;
}

function parseGpxDoc(xml) {
  // Gdy plik ma i ślad, i trasę (niektóre programy zapisują oba), bierzemy gęstszy ślad.
  let points = gpxPoints(xml, 'trkpt');
  let kind = 'track';
  if (points.length < 2) { points = gpxPoints(xml, 'rtept'); kind = 'route'; }
  // Nazwa trasy, nie autora: pomijamy <author><name>…</name></author> i podobne zagnieżdżenia.
  const meta = inner(xml, 'metadata')?.replace(new RegExp(`<${NS}(author|copyright|link)\\b[\\s\\S]*?</${NS}\\1\\s*>`, 'g'), '');
  let name = meta ? xmlText(inner(meta, 'name')) : '';
  if (!name) {
    const head = xml.match(new RegExp(`<${NS}${kind === 'track' ? 'trk' : 'rte'}\\b[^>]*>([\\s\\S]*?)<${NS}${kind === 'track' ? 'trkseg' : 'rtept'}\\b`));
    if (head) name = xmlText(inner(head[1], 'name'));
  }
  return { format: 'gpx', kind, name, points };
}

function parseTcxDoc(xml) {
  const points = [];
  const re = new RegExp(`<${NS}Trackpoint\\b[^>]*>([\\s\\S]*?)</${NS}Trackpoint\\s*>`, 'g');
  let m;
  while ((m = re.exec(xml))) {
    const body = m[1];
    const lat = num(inner(body, 'LatitudeDegrees'));
    const lon = num(inner(body, 'LongitudeDegrees'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue; // punkty bez GPS (np. w tunelu)
    points.push({ lat, lon, ele: height(inner(body, 'AltitudeMeters')), t: time(inner(body, 'Time')) });
  }
  const course = inner(xml, 'Course');
  const name = course ? xmlText(inner(course, 'Name')) : '';
  return { format: 'tcx', kind: course ? 'route' : 'track', name, points };
}

export class RouteFileError extends Error {}

/** Nazwa z nazwy pliku: bez rozszerzenia, podkreślenia jako spacje. */
export function nameFromFile(fileName = '') {
  return String(fileName).replace(/^.*[\\/]/, '').replace(/\.(gpx|tcx|xml)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Rozpoznaje i odczytuje plik trasy. Zwraca { format: 'gpx'|'tcx', kind: 'track'|'route', name, points: [{lat, lon, ele, t}] }
 * (ele / t = NaN, gdy brak). Dla nieobsługiwanych formatów rzuca RouteFileError z polskim opisem.
 */
export function parseRouteFile(text, fileName = '') {
  const head = text.slice(0, 4000);
  if (/<kml\b/i.test(head)) throw new RouteFileError('to plik KML (Google Maps/Earth). Wyeksportuj trasę jako GPX.');
  let res;
  if (new RegExp(`<${NS}gpx\\b`, 'i').test(head) || new RegExp(`<${NS}(trkpt|rtept)\\b`).test(text)) res = parseGpxDoc(text);
  else if (/TrainingCenterDatabase/.test(head) || new RegExp(`<${NS}Trackpoint\\b`).test(text)) res = parseTcxDoc(text);
  else throw new RouteFileError('nie rozpoznano pliku. Potrzebny plik GPX (ślad lub trasa) albo TCX.');
  if (res.points.length < 2) throw new RouteFileError('w pliku nie ma punktów trasy (współrzędnych).');
  res.name = (res.name || nameFromFile(fileName) || 'Własna trasa').slice(0, 80);
  return res;
}

/**
 * Bajty pliku → tekst. Rozpoznaje pliki binarne (FIT, ZIP/KMZ, GZIP) i dekoduje w kodowaniu
 * podanym w nagłówku XML (np. ISO-8859-2), domyślnie UTF-8.
 */
export function decodeRouteFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, Math.min(b.length, to)));
  if (b.length > 12 && ascii(8, 12) === '.FIT') throw new RouteFileError('to plik FIT. Wyeksportuj trasę jako GPX (w Garmin Connect: Eksportuj GPX).');
  if (b[0] === 0x50 && b[1] === 0x4b) throw new RouteFileError('to spakowany plik (ZIP/KMZ). Rozpakuj go albo wyeksportuj trasę jako GPX.');
  if (b[0] === 0x1f && b[1] === 0x8b) throw new RouteFileError('to spakowany plik (.gz). Rozpakuj go i wczytaj sam plik GPX.');
  const enc = (ascii(0, 200).match(/encoding\s*=\s*["']([\w.:-]+)["']/i) || [])[1];
  let decoder;
  try { decoder = new TextDecoder(enc || 'utf-8'); } catch { decoder = new TextDecoder('utf-8'); }
  return decoder.decode(b).replace(/^﻿/, '');
}

/** Zgodność wstecz: same punkty z pliku GPX. */
export function parseGpx(xml) {
  return parseGpxDoc(xml).points;
}
