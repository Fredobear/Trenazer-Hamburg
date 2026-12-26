// Czyste funkcje geometrii i profilu trasy – wspólne dla aplikacji (przeglądarka)
// i dla skryptu tools/build-route.mjs (Node).

const R_EARTH = 6371008.8;
const toRad = (x) => (x * Math.PI) / 180;

/** Odległość po kuli w metrach. */
export function haversine(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Skumulowane odległości dla listy punktów {lat, lon}. */
export function cumulative(points) {
  const d = new Array(points.length);
  d[0] = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    d[i] = d[i - 1] + haversine(a.lat, a.lon, b.lat, b.lon);
  }
  return d;
}

/**
 * Próbkowanie śladu co `step` metrów (interpolacja liniowa).
 * Punkty wejściowe: {lat, lon, ele?}. Zwraca {points: {d, lat, lon, ele?}[], total, step}.
 * exact = true: krok lekko dopasowany tak, by ostatnia próbka wypadła dokładnie na końcu śladu.
 */
export function resampleTrack(points, step, { exact = false } = {}) {
  if (points.length < 2) throw new Error('Za mało punktów trasy');
  const cum = cumulative(points);
  const total = cum[cum.length - 1];
  if (exact) step = total / Math.max(1, Math.round(total / step));
  const out = [];
  let j = 1;
  const hasEle = points.every((p) => Number.isFinite(p.ele));
  for (let d = 0; d <= total + 1e-6; d += step) {
    while (j < cum.length - 1 && cum[j] < d) j++;
    const d0 = cum[j - 1], d1 = cum[j];
    const t = d1 > d0 ? Math.min(1, Math.max(0, (d - d0) / (d1 - d0))) : 0;
    const a = points[j - 1], b = points[j];
    const p = { d, lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
    if (hasEle) p.ele = a.ele + (b.ele - a.ele) * t;
    out.push(p);
  }
  return { points: out, total, step };
}

/** Filtr medianowy (okno nieparzyste, w próbkach). */
export function median(arr, win) {
  const h = Math.floor(win / 2);
  const out = new Array(arr.length);
  const buf = [];
  for (let i = 0; i < arr.length; i++) {
    buf.length = 0;
    for (let k = i - h; k <= i + h; k++) buf.push(arr[Math.min(arr.length - 1, Math.max(0, k))]);
    buf.sort((x, y) => x - y);
    out[i] = buf[h];
  }
  return out;
}

function minMaxFilter(arr, h, useMax) {
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let v = useMax ? -Infinity : Infinity;
    for (let k = Math.max(0, i - h); k <= Math.min(arr.length - 1, i + h); k++) {
      v = useMax ? Math.max(v, arr[k]) : Math.min(v, arr[k]);
    }
    out[i] = v;
  }
  return out;
}

/**
 * Domknięcie morfologiczne – wypełnia wąskie „dołki” (np. most nad wodą,
 * gdzie model terenu pokazuje poziom wody zamiast jezdni).
 */
export function closeDips(arr, halfWinPts) {
  return minMaxFilter(minMaxFilter(arr, halfWinPts, true), halfWinPts, false);
}

/** Wygładzanie gaussowskie (sigma w próbkach). */
export function gaussian(arr, sigmaPts) {
  if (sigmaPts <= 0) return arr.slice();
  const h = Math.ceil(sigmaPts * 3);
  const w = [];
  for (let k = -h; k <= h; k++) w.push(Math.exp(-(k * k) / (2 * sigmaPts * sigmaPts)));
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let s = 0, ws = 0;
    for (let k = -h; k <= h; k++) {
      const idx = i + k;
      if (idx < 0 || idx >= arr.length) continue;
      s += arr[idx] * w[k + h];
      ws += w[k + h];
    }
    out[i] = s / ws;
  }
  return out;
}

/** Ograniczenie nachylenia trasy (ułamek): ścianki do 20% jak w realu; resztę ogranicza sam trenażer. */
export const MAX_GRADE = 0.20;

/** Nachylenia (ułamek, 0.05 = 5%) z różnicy wysokości na odcinku ±halfWinM. */
export function grades(ele, step, halfWinM = 50, maxAbs = MAX_GRADE) {
  const h = Math.max(1, Math.round(halfWinM / step));
  const out = new Array(ele.length);
  for (let i = 0; i < ele.length; i++) {
    const a = Math.max(0, i - h), b = Math.min(ele.length - 1, i + h);
    const g = b > a ? (ele[b] - ele[a]) / ((b - a) * step) : 0;
    out[i] = Math.max(-maxAbs, Math.min(maxAbs, g));
  }
  return out;
}

/** Otwarcie morfologiczne – ścina wąskie „garby” (np. tunel albo las w modelu terenu). */
export function openBumps(arr, halfWinPts) {
  return minMaxFilter(minMaxFilter(arr, halfWinPts, false), halfWinPts, true);
}

/** Przyjmuje poprawkę `cand` tylko w miejscach, gdzie ściany są nierealnie strome (> steep na 50 m). */
function acceptSteep(base, cand, step, steep) {
  const out = base.slice();
  const k = Math.max(1, Math.round(50 / step));
  for (let i = 0; i < base.length;) {
    if (Math.abs(cand[i] - base[i]) < 0.3) { i++; continue; }
    let j = i;
    while (j + 1 < base.length && Math.abs(cand[j + 1] - base[j + 1]) >= 0.3) j++;
    let maxG = 0;
    for (let a = Math.max(0, i - k); a + k <= Math.min(base.length - 1, j + k); a++) {
      maxG = Math.max(maxG, Math.abs(base[a + k] - base[a]) / (k * step));
    }
    if (maxG > steep) for (let x = i; x <= j; x++) out[x] = cand[x];
    i = j + 1;
  }
  return out;
}

/**
 * Artefakty wysokości z map terenu: wąski „dołek” (most nad doliną albo wodą – mapa pokazuje dno)
 * i wąski „garb” (tunel, las). Usuwane tylko tam, gdzie ściany są nierealnie strome; prawdziwe
 * doliny i pagórki o drogowych nachyleniach zostają bez zmian.
 */
export function removeArtifacts(arr, step, { halfWinM = 125, steep = 0.12 } = {}) {
  const h = Math.max(1, Math.round(halfWinM / step));
  const filled = acceptSteep(arr, closeDips(arr, h), step, steep);
  return acceptSteep(filled, openBumps(filled, h), step, steep);
}

/**
 * Pełny proces: surowe wysokości → wygładzony profil.
 * artifacts: 'dips' – wypełnia każdy wąski dołek (płaski Hamburg), 'steep' – tylko nierealnie strome
 * dołki i garby (dowolne trasy, także górskie).
 */
export function cleanElevation(raw, step, { artifacts = 'dips' } = {}) {
  const med = median(raw, Math.max(3, (Math.round(150 / step) | 1)));
  const h = Math.max(1, Math.round(125 / step));
  const fixed = artifacts === 'steep' ? removeArtifacts(med, step) : closeDips(med, h);
  return gaussian(fixed, 40 / step);
}

/** Pętla: koniec na tej samej wysokości co start (różnica, np. dryf barometru, rozłożona równo). */
export function closeLoop(ele) {
  const n = ele.length;
  if (n < 2) return ele.slice();
  const diff = ele[0] - ele[n - 1];
  return ele.map((e, i) => e + (diff * i) / (n - 1));
}

/**
 * Podjazdy: odcinki o nachyleniu ≥ minGrade, sklejane przez krótkie wypłaszczenia (do mergeM,
 * spadek ≤ maxDipM), zostają te o długości ≥ minLen, średnio ≥ minAvg i „punktach” (m × %) ≥ minScore.
 * Zwraca [{ start, length, gain, grade }] (metry, ułamek).
 */
export function findClimbs(ele, step, { minGrade = 0.02, mergeM = 150, maxDipM = 5, minLen = 300, minAvg = 0.03, minScore = 1000 } = {}) {
  const g = grades(ele, step);
  const segs = [];
  let s = -1;
  for (let i = 0; i <= g.length; i++) {
    const up = i < g.length && g[i] >= minGrade;
    if (up && s < 0) s = i;
    else if (!up && s >= 0) { segs.push([s, i - 1]); s = -1; }
  }
  const merged = [];
  for (const seg of segs) {
    const last = merged[merged.length - 1];
    if (last && (seg[0] - last[1]) * step <= mergeM) {
      let low = Infinity;
      for (let k = last[1]; k <= seg[0]; k++) low = Math.min(low, ele[k]);
      if (ele[last[1]] - low <= maxDipM) { last[1] = seg[1]; continue; }
    }
    merged.push([...seg]);
  }
  return merged
    .map(([a, b]) => {
      const length = (b - a) * step;
      const gain = ele[b] - ele[a];
      return { start: Math.round(a * step), length: Math.round(length), gain: Math.round(gain), grade: length > 0 ? Math.round((gain / length) * 1000) / 1000 : 0 };
    })
    .filter((c) => c.length >= minLen && c.grade >= minAvg && c.length * c.grade * 100 >= minScore);
}

/** Statystyki profilu. */
export function profileStats(ele, step) {
  let gain = 0, loss = 0;
  for (let i = 1; i < ele.length; i++) {
    const dz = ele[i] - ele[i - 1];
    if (dz > 0) gain += dz; else loss -= dz;
  }
  const g = grades(ele, step);
  return {
    length: (ele.length - 1) * step,
    gain: Math.round(gain),
    loss: Math.round(loss),
    minEle: Math.round(Math.min(...ele) * 10) / 10,
    maxEle: Math.round(Math.max(...ele) * 10) / 10,
    maxGrade: Math.round(Math.max(...g) * 1000) / 10,
    minGrade: Math.round(Math.min(...g) * 1000) / 10,
  };
}

// Odczyt plików GPX/TCX jest w routeFile.js; tu zgodność wstecz dla tools/build-route.mjs.
export { parseGpx } from './routeFile.js';

/** Punkt na śladzie w odległości d [m] od jego początku (interpolacja; cum = cumulative(points)). */
export function pointAt(points, cum, d) {
  let lo = 0, hi = cum.length - 1;
  if (d <= 0) return points[0];
  if (d >= cum[hi]) return points[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const t = cum[hi] > cum[lo] ? (d - cum[lo]) / (cum[hi] - cum[lo]) : 0;
  const a = points[lo], b = points[hi];
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/**
 * Wykrywa ślad złożony z kilku pętli (np. oficjalny GPX z 2 rundami, zapis jazdy na rundach):
 * zwraca punkty pierwszej pętli i liczbę pętli. Pętla = powrót w pobliże startu (≤ tolM), kolejne
 * okrążenia o podobnej długości i tym samym przebiegu. Inaczej cały ślad i laps = 1.
 */
export function splitLaps(points, { tolM = 40, awayM = 300, lenTol = 0.03, pathTolM = 150 } = {}) {
  const pts = points.filter((p, i, a) => i === 0 || p.lat !== a[i - 1].lat || p.lon !== a[i - 1].lon);
  const single = { lapPoints: pts, laps: 1 };
  if (pts.length < 10) return single;
  const cum = cumulative(pts);
  const total = cum[cum.length - 1];
  const s = pts[0];
  const dist = pts.map((p) => haversine(s.lat, s.lon, p.lat, p.lon));
  // Przejazdy obok startu: najbliższy punkt każdego powrotu po oddaleniu się o ponad awayM.
  const cuts = [0];
  let away = false, bi = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = dist[i];
    if (!away) { if (d > awayM) away = true; continue; }
    if (d <= tolM) { if (bi < 0 || d < dist[bi]) bi = i; } else if (bi >= 0) { cuts.push(bi); bi = -1; away = d > awayM; }
  }
  if (bi >= 0) cuts.push(bi);
  if (cuts.length < 2) return single;
  const segs = [];
  for (let k = 0; k + 1 < cuts.length; k++) segs.push([cuts[k], cuts[k + 1]]);
  const L1 = cum[segs[0][1]];
  const okLen = (len) => Math.abs(len - L1) <= Math.max(300, lenTol * L1);
  const last = cuts[cuts.length - 1];
  const tail = total - cum[last];
  if (tail > Math.max(150, 0.01 * L1)) {
    if (!okLen(tail)) return single; // na końcu dojazd do mety spoza pętli – to nie same pętle
    segs.push([last, pts.length - 1]); // ostatnia runda kończy się tuż przed startem
  }
  if (segs.length < 2 || segs.some(([a, b]) => !okLen(cum[b] - cum[a]))) return single;
  for (let k = 1; k < segs.length; k++) {
    const [a, b] = segs[k];
    const len = cum[b] - cum[a];
    for (let f = 0.02; f < 0.99; f += 0.02) {
      const p = pointAt(pts, cum, f * L1);
      const q = pointAt(pts, cum, cum[a] + f * len);
      if (haversine(p.lat, p.lon, q.lat, q.lon) > pathTolM) return single;
    }
  }
  return { lapPoints: pts.slice(0, segs[0][1] + 1), laps: segs.length };
}

// ---------- Kształt trasy do mapy ----------
/** Linia jako zwięzły tekst („encoded polyline”, dokładność 1e-5° ≈ 1 m): różnice między kolejnymi punktami. */
export function encodeLine(points) {
  const enc = (v) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>= 5; }
    return s + String.fromCharCode(n + 63);
  };
  let out = '', pLat = 0, pLon = 0;
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5), lon = Math.round(p.lon * 1e5);
    out += enc(lat - pLat) + enc(lon - pLon);
    pLat = lat;
    pLon = lon;
  }
  return out;
}

export function decodeLine(str) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let n = 0, shift = 0, b;
    do { b = str.charCodeAt(i++) - 63; n |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < str.length);
    return n & 1 ? ~(n >> 1) : n >> 1;
  };
  while (i < str.length) {
    lat += next();
    lon += next();
    out.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return out;
}

/** Kształt jednej pętli: punkty co równy odcinek (najwyżej ~maxPts), więc miejsce na mapie = dystans / step. */
export function trackShape(points, { maxPts = 1200, minStep = 25 } = {}) {
  const total = cumulative(points).at(-1);
  const rs = resampleTrack(points, Math.max(minStep, total / maxPts), { exact: true });
  return { step: Math.round(rs.step * 1000) / 1000, line: encodeLine(rs.points) };
}

const DEG = Math.PI / 180;

/** Kierunek (azymut) odcinka a→b w stopniach. */
function bearing(a, b) {
  const y = Math.sin((b.lon - a.lon) * DEG) * Math.cos(b.lat * DEG);
  const x = Math.cos(a.lat * DEG) * Math.sin(b.lat * DEG) - Math.sin(a.lat * DEG) * Math.cos(b.lat * DEG) * Math.cos((b.lon - a.lon) * DEG);
  return (Math.atan2(y, x) / DEG + 360) % 360;
}

/**
 * Bezpieczna prędkość [km/h] w zakręcie o kącie skrętu `deg`: najszerszy łuk, jaki mieści się
 * na jezdni szerokości `roadWidth` (R = w / (1 − cos(θ/2))), przy przyspieszeniu bocznym `latAcc` [m/s²].
 * 90° → ~30 km/h, 120° → ~23 km/h, nawrót 180° → ~16 km/h.
 */
export function cornerSpeed(deg, { roadWidth = 5, latAcc = 4 } = {}) {
  const R = roadWidth / Math.max(1e-6, 1 - Math.cos((deg / 2) * DEG));
  return Math.sqrt(latAcc * R) * 3.6;
}

/**
 * Ostre zakręty i nawroty – miejsca, w których na prawdziwej trasie trzeba zwolnić.
 * Kąt skrętu = różnica kierunku 10–40 m przed punktem i 10–40 m za nim (ślad co 5 m);
 * zostają zakręty, przy których bezpieczna prędkość < maxKmh. Zwraca [{ d, vmax, deg }].
 */
export function detectCorners(points, { step = 5, nearM = 10, farM = 40, minDeg = 60, maxKmh = 38, mergeM = 40 } = {}) {
  const { points: rs, step: st } = resampleTrack(points, step, { exact: true });
  const k1 = Math.max(1, Math.round(nearM / st));
  const k2 = Math.max(k1 + 1, Math.round(farM / st));
  const defl = new Float64Array(rs.length);
  for (let i = k2; i < rs.length - k2; i++) {
    let d = Math.abs(bearing(rs[i - k2], rs[i - k1]) - bearing(rs[i + k1], rs[i + k2]));
    if (d > 180) d = 360 - d;
    defl[i] = d;
  }
  const found = [];
  for (let i = 1; i < rs.length - 1; i++) {
    if (defl[i] < minDeg || defl[i] < defl[i - 1] || defl[i] < defl[i + 1]) continue;
    const last = found[found.length - 1];
    if (last && rs[i].d - last.d < mergeM) {
      if (defl[i] > last.deg) { last.d = rs[i].d; last.deg = defl[i]; }
      continue;
    }
    found.push({ d: rs[i].d, deg: defl[i] });
  }
  return found
    .map((f) => ({ d: Math.round(f.d), vmax: Math.round(cornerSpeed(f.deg)), deg: Math.round(f.deg) }))
    .filter((c) => c.vmax < maxKmh);
}
