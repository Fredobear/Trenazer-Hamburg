// Dowolna trasa pod jazdę na trenażerze: porządkowanie śladu, rozpoznanie pętli i rodzaju trasy,
// wysokości (z pliku albo z mapy terenu), wygładzenie profilu, zakręty i podjazdy.
import { haversine, cumulative, resampleTrack, splitLaps, cleanElevation, closeLoop, profileStats, detectCorners, findClimbs, trackShape } from './routeMath.js';

export const MAX_LAPS = 10;
export const ELEVATION_API = 'https://api.open-meteo.com/v1/elevation';
export const ELEVATION_CREDIT = 'model terenu Copernicus DEM GLO-90 (program Copernicus UE) przez Open-Meteo.com, CC BY 4.0';

/**
 * Porządkuje punkty: odrzuca błędne współrzędne i powtórzenia, a w zapisie jazdy (z czasem)
 * także „pływanie” GPS na postojach, które dokładałoby fałszywe metry i zakręty.
 */
export function tidyPoints(points) {
  let valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat !== 0 || p.lon !== 0));
  const hasTime = valid.filter((p) => Number.isFinite(p.t)).length > 0.8 * valid.length;
  if (hasTime) valid = dropStops(valid);
  const minGap = hasTime ? 5 : 2;
  const out = [];
  for (const p of valid) {
    const last = out[out.length - 1];
    if (last && haversine(last.lat, last.lon, p.lat, p.lon) < minGap) continue;
    out.push({ lat: p.lat, lon: p.lon, ele: p.ele, t: p.t });
  }
  return { points: out, hasTime };
}

/**
 * Postoje w zapisie jazdy: jeśli przez windowS sekund pozycja zmieniła się o mniej niż radiusM,
 * zawodnik stał (średnio < 0,7 m/s), a punkty to tylko „pływanie” GPS. Z każdego postoju zostaje pierwszy punkt.
 */
function dropStops(pts, { windowS = 30, radiusM = 20 } = {}) {
  const n = pts.length;
  const stopped = new Uint8Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(pts[i].t)) continue;
    if (j < i) j = i;
    while (j < n && !(pts[j].t - pts[i].t >= windowS * 1000)) j++;
    if (j >= n) break;
    if (haversine(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon) < radiusM) stopped.fill(1, i, j + 1);
  }
  return pts.filter((p, i) => !stopped[i] || i === 0 || !stopped[i - 1]);
}

/** Wysokości z pliku: uzupełnia pojedyncze braki; gdy brakuje większości albo wszystkie są równe – brak. */
function prepareElevation(points) {
  const n = points.length;
  let have = 0, mn = Infinity, mx = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.ele)) continue;
    have++;
    if (p.ele < mn) mn = p.ele;
    if (p.ele > mx) mx = p.ele;
  }
  if (have < 0.8 * n) return { ok: false, reason: have ? 'partial' : 'missing' };
  if (mx - mn < 0.05) return { ok: false, reason: 'flat' }; // np. same zera z eksportu bez wysokości
  const cum = cumulative(points);
  let prev = -1;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(points[i].ele)) continue;
    if (prev < 0) for (let k = 0; k < i; k++) points[k].ele = points[i].ele;
    else for (let k = prev + 1; k < i; k++) {
      const t = (cum[k] - cum[prev]) / Math.max(1e-9, cum[i] - cum[prev]);
      points[k].ele = points[prev].ele + t * (points[i].ele - points[prev].ele);
    }
    prev = i;
  }
  for (let k = prev + 1; k < n; k++) points[k].ele = points[prev].ele;
  return { ok: true };
}

/** Tam i z powrotem: druga połowa wraca tą samą drogą (punkty symetryczne względem nawrotu są blisko). */
function isOutAndBack(points) {
  const { points: rs } = resampleTrack(points, 50, { exact: true });
  const n = rs.length;
  if (n < 20) return false;
  let ok = 0, all = 0;
  for (let i = Math.floor(n * 0.05); i < Math.floor(n * 0.45); i++) {
    const a = rs[i], b = rs[n - 1 - i];
    all++;
    if (haversine(a.lat, a.lon, b.lat, b.lon) <= 80) ok++;
  }
  return all > 0 && ok / all >= 0.8;
}

/**
 * Rozpoznanie trasy z odczytanego pliku (routeFile.parseRouteFile). Zwraca opis: rodzaj
 * ('laps' – kilka pętli w pliku, 'loop' – pętla, 'outback' – tam i z powrotem, 'line' – z A do B),
 * liczbę pętli, długości, dostępność wysokości i punkty jednej pętli do dalszej obróbki.
 */
export function analyzeTrack(parsed) {
  const { points, hasTime } = tidyPoints(parsed.points);
  if (points.length < 2) throw new Error('w pliku jest za mało punktów trasy.');
  const length = cumulative(points)[points.length - 1];
  if (length < 300) throw new Error(`trasa jest za krótka (${Math.round(length)} m).`);
  const elev = prepareElevation(points);
  const split = splitLaps(points);
  const lapPoints = split.lapPoints;
  const lapLength = cumulative(lapPoints)[lapPoints.length - 1];
  const a = lapPoints[0], b = lapPoints[lapPoints.length - 1];
  const gap = haversine(a.lat, a.lon, b.lat, b.lon);
  const closed = split.laps > 1 || gap <= Math.max(200, 0.005 * lapLength);
  const kind = split.laps > 1 ? 'laps' : !closed ? 'line' : isOutAndBack(lapPoints) ? 'outback' : 'loop';
  const spacing = length / Math.max(1, points.length - 1);
  const warnings = [];
  if (spacing > 150) warnings.push(`Plik ma mało punktów (średnio co ${Math.round(spacing)} m), więc dystans i zakręty mogą trochę odbiegać od rzeczywistości.`);
  return {
    name: parsed.name, format: parsed.format, kind, closed, laps: split.laps, hasTime,
    points, lapPoints, lapLength, length, gap, spacing, warnings,
    eleOk: elev.ok, eleReason: elev.reason,
  };
}

/** Punkty jednej pętli do pobrania wysokości z mapy terenu (co ≥ 30 m, najwyżej ~2500 punktów). */
export function elevationSamples(analysis, maxPts = 2500) {
  const step = Math.max(30, analysis.lapLength / maxPts);
  return resampleTrack(analysis.lapPoints, step, { exact: true }).points.map((p) => ({ d: p.d, lat: p.lat, lon: p.lon }));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wysokości z darmowego API Open-Meteo (Copernicus DEM, 90 m; do 100 punktów na zapytanie).
 * Wysyłane są wyłącznie współrzędne punktów. Zwraca tablicę wysokości [m] w kolejności punktów.
 */
export async function fetchElevations(points, { fetchImpl = globalThis.fetch, batch = 100, retries = 3, retryMs = 1000, onProgress, signal } = {}) {
  const out = new Array(points.length).fill(NaN);
  for (let i = 0; i < points.length; i += batch) {
    const part = points.slice(i, i + batch);
    const url = `${ELEVATION_API}?latitude=${part.map((p) => p.lat.toFixed(5)).join(',')}&longitude=${part.map((p) => p.lon.toFixed(5)).join(',')}`;
    let values = null;
    let lastErr = null;
    for (let attempt = 0; attempt < retries && !values; attempt++) {
      if (attempt) await wait(retryMs * attempt);
      try {
        const res = await fetchImpl(url, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!Array.isArray(json?.elevation) || json.elevation.length !== part.length) throw new Error('nieoczekiwana odpowiedź');
        values = json.elevation;
      } catch (e) {
        if (signal?.aborted) throw e;
        lastErr = e;
      }
    }
    if (!values) throw new Error(`serwis wysokości nie odpowiada (${lastErr?.message || 'błąd'}). Spróbuj za chwilę.`);
    values.forEach((v, k) => { out[i + k] = Number.isFinite(v) ? v : NaN; });
    onProgress?.(Math.min(points.length, i + batch), points.length);
  }
  // Pojedyncze braki – wartość sąsiada.
  let last = out.find(Number.isFinite);
  if (last === undefined) throw new Error('serwis nie zwrócił wysokości dla tej trasy.');
  for (let i = 0; i < out.length; i++) { if (Number.isFinite(out[i])) last = out[i]; else out[i] = last; }
  return out;
}

function interpolate(samples, ds) {
  const out = new Array(ds.length);
  let j = 0;
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i];
    while (j < samples.length - 2 && samples[j + 1].d < d) j++;
    const a = samples[j], b = samples[Math.min(samples.length - 1, j + 1)];
    const t = b.d > a.d ? Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d))) : 0;
    out[i] = a.ele + (b.ele - a.ele) * t;
  }
  return out;
}

/**
 * Gotowa trasa dla aplikacji (format jak docs/route/hamburg.json): profil jednej pętli co ~25 m,
 * oczyszczony z artefaktów i wygładzony, zakręty do zwolnienia, podjazdy, statystyki.
 * eleSamples: [{ d, ele }] z mapy terenu, gdy plik nie ma wysokości.
 */
export function buildRouteData(analysis, { name = analysis.name, laps = analysis.laps, eleSamples = null, step = 25 } = {}) {
  const { points: rs, total, step: st } = resampleTrack(analysis.lapPoints, step, { exact: true });
  let raw;
  if (eleSamples?.length) raw = interpolate(eleSamples, rs.map((p) => p.d));
  else if (analysis.eleOk) raw = rs.map((p) => p.ele);
  else throw new Error('plik nie ma wysokości – pobierz je z mapy terenu.');
  let ele = cleanElevation(raw, st, { artifacts: 'steep' });
  if (analysis.closed) ele = closeLoop(ele);
  ele = ele.map((e) => Math.round(e * 10) / 10);
  return {
    name: String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Własna trasa',
    laps: analysis.closed ? Math.max(1, Math.min(MAX_LAPS, Math.round(laps) || 1)) : 1,
    closed: analysis.closed,
    kind: analysis.kind,
    step: st,
    lapLength: Math.round(total),
    ele,
    slow: detectCorners(analysis.lapPoints),
    climbs: findClimbs(ele, st),
    shape: trackShape(analysis.lapPoints),
    stats: profileStats(ele, st),
    source: { format: analysis.format, ele: eleSamples?.length ? 'dem' : 'file', added: new Date().toISOString() },
  };
}

/** Kształt trasy do podglądu (ścieżka SVG w polu w × h). */
export function shapePath(points, { w = 100, h = 100, pad = 6, maxPts = 400 } = {}) {
  let lat0 = 0;
  for (const p of points) lat0 += p.lat;
  lat0 /= points.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    const x = p.lon * kx, y = -p.lat;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const sc = Math.min((w - 2 * pad) / Math.max(1e-9, maxX - minX), (h - 2 * pad) / Math.max(1e-9, maxY - minY));
  const ox = (w - (maxX - minX) * sc) / 2, oy = (h - (maxY - minY) * sc) / 2;
  const P = (p) => [ox + (p.lon * kx - minX) * sc, oy + (-p.lat - minY) * sc];
  const every = Math.max(1, Math.ceil(points.length / maxPts));
  let d = '';
  for (let i = 0; i < points.length; i += every) {
    const [x, y] = P(points[i]);
    d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  const end = P(points[points.length - 1]);
  d += `L${end[0].toFixed(1)} ${end[1].toFixed(1)}`;
  return { d, start: P(points[0]), end };
}
