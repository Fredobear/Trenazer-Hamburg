#!/usr/bin/env node
// Buduje profil trasy dla aplikacji z oficjalnego pliku GPX IRONMAN Hamburg.
//  1) wczytuje ślad, wykrywa powtarzające się pętle (zostawia jedną + liczbę pętli),
//  2) próbkuje co ~25 m, wysokości z pliku GPX i/lub z modelu terenu EU-DEM 25 m (OpenTopoData),
//  3) czyści i wygładza profil, wykrywa ostre zakręty i nawroty (miejsca hamowania),
//  4) zapisuje docs/route/hamburg.json: profil wysokości i uproszczony kształt pętli do mapy
//     (punkt co ~75 m; sam plik GPX organizatora zostaje poza repozytorium).
// Użycie: node tools/build-route.mjs tools/source/IMHH26_Bike_v0.2_2Runden.gpx [--ele=avg|dem|gpx]
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseGpx, cumulative, splitLaps, detectCorners, resampleTrack, cleanElevation, profileStats, trackShape } from '../docs/js/sim/routeMath.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'trenazer-route-builder/1.0';
const STEP = 25;
const args = process.argv.slice(2);
const gpxPath = args.find((a) => !a.startsWith('--'));
const ELE = (args.find((a) => a.startsWith('--ele=')) || '--ele=avg').slice(6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function demElevations(points) {
  const key = crypto.createHash('sha1').update(points.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join('|')).digest('hex').slice(0, 16);
  const cacheDir = path.join(ROOT, 'tools', '.cache');
  const cacheFile = path.join(cacheDir, `elev-${key}.json`);
  try { return JSON.parse(await fs.readFile(cacheFile, 'utf8')); } catch { /* pobierz */ }
  const out = [];
  for (let i = 0; i < points.length; i += 100) {
    const loc = points.slice(i, i + 100).map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join('|');
    let json;
    for (let attempt = 0; attempt < 4 && !json; attempt++) {
      const res = await fetch(`https://api.opentopodata.org/v1/eudem25m?locations=${loc}`, { headers: { 'User-Agent': UA } });
      if (res.ok) json = await res.json(); else await sleep(2000 * (attempt + 1));
    }
    if (!json || json.status !== 'OK') throw new Error(`OpenTopoData: błąd dla partii ${i}`);
    for (const r of json.results) out.push(Number.isFinite(r.elevation) ? r.elevation : NaN);
    process.stdout.write(`\r  EU-DEM: ${Math.min(points.length, i + 100)}/${points.length}`);
    await sleep(1100);
  }
  process.stdout.write('\n');
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = i > 0 ? out[i - 1] : 5;
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(cacheFile, JSON.stringify(out));
  return out;
}

async function main() {
  if (!gpxPath) throw new Error('Podaj ścieżkę do pliku GPX');
  const xml = await fs.readFile(gpxPath, 'utf8');
  const all = parseGpx(xml);
  const { lapPoints: lap, laps } = splitLaps(all);
  const totalAll = cumulative(all.filter((p, i, a) => i === 0 || p.lat !== a[i - 1].lat || p.lon !== a[i - 1].lon)).at(-1);
  console.log(`Plik: ${path.basename(gpxPath)} – ${(totalAll / 1000).toFixed(2)} km, pętle: ${laps} × ${(cumulative(lap).at(-1) / 1000).toFixed(2)} km`);

  const { points: rs, total, step } = resampleTrack(lap, STEP, { exact: true });
  const fromGpx = cleanElevation(rs.map((p) => p.ele), step);
  let ele = fromGpx;
  if (ELE !== 'gpx') {
    const fromDem = cleanElevation(await demElevations(rs), step);
    console.log('Profil z GPX   :', profileStats(fromGpx, step));
    console.log('Profil z EU-DEM:', profileStats(fromDem, step));
    ele = ELE === 'dem' ? fromDem : fromDem.map((e, i) => (e + fromGpx[i]) / 2);
  }
  // Płynne przejście między pętlami (koniec = start).
  const blend = Math.round(300 / step);
  const diff = ele[0] - ele[ele.length - 1];
  for (let k = 0; k < blend; k++) ele[ele.length - blend + k] += diff * ((k + 1) / blend);
  ele = ele.map((e) => Math.round(e * 10) / 10);
  const stats = profileStats(ele, step);
  console.log(`Wynik (${ELE}):`, stats);

  const turns = detectCorners(lap);
  console.log(`Ostre zakręty i nawroty: ${turns.length} na pętlę`);
  for (const t of turns) console.log(`  ${(t.d / 1000).toFixed(2)} km pętli: ${t.deg}° → do ${t.vmax} km/h`);

  const data = {
    name: 'IRONMAN Hamburg 2026 – trasa rowerowa',
    note: `Oficjalny ślad GPX organizatora (${path.basename(gpxPath)}), ${laps} pętle po ${(total / 1000).toFixed(2)} km.`,
    source: `Przebieg: oficjalny GPX IRONMAN Hamburg. Wysokości: ${({ avg: 'średnia z pliku GPX i modelu EU-DEM 25 m', dem: 'model EU-DEM 25 m', gpx: 'plik GPX' })[ELE]}, wygładzone.`,
    laps,
    step,
    lapLength: Math.round(total),
    ele,
    slow: turns,
    stats,
    shape: trackShape(lap),
  };
  const outDir = path.join(ROOT, 'docs', 'route');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'hamburg.json'), JSON.stringify(data));
  await fs.rm(path.join(outDir, 'hamburg.gpx'), { force: true });
  console.log(`Zapisano docs/route/hamburg.json (${(JSON.stringify(data).length / 1024).toFixed(0)} KB)`);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
