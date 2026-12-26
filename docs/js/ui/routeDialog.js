// Okno „Nowa trasa”: podgląd pliku GPX/TCX (kształt, profil, fakty), pobranie wysokości, liczba pętli, zapis.
import { Route } from '../sim/route.js';
import { decodeRouteFile, parseRouteFile } from '../sim/routeFile.js';
import { analyzeTrack, buildRouteData, elevationSamples, fetchElevations, shapePath, MAX_LAPS, ELEVATION_CREDIT } from '../sim/routeImport.js';
import { MAX_GRADE } from '../sim/routeMath.js';
import { drawFullProfile } from './profile.js';
import { fmt, fmtGrade } from './format.js';
import { KINDS } from './screens.js';
import { lapsText, plural } from './text.js';
import { log } from '../util/log.js';

const $ = (id) => document.getElementById(id);

export class RouteDialog {
  /** library – biblioteka tras; busy() – trwa jazda; onSaved({ id, name, replaced }); toast(tekst, ms). */
  constructor({ library, busy, onSaved, toast }) {
    Object.assign(this, { library, busy, onSaved, toast });
    this.pending = null; // { analysis, eleSamples, data, laps, abort }
    $('r-btn-ele').addEventListener('click', () => this.downloadElevation());
    $('r-btn-save').addEventListener('click', () => this.save());
    for (const [id, d] of [['r-laps-minus', -1], ['r-laps-plus', 1]]) {
      $(id).addEventListener('click', () => {
        if (!this.pending) return;
        this.pending.laps = Math.max(1, Math.min(MAX_LAPS, this.pending.laps + d));
        this.render();
      });
    }
    // Enter w polu nazwy nie zamyka okna (formularz okna dialogowego).
    $('r-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
    $('route-dlg').addEventListener('close', () => {
      this.pending?.abort?.abort();
      this.pending = null;
    });
  }

  async open(file) {
    try {
      const parsed = parseRouteFile(decodeRouteFile(new Uint8Array(await file.arrayBuffer())), file.name);
      const analysis = analyzeTrack(parsed);
      this.pending = { analysis, eleSamples: null, data: null, laps: analysis.laps, abort: null };
      log(`Plik trasy ${file.name}: ${parsed.format.toUpperCase()}, ${parsed.points.length} punktów, ${KINDS[analysis.kind]}, ` +
        `${analysis.laps} × ${fmt(analysis.lapLength / 1000, 2)} km, wysokości: ${analysis.eleOk ? 'tak' : 'brak'}`);
      $('r-name').value = analysis.name;
      $('route-dlg').showModal();
      this.render();
    } catch (e) {
      this.toast(`Nie wczytano trasy: ${e.message}`, 7000);
      log(`Plik trasy ${file?.name}: ${e.message}`);
    }
  }

  data() {
    const p = this.pending;
    if (!p.data && (p.analysis.eleOk || p.eleSamples)) p.data = buildRouteData(p.analysis, { eleSamples: p.eleSamples });
    return p.data;
  }

  render() {
    if (!this.pending) return;
    const a = this.pending.analysis;
    const data = this.data();
    const laps = a.closed ? this.pending.laps : 1;
    const r = data ? new Route({ ...data, laps }) : null;
    const shape = shapePath(a.lapPoints);
    $('r-shape').innerHTML = `<path d="${shape.d}"/><circle class="end" cx="${shape.end[0].toFixed(1)}" cy="${shape.end[1].toFixed(1)}" r="4"/>` +
      `<circle class="start" cx="${shape.start[0].toFixed(1)}" cy="${shape.start[1].toFixed(1)}" r="4"/>`;
    const cell = (label, value, sub = '', cls = '') => `<div class="${cls}"><span class="label">${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const total = a.lapLength * laps;
    let html = cell('Dystans', `${fmt(total / 1000, 1)} km`, laps > 1 ? `${lapsText(laps)} × ${fmt(a.lapLength / 1000, 1)} km` : '');
    html += cell('Rodzaj trasy', a.kind === 'laps' ? `${a.laps} ${plural(a.laps, 'pętla', 'pętle', 'pętli')}` : KINDS[a.kind], a.kind === 'laps' ? 'rozpoznane w pliku' : a.closed ? 'start = meta' : 'meta w innym miejscu');
    if (data) {
      const s = data.stats;
      html += cell('Przewyższenie', `↑ ${fmt(s.gain * laps)} m`, laps > 1 ? `${fmt(s.gain)} m na pętlę` : `${fmt(s.minEle)}–${fmt(s.maxEle)} m n.p.m.`);
      html += cell('Nachylenie', `do ${fmtGrade(s.maxGrade / 100)}%`, `zjazdy do ${fmt(s.minGrade, 1)}%`);
      const top = [...data.climbs].sort((x, y) => y.gain - x.gain).slice(0, 3).sort((x, y) => x.start - y.start);
      html += cell('Podjazdy', data.climbs.length ? String(data.climbs.length) : 'brak',
        top.map((c) => `km ${fmt(c.start / 1000, 1)}: ${fmt(c.length / 1000, c.length < 10000 ? 1 : 0)} km, śr. ${fmt(c.grade * 100, 1)}%`).join('<br>') || 'bez dłuższych podjazdów');
    } else {
      html += cell('Przewyższenie', '—', 'po pobraniu wysokości');
      html += cell('Podjazdy', '—', 'po pobraniu wysokości');
    }
    const corners = data ? data.slow : [];
    const slowest = corners.reduce((m, c) => (!m || c.vmax < m.vmax ? c : m), null);
    html += cell('Zakręty do zwolnienia', data ? String(corners.length) : '…', slowest ? `najwolniejszy do ${slowest.vmax} km/h` : data ? 'brak ostrych' : 'po pobraniu wysokości');
    if (data) html += cell('Wysokości', data.source.ele === 'dem' ? 'z mapy terenu' : 'z pliku', data.source.ele === 'dem' ? ELEVATION_CREDIT : 'oczyszczone z błędów i wygładzone pod trenażer', 'wide');
    $('r-facts').innerHTML = html;
    $('r-ele-row').hidden = !!data;
    if (!data) $('r-ele-why').textContent = a.eleReason === 'flat' ? 'Wysokości w pliku są wszędzie takie same (puste).' : 'Plik nie ma wysokości.';
    $('r-laps-row').hidden = !a.closed;
    $('r-laps').textContent = String(laps);
    $('r-total').textContent = `${fmt(total / 1000, 1)} km łącznie`;
    $('r-laps-minus').disabled = laps <= 1;
    $('r-laps-plus').disabled = laps >= MAX_LAPS;
    const notes = [...a.warnings];
    if (data && (data.stats.maxGrade >= MAX_GRADE * 100 - 0.05 || data.stats.minGrade <= -MAX_GRADE * 100 + 0.05)) {
      notes.push(`Są odcinki bardziej strome niż ${fmt(MAX_GRADE * 100)}% – na trenażerze i w symulacji nachylenie jest ograniczone do ${fmt(MAX_GRADE * 100)}%.`);
    }
    $('r-note').textContent = notes.join(' ');
    $('r-note').hidden = !notes.length;
    $('r-btn-save').disabled = !data;
    $('r-btn-save').textContent = this.busy() ? 'Zapisz' : 'Zapisz i jedź';
    requestAnimationFrame(() => {
      const cv = $('r-profile');
      if (r) drawFullProfile(cv, r, 0, { preview: true });
      else cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
    });
  }

  async downloadElevation() {
    const p = this.pending;
    if (!p || p.abort) return;
    const btn = $('r-btn-ele');
    const samples = elevationSamples(p.analysis);
    p.abort = new AbortController();
    btn.disabled = true;
    btn.textContent = 'Pobieram… 0%';
    try {
      const ele = await fetchElevations(samples, {
        signal: p.abort.signal,
        onProgress: (done, all) => { btn.textContent = `Pobieram… ${Math.round((done / all) * 100)}%`; },
      });
      if (this.pending !== p) return;
      p.eleSamples = samples.map((s, i) => ({ d: s.d, ele: ele[i] }));
      p.data = null;
      log(`Wysokości z mapy terenu: ${samples.length} punktów`);
      this.render();
    } catch (e) {
      if (this.pending === p && !p.abort.signal.aborted) this.toast(`Nie pobrano wysokości: ${e.message}`, 6000);
    } finally {
      p.abort = null;
      btn.disabled = false;
      btn.textContent = 'Pobierz wysokości';
    }
  }

  save() {
    const p = this.pending;
    const data = p && this.data();
    if (!data) return;
    const laps = p.analysis.closed ? p.laps : 1;
    try {
      const name = ($('r-name').value.replace(/\s+/g, ' ').trim() || p.analysis.name).slice(0, 80);
      const { id, replaced } = this.library.save({ ...data, name, laps });
      this.library.setLaps(id, laps);
      this.pending = null;
      $('route-dlg').close();
      log(`Zapisano trasę „${name}” (${id})`);
      this.onSaved({ id, name, replaced });
    } catch (e) {
      this.toast(e.message, 6000);
    }
  }
}
