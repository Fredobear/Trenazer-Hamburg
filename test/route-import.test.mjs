import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseRouteFile, decodeRouteFile, RouteFileError, nameFromFile } from '../docs/js/sim/routeFile.js';
import { tidyPoints, analyzeTrack, buildRouteData, elevationSamples, fetchElevations, shapePath, ELEVATION_API } from '../docs/js/sim/routeImport.js';
import { cleanElevation, findClimbs, cumulative, splitLaps, MAX_GRADE } from '../docs/js/sim/routeMath.js';
import { Route } from '../docs/js/sim/route.js';
import { RouteLibrary, sparkline } from '../docs/js/routeLibrary.js';

// ---------- Pomocnicze: ślady w metrach wokół punktu bazowego ----------
const LAT0 = 47.2, LON0 = 11.4;
const N = 1 / 111195; // stopień szerokości na metr
const E = N / Math.cos((LAT0 * Math.PI) / 180);
const at = (n, e, ele = NaN) => ({ lat: LAT0 + n * N, lon: LON0 + e * E, ele });

/** Ślad po łamanej (narożniki w metrach [północ, wschód]) co `step` m; wysokość = eleFn(dystans). */
function track(corners, step = 10, eleFn = () => NaN) {
  const pts = [];
  let d = 0;
  for (let k = 1; k < corners.length; k++) {
    const [n0, e0] = corners[k - 1], [n1, e1] = corners[k];
    const len = Math.hypot(n1 - n0, e1 - e0);
    const nSeg = Math.max(1, Math.round(len / step));
    for (let i = k === 1 ? 0 : 1; i <= nSeg; i++) {
      const t = i / nSeg;
      pts.push(at(n0 + (n1 - n0) * t, e0 + (e1 - e0) * t, eleFn(d + len * t)));
    }
    d += len;
  }
  return pts;
}

const SQUARE = [[0, 0], [500, 0], [500, 500], [0, 500], [0, 0]]; // pętla 2 km
const parsed = (points, name = 'Test') => ({ format: 'gpx', kind: 'track', name, points });

function gpx(pts, { trkName = '', meta = '', extra = '' } = {}) {
  const tp = pts.map((p) => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">` +
    `${Number.isFinite(p.ele) ? `<ele>${p.ele.toFixed(1)}</ele>` : ''}${p.t ? `<time>${new Date(p.t).toISOString()}</time>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">` +
    `${meta ? `<metadata>${meta}</metadata>` : ''}${extra}<trk>${trkName ? `<name>${trkName}</name>` : ''}<trkseg>${tp}</trkseg></trk></gpx>`;
}
const bytes = (s) => new TextEncoder().encode(s);

function memoryStore(limit = Infinity) {
  const m = new Map();
  return {
    m,
    load: (k, fb) => (m.has(k) ? JSON.parse(m.get(k)) : fb),
    save: (k, v) => {
      const s = JSON.stringify(v);
      let size = s.length;
      for (const [key, val] of m) if (key !== k) size += val.length;
      if (size > limit) return false;
      m.set(k, s);
      return true;
    },
    remove: (k) => m.delete(k),
  };
}

// ---------- Odczyt plików ----------
test('GPX: nazwa trasy z metadanych (nie autora), encje; ślad ma pierwszeństwo przed <rte>', () => {
  const pts = track([[0, 0], [1000, 0]], 20, (d) => 100 + d * 0.02);
  const rte = `<rte><name>Inna</name>${pts.slice(0, 5).map((p) => `<rtept lat="${p.lat}" lon="${p.lon}"/>`).join('')}</rte>`;
  const xml = gpx(pts, { meta: '<author><name>Jan Kowalski</name></author><name>Wy&#347;cig &amp; Co</name>', extra: rte });
  const r = parseRouteFile(decodeRouteFile(bytes(xml)), 'plik.gpx');
  assert.equal(r.format, 'gpx');
  assert.equal(r.kind, 'track');
  assert.equal(r.name, 'Wyścig & Co');
  assert.equal(r.points.length, pts.length);
  assert.ok(Math.abs(r.points[10].ele - 104) < 0.11);
});

test('GPX: nazwa z <trk> w CDATA, pojedyncze cudzysłowy, punkty bez wysokości', () => {
  const pts = track([[0, 0], [600, 0]], 30);
  const xml = gpx(pts, { trkName: '<![CDATA[Pętla <Alpy>]]>' }).replace(/lat="/g, "lat='").replace(/" lon="/g, "' lon='").replace(/">(<\/trkpt>|<ele>)/g, "'>$1");
  const r = parseRouteFile(xml);
  assert.equal(r.name, 'Pętla <Alpy>');
  assert.equal(r.points.length, pts.length);
  assert.ok(r.points.every((p) => Number.isNaN(p.ele)));
});

test('GPX z samą trasą <rte>: nazwa z nazwy pliku, gdy w pliku jej nie ma', () => {
  const pts = track([[0, 0], [2000, 0], [2000, 1500]], 250);
  const xml = `<gpx><rte>${pts.map((p) => `<rtept lat="${p.lat}" lon="${p.lon}"><ele>12</ele></rtept>`).join('')}</rte></gpx>`;
  const r = parseRouteFile(xml, 'C:\\Trasy\\moja_trasa_2026.GPX');
  assert.equal(r.kind, 'route');
  assert.equal(r.name, 'moja trasa 2026');
  assert.equal(r.points.length, pts.length);
  assert.equal(nameFromFile('a/b/Ötztaler_Radmarathon.tcx'), 'Ötztaler Radmarathon');
});

test('TCX: kurs z Garmina, punkty bez pozycji pominięte', () => {
  const pts = track([[0, 0], [800, 0]], 20, (d) => 500 + d * 0.05);
  const tps = pts.map((p) => `<Trackpoint><Time>2026-05-01T08:00:00Z</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees>` +
    `<LongitudeDegrees>${p.lon}</LongitudeDegrees></Position><AltitudeMeters>${p.ele}</AltitudeMeters></Trackpoint>`).join('');
  const tcx = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Courses><Course>` +
    `<Name>Kurs TCX</Name><Track>${tps}<Trackpoint><Time>2026-05-01T09:00:00Z</Time><AltitudeMeters>3</AltitudeMeters></Trackpoint></Track></Course></Courses></TrainingCenterDatabase>`;
  const r = parseRouteFile(decodeRouteFile(bytes(tcx)), 'kurs.tcx');
  assert.equal(r.format, 'tcx');
  assert.equal(r.name, 'Kurs TCX');
  assert.equal(r.points.length, pts.length);
  assert.ok(Math.abs(r.points.at(-1).ele - 540) < 0.01);
});

test('Pliki nieobsługiwane: czytelny komunikat (FIT, ZIP, KML, brak punktów)', () => {
  const fit = new Uint8Array(32);
  fit.set([14, 16, 0x52, 0x08], 0);
  fit.set(bytes('.FIT'), 8);
  assert.throws(() => decodeRouteFile(fit), (e) => e instanceof RouteFileError && /FIT/.test(e.message));
  assert.throws(() => decodeRouteFile(bytes('PK\x03\x04abc')), /ZIP/);
  assert.throws(() => parseRouteFile('<?xml version="1.0"?><kml><Document/></kml>'), /KML/);
  assert.throws(() => parseRouteFile('<gpx><trk><trkseg></trkseg></trk></gpx>'), /punktów/);
  assert.throws(() => parseRouteFile('zwykły tekst'), /nie rozpoznano/);
});

test('Kodowanie z nagłówka XML (ISO-8859-2)', () => {
  const head = bytes('<?xml version="1.0" encoding="ISO-8859-2"?><gpx><metadata><name>P');
  const tail = bytes(`a</name></metadata>${gpx(track([[0, 0], [500, 0]], 50, () => 5)).replace(/^[\s\S]*?<trk>/, '<trk>')}`);
  const all = new Uint8Array(head.length + 3 + tail.length);
  all.set(head, 0);
  all.set([0xea, 0x74, 0xb3], head.length); // „ętł” w ISO-8859-2
  all.set(tail, head.length + 3);
  assert.equal(parseRouteFile(decodeRouteFile(all)).name, 'Pętła');
});

// ---------- Porządkowanie i rozpoznanie trasy ----------
test('Zapis jazdy: „pływanie” GPS na postoju nie dokłada metrów', () => {
  let t = Date.UTC(2026, 4, 1, 8);
  const pts = [];
  for (let n = 0; n <= 1000; n += 8) pts.push({ ...at(n, 0, 100), t: (t += 1000) });
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 12;
  for (let i = 0; i < 600; i++) pts.push({ ...at(1000 + rnd(), rnd(), 100), t: (t += 1000) }); // 10 min postoju
  for (let e = 8; e <= 1000; e += 8) pts.push({ ...at(1000, e, 100), t: (t += 1000) });
  const raw = cumulative(pts).at(-1);
  const { points, hasTime } = tidyPoints(pts);
  const clean = cumulative(points).at(-1);
  assert.ok(hasTime);
  assert.ok(raw > 3500, `surowy ślad ${raw}`);
  assert.ok(Math.abs(clean - 2000) < 60, `po porządkowaniu ${clean}`);
});

test('Pętle w pliku: 3 okrążenia; ostatnie kończy się przed startem; ósemka i dojazd to nie pętle', () => {
  const lap = track(SQUARE, 20);
  const three = [...lap, ...lap.slice(1), ...lap.slice(1)];
  const s3 = splitLaps(three);
  assert.equal(s3.laps, 3);
  assert.ok(Math.abs(cumulative(s3.lapPoints).at(-1) - 2000) < 30);
  // Druga runda kończy się 100 m przed linią startu.
  const short = [...lap, ...track([[0, 0], [500, 0], [500, 500], [0, 500], [0, 100]], 20).slice(1)];
  assert.equal(splitLaps(short).laps, 2);
  // Ósemka: pętla na północ, potem inna pętla na południe – przejazd przez start w połowie.
  const eight = [...lap, ...track([[0, 0], [-500, 0], [-500, -500], [0, -500], [0, 0]], 20).slice(1)];
  assert.equal(splitLaps(eight).laps, 1);
  // Dojazd 1 km do pętli, 2 okrążenia, powrót – start nie leży na pętli.
  const lead = [...track([[-1000, 0], [0, 0]], 20), ...lap.slice(1), ...lap.slice(1), ...track([[0, 0], [-1000, 0]], 20).slice(1)];
  assert.equal(splitLaps(lead).laps, 1);
});

test('Rodzaj trasy: pętla, tam i z powrotem, z punktu A do B', () => {
  const flat = (d) => 50 + Math.sin(d / 200);
  const loop = analyzeTrack(parsed(track(SQUARE, 20, flat)));
  assert.equal(loop.kind, 'loop');
  assert.ok(loop.closed && loop.laps === 1);
  const outback = analyzeTrack(parsed(track([[0, 0], [3000, 0], [3000, 12], [0, 12]], 20, flat)));
  assert.equal(outback.kind, 'outback');
  assert.ok(outback.closed);
  const line = analyzeTrack(parsed(track([[0, 0], [3000, 0], [3000, 2000]], 20, flat)));
  assert.equal(line.kind, 'line');
  assert.equal(line.closed, false);
  assert.equal(buildRouteData(line, { laps: 3 }).laps, 1); // trasy z A do B nie da się jechać w kółko
  const twice = analyzeTrack(parsed([...track(SQUARE, 20, flat), ...track(SQUARE, 20, flat).slice(1)]));
  assert.equal(twice.kind, 'laps');
  assert.equal(twice.laps, 2);
  assert.equal(buildRouteData(twice).laps, 2);
});

test('Wysokości: brak albo same zera → do pobrania; pojedyncze braki uzupełnione', () => {
  const none = analyzeTrack(parsed(track(SQUARE, 20)));
  assert.equal(none.eleOk, false);
  assert.equal(none.eleReason, 'missing');
  assert.throws(() => buildRouteData(none), /wysokości/);
  assert.equal(analyzeTrack(parsed(track(SQUARE, 20, () => 0))).eleReason, 'flat');
  const holes = track(SQUARE, 20, (d) => 100 + d * 0.01).map((p, i) => (i % 9 === 4 ? { ...p, ele: NaN } : p));
  const a = analyzeTrack(parsed(holes));
  assert.equal(a.eleOk, true);
  const data = buildRouteData(a);
  assert.ok(data.ele.every(Number.isFinite));
});

test('Mapa terenu: most nad doliną i tunel usunięte, prawdziwa dolina i ścianka 18% zostają', () => {
  const step = 25;
  const prof = (fn) => Array.from({ length: 241 }, (_, i) => fn(i * step)); // 6 km
  // Most: droga płasko na 50 m, a mapa pokazuje dno doliny 30 m niżej na odcinku ~150 m.
  const bridge = cleanElevation(prof((d) => (d > 2900 && d < 3050 ? 20 : 50)), step, { artifacts: 'steep' });
  assert.ok(Math.min(...bridge) > 47, `most: ${Math.min(...bridge)}`);
  // Tunel: mapa pokazuje zbocze 25 m nad drogą.
  const tunnel = cleanElevation(prof((d) => (d > 2900 && d < 3050 ? 75 : 50)), step, { artifacts: 'steep' });
  assert.ok(Math.max(...tunnel) < 53, `tunel: ${Math.max(...tunnel)}`);
  // Prawdziwa dolina: 500 m zjazdu 7% i 500 m podjazdu 7%.
  const valley = cleanElevation(prof((d) => 50 - 0.07 * Math.max(0, 500 - Math.abs(d - 3000))), step, { artifacts: 'steep' });
  assert.ok(Math.min(...valley) < 19, `dolina: ${Math.min(...valley)}`);
  // Ścianka 18% przez 400 m (np. Mur de Huy) – nachylenie zostaje, limit trasy to 20%.
  const wall = new Route({ step, laps: 1, ele: cleanElevation(prof((d) => 100 + 0.18 * Math.min(400, Math.max(0, d - 2000))), step, { artifacts: 'steep' }) });
  assert.ok(wall.gradeAt(2200) > 0.17, `ścianka: ${wall.gradeAt(2200)}`);
  assert.equal(MAX_GRADE, 0.2);
});

test('Podjazdy: dwa podjazdy z długością i średnim nachyleniem, krótki pagórek pominięty', () => {
  const step = 25;
  const ele = [];
  for (let d = 0; d <= 9000; d += step) {
    let e = 100;
    if (d > 2000) e += 0.06 * Math.min(2000, d - 2000); // 2 km × 6% = 120 m
    if (d > 5000) e -= 0.05 * Math.min(1000, d - 5000); // zjazd 1 km
    if (d > 6000) e += 0.04 * Math.min(800, d - 6000); // 800 m × 4%
    if (d > 8000 && d < 8150) e += 0.04 * Math.min(75, d - 8000, 8150 - d); // 150 m pagórek
    ele.push(e);
  }
  const c = findClimbs(cleanElevation(ele, step, { artifacts: 'steep' }), step);
  assert.equal(c.length, 2, JSON.stringify(c));
  assert.ok(Math.abs(c[0].start - 2000) < 150 && Math.abs(c[0].length - 2000) < 200 && Math.abs(c[0].grade - 0.06) < 0.006, JSON.stringify(c[0]));
  assert.ok(Math.abs(c[1].start - 6000) < 150 && Math.abs(c[1].grade - 0.04) < 0.006, JSON.stringify(c[1]));
});

test('Pętla: start i meta na tej samej wysokości mimo dryfu barometru', () => {
  const pts = track(SQUARE, 20, (d) => 200 + 6 * Math.sin(d / 300) + d * 0.006); // +12 m dryfu na 2 km
  const data = buildRouteData(analyzeTrack(parsed(pts)));
  assert.equal(data.ele[0], data.ele.at(-1));
  const r = new Route({ ...data, laps: 2 });
  assert.ok(Math.abs(r.eleAt(r.lapLength - 1) - r.eleAt(r.lapLength + 1)) < 0.2); // bez skoku na zmianie pętli
});

test('Gotowa trasa: profil, nachylenie, zakręty, podjazdy, statystyki', () => {
  // Trójkąt: 3 km podjazdu 4%, potem zjazd i płasko; narożniki ~120° → zwolnienia do ~23 km/h.
  const pts = track([[0, 0], [3000, 0], [1500, 2600], [0, 0]], 10, (d) => (d < 3000 ? 300 + 0.04 * d : d < 6000 ? 420 - 0.04 * (d - 3000) : 300));
  const a = analyzeTrack(parsed(pts, 'Trójkąt'));
  const data = buildRouteData(a, { name: '  Trójkąt   testowy ', laps: 3 });
  assert.equal(data.name, 'Trójkąt testowy');
  assert.equal(data.laps, 3);
  assert.equal(data.kind, 'loop');
  assert.equal(data.source.ele, 'file');
  const r = new Route(data);
  assert.ok(Math.abs(r.lapLength - 9000) < 40, `pętla ${r.lapLength}`);
  assert.equal(r.total, r.lapLength * 3);
  assert.ok(Math.abs(r.gradeAt(1500) - 0.04) < 0.004, `nachylenie ${r.gradeAt(1500)}`);
  assert.ok(Math.abs(data.stats.gain - 120) < 6, `przewyższenie ${data.stats.gain}`);
  assert.equal(data.climbs.length, 1);
  assert.ok(data.slow.length >= 2 && data.slow.every((c) => c.vmax >= 20 && c.vmax <= 26), JSON.stringify(data.slow));
});

test('Wysokości z mapy terenu: zapytania po 100 punktów, ponowienie po błędzie, trasa z „dem”', async () => {
  const pts = track([[0, 0], [5000, 0]], 50);
  const a = analyzeTrack(parsed(pts, 'Bez wysokości'));
  const samples = elevationSamples(a);
  assert.ok(samples.length > 150 && samples.length < 200);
  const urls = [];
  let fail = 1;
  const fetchImpl = async (url) => {
    urls.push(url);
    if (fail-- > 0) return { ok: false, status: 503 };
    const lats = new URL(url).searchParams.get('latitude').split(',').map(Number);
    return { ok: true, json: async () => ({ elevation: lats.map((lat) => 400 + (lat - LAT0) / N * 0.03) }) };
  };
  const progress = [];
  const ele = await fetchElevations(samples, { fetchImpl, retryMs: 1, onProgress: (d, n) => progress.push([d, n]) });
  assert.equal(urls.length, 3); // 2 partie + 1 ponowienie
  assert.ok(urls[0].startsWith(`${ELEVATION_API}?latitude=`));
  assert.equal(new URL(urls[1]).searchParams.get('longitude').split(',').length, 100);
  assert.deepEqual(progress.at(-1), [samples.length, samples.length]);
  const data = buildRouteData(a, { eleSamples: samples.map((s, i) => ({ d: s.d, ele: ele[i] })) });
  assert.equal(data.source.ele, 'dem');
  assert.ok(Math.abs(new Route(data).gradeAt(2500) - 0.03) < 0.003);
  await assert.rejects(fetchElevations(samples.slice(0, 5), { fetchImpl: async () => ({ ok: false, status: 500 }), retryMs: 1 }), /nie odpowiada/);
});

test('Podgląd kształtu trasy mieści się w polu 100 × 100', () => {
  const s = shapePath(track(SQUARE, 20));
  assert.ok(s.d.startsWith('M'));
  const nums = s.d.match(/-?\d+(\.\d+)?/g).map(Number);
  assert.ok(nums.every((v) => v >= 0 && v <= 100));
  assert.ok(Math.abs(s.start[0] - s.end[0]) < 1 && Math.abs(s.start[1] - s.end[1]) < 1);
});

// ---------- Biblioteka tras ----------
test('Biblioteka tras: zapis, aktualizacja, pętle, wybór, usuwanie, brak miejsca', () => {
  const store = memoryStore();
  const lib = new RouteLibrary(store);
  lib.addBuiltin({ id: 'hamburg', name: 'Hamburg', laps: 2, step: 25, ele: new Array(41).fill(5), stats: { gain: 10 } });
  assert.equal(lib.activeId(), 'hamburg');
  assert.equal(lib.route('hamburg').laps, 2);
  const data = buildRouteData(analyzeTrack(parsed(track(SQUARE, 20, (d) => 100 + d * 0.01), 'Kwadrat')));
  const { id, replaced } = lib.save(data);
  assert.equal(replaced, false);
  assert.deepEqual(lib.list().map((r) => r.name), ['Hamburg', 'Kwadrat']);
  assert.equal(lib.list()[1].spark.length, 48);
  const again = lib.save({ ...data, ele: data.ele.map((e) => e + 1) }); // ta sama trasa wczytana ponownie
  assert.equal(again.id, id);
  assert.equal(again.replaced, true);
  assert.equal(lib.list().length, 2);
  lib.setActive(id);
  assert.equal(lib.activeId(), id);
  assert.equal(lib.setLaps(id, 99), 10);
  assert.equal(lib.route(id).laps, 10);
  lib.setLaps('hamburg', 1);
  assert.equal(lib.route('hamburg').laps, 1); // jedna pętla Hamburga na trening
  assert.equal(lib.remove('hamburg'), false); // wbudowanej nie da się usunąć
  lib.remove(id);
  assert.equal(lib.activeId(), 'hamburg');
  assert.equal(lib.list().length, 1);
  assert.equal(store.m.has(`rt.${id}`), false);
  // Za mało miejsca: błąd i bez zmian w liście.
  const tiny = new RouteLibrary(memoryStore(600));
  assert.throws(() => tiny.save(data), /miejsca/);
  assert.equal(tiny.list().length, 0);
  assert.deepEqual(sparkline([1, 2, 3, 4], 2), [1.5, 3.5]);
});

test('Biblioteka tras: własna trasa z poprzedniej wersji (route.custom) przeniesiona i wybrana', () => {
  const store = memoryStore();
  store.save('route.custom', { name: 'Stara', laps: 2, step: 25, ele: new Array(81).fill(7), slow: [], stats: { gain: 0 } });
  const lib = new RouteLibrary(store);
  const id = lib.migrateLegacy();
  assert.ok(id);
  assert.equal(lib.activeId(), id);
  assert.equal(store.m.has('route.custom'), false);
  const r = lib.route(id);
  assert.equal(r.name, 'Stara');
  assert.equal(r.laps, 2);
  assert.equal(r.closed, true);
});

const OFFICIAL = new URL('../tools/source/IMHH26_Bike_v0.2_2Runden.gpx', import.meta.url);
test('Oficjalny GPX Hamburga (jeśli jest lokalnie): pełne rozpoznanie jak w aplikacji', { skip: !fs.existsSync(OFFICIAL) }, () => {
  const p = parseRouteFile(decodeRouteFile(fs.readFileSync(OFFICIAL)), 'IMHH26_Bike_v0.2_2Runden.gpx');
  const a = analyzeTrack(p);
  assert.equal(a.kind, 'laps');
  assert.equal(a.laps, 2);
  assert.ok(Math.abs(a.lapLength - 88500) < 150, `pętla ${a.lapLength}`);
  const data = buildRouteData(a);
  assert.ok(data.slow.length >= 20 && data.slow.length <= 30, `zakręty ${data.slow.length}`);
  assert.ok(data.climbs.some((c) => Math.abs(c.start - 4700) < 300), JSON.stringify(data.climbs));
  assert.ok(data.stats.gain > 150 && data.stats.gain < 320, `przewyższenie ${data.stats.gain}`);
  assert.ok(data.stats.maxGrade < 8);
});
