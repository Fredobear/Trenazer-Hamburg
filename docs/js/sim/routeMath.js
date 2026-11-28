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

/** Nachylenia (ułamek, 0.05 = 5%) z różnicy wysokości na odcinku ±halfWinM. */
export function grades(ele, step, halfWinM = 50, maxAbs = 0.15) {
  const h = Math.max(1, Math.round(halfWinM / step));
  const out = new Array(ele.length);
  for (let i = 0; i < ele.length; i++) {
    const a = Math.max(0, i - h), b = Math.min(ele.length - 1, i + h);
    const g = b > a ? (ele[b] - ele[a]) / ((b - a) * step) : 0;
    out[i] = Math.max(-maxAbs, Math.min(maxAbs, g));
  }
  return out;
}

/** Pełny proces: surowe wysokości → wygładzony profil. */
export function cleanElevation(raw, step) {
  const med = median(raw, Math.max(3, (Math.round(150 / step) | 1)));
  const closed = closeDips(med, Math.max(1, Math.round(125 / step)));
  return gaussian(closed, 40 / step);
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

/** Parsowanie GPX (trkpt/rtept) bez zależności – działa na tekście XML. */
export function parseGpx(xml) {
  const pts = [];
  const re = /<(trkpt|rtept)\b([^>]*)>([\s\S]*?)<\/\1>|<(trkpt|rtept)\b([^>]*)\/>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[2] ?? m[5] ?? '';
    const body = m[3] ?? '';
    const lat = parseFloat((attrs.match(/lat\s*=\s*"([^"]+)"/) || [])[1]);
    const lon = parseFloat((attrs.match(/lon\s*=\s*"([^"]+)"/) || [])[1]);
    const eleM = body.match(/<ele>([^<]+)<\/ele>/);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pts.push({ lat, lon, ele: eleM ? parseFloat(eleM[1]) : NaN });
    }
  }
  return pts;
}

/**
 * Wykrywa ślad złożony z kilku identycznych pętli (np. oficjalny GPX z 2 rundami):
 * zwraca punkty pierwszej pętli i liczbę pętli. Gdy pętle się nie powtarzają – cały ślad, laps = 1.
 */
export function splitLaps(points, { tolM = 30 } = {}) {
  const pts = points.filter((p, i, a) => i === 0 || p.lat !== a[i - 1].lat || p.lon !== a[i - 1].lon);
  const cum = cumulative(pts);
  const total = cum[cum.length - 1];
  const s = pts[0];
  let best = { d: Infinity, i: -1 };
  for (let i = 0; i < pts.length; i++) {
    if (cum[i] < 0.3 * total || cum[i] > 0.7 * total) continue;
    const d = haversine(s.lat, s.lon, pts[i].lat, pts[i].lon);
    if (d < best.d) best = { d, i };
  }
  if (best.i < 0 || best.d > tolM) return { lapPoints: pts, laps: 1 };
  const L1 = cum[best.i];
  const laps = Math.round(total / L1);
  if (laps < 2 || Math.abs(total - laps * L1) > 200) return { lapPoints: pts, laps: 1 };
  // Sprawdź, czy kolejna pętla biegnie tym samym śladem.
  let j = best.i;
  for (let i = 0; i <= best.i; i += Math.max(1, Math.floor(best.i / 50))) {
    while (j < pts.length - 1 && cum[j] - L1 < cum[i]) j++;
    if (haversine(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon) > 150) return { lapPoints: pts, laps: 1 };
  }
  return { lapPoints: pts.slice(0, best.i + 1), laps };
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

/**
 * Zamienia punkty GPX na obiekt trasy używany przez aplikację (wymaga wysokości w pliku).
 * Jeśli plik zawiera kilka identycznych pętli, zostaje jedna i ich liczba; inaczej `laps` z argumentu.
 */
export function routeFromPoints(points, { name = 'Własna trasa', laps = 1, step = 25 } = {}) {
  const withEle = points.filter((p) => Number.isFinite(p.ele));
  if (withEle.length < 10) throw new Error('Plik GPX nie zawiera wysokości (ele) albo ma za mało punktów.');
  const split = splitLaps(withEle);
  const lapCount = split.laps > 1 ? split.laps : laps;
  const { points: rs, total, step: st } = resampleTrack(split.lapPoints, step, { exact: true });
  const ele = cleanElevation(rs.map((p) => p.ele), st);
  return {
    name,
    laps: lapCount,
    step: st,
    lapLength: Math.round(total),
    ele: ele.map((e) => Math.round(e * 10) / 10),
    slow: detectCorners(split.lapPoints),
    stats: profileStats(ele, st),
  };
}
