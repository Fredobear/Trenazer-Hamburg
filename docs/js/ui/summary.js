// Podsumowanie jazdy: mapa z przejechaną częścią trasy, najważniejsze liczby, wykresy na wspólnej osi, strefy,
// najlepsze moce, porównanie z poprzednią jazdą, forma. Ten sam ekran po jeździe i przy otwieraniu z historii.
import { ZONES, getWorkout, fracAt } from '../sim/workouts.js';
import { WINDOWS, distances, heartDrift, splits } from '../sim/recorder.js';
import { fmt, fmtTime, fmtClock } from './format.js';
import { RouteMap } from './map.js';
import { Strips, zonesHtml } from './charts.js';
import { drawFullProfile } from './profile.js';
import { ICONS } from './icons.js';
import { esc, titleOf } from './text.js';

// Kolory serii (sprawdzone na ciemnym tle, rozróżnialne przy daltonizmie).
export const SERIES = { power: '#4a9ce6', hr: '#dd5a6e', speed: '#7fd6bd', ele: '#8fb3a8', cad: '#a98a2c', plan: '#5f7f90' };
export const RPE = ['', 'Lekko', 'W sam raz', 'Ciężko', 'Nie do zrobienia'];

const when = (iso) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })}, ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
};
const fact = (value, unit, note, cls = '') => `<div class="${cls}"><b>${value}</b>${unit ? `<span>${unit}</span>` : ''}<small>${note}</small></div>`;
const signed = (x, d = 0) => `${x > 0 ? '+' : ''}${fmt(x, d)}`;
const bestName = (w) => (w < 60 ? `${w} s` : `${w / 60} min`);

function headline(e, route) {
  if (e.kind === 'workout') {
    const g = e.groups || [];
    const te = g.reduce((s, x) => s + x.target * x.time, 0), pe = g.reduce((s, x) => s + x.power * x.time, 0);
    return fact(fmtTime(e.elapsed ?? e.movingTime), '', 'czas treningu') +
      fact(fmt(e.avgPower), 'W', `średnio, NP ${fmt(e.np)}`) +
      fact(te ? fmt((pe / te) * 100) : '—', te ? '%' : '', 'zadanej mocy w odcinkach') +
      fact(fmt(e.tss), 'TSS', 'obciążenie');
  }
  const pct = route ? (e.distance / route.total) * 100 : null;
  const gain = e.gain ?? route?.climbedTo(e.distance).up;
  return fact(fmt(e.distance / 1000, e.distance < 99950 ? 2 : 1), 'km', pct != null ? (pct >= 99.9 ? 'cała trasa' : `${fmt(pct, pct < 10 ? 1 : 0)}% trasy`) : 'dystans') +
    fact(fmtTime(e.movingTime), '', 'czas jazdy') +
    fact(gain != null ? fmt(gain) : '—', gain != null ? 'm' : '', 'w górę') +
    fact(fmt(e.avgSpeed * 3.6, 1), 'km/h', 'średnio');
}

function compareHtml(e, prev) {
  if (!prev) return '';
  const items = [
    ['prędkość', signed((e.avgSpeed - prev.avgSpeed) * 3.6, 1), 'km/h', e.avgSpeed - prev.avgSpeed > 0.03],
    ['moc', signed(Math.round(e.avgPower) - Math.round(prev.avgPower)), 'W', null],
  ];
  if (e.avgHr && prev.avgHr) items.push(['tętno', signed(Math.round(e.avgHr) - Math.round(prev.avgHr)), 'bpm', null]);
  const d = new Date(prev.date).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
  return `<section class="s-sec"><h2>Wobec jazdy z ${d}</h2><div class="facts3">${items.map(([n, v, u, up]) => fact(v, u, n, up ? 'up' : '')).join('')}</div></section>`;
}

function bestHtml(e, records) {
  const rows = WINDOWS.filter((w) => e.best?.[w]);
  if (!rows.length) return '';
  return `<div class="bests">${rows.map((w) => {
    const rec = e.best[w] > (records[w] || 0);
    return `<div><small>${bestName(w)}</small><b>${fmt(e.best[w])}</b><span>W</span>${rec && records[w] ? '<em>rekord</em>' : ''}</div>`;
  }).join('')}</div>`;
}

function detailsHtml(e, series, route) {
  const rows = [['Moc znormalizowana (NP)', `${fmt(e.np)} W`], ['Średnia moc', `${fmt(e.avgPower)} W`]];
  if (e.if) rows.push(['Intensywność (IF)', fmt(e.if, 2)]);
  if (e.tss) rows.push(['Obciążenie (TSS)', fmt(e.tss)]);
  rows.push(['Średnie tętno', e.avgHr ? `${fmt(e.avgHr)} bpm` : '—'], ['Najwyższe tętno', e.hrMax ? `${fmt(e.hrMax)} bpm` : '—']);
  rows.push(['Średnia kadencja', e.avgCadence ? `${fmt(e.avgCadence)} obr./min` : '—']);
  if (e.vmax > 1 && e.kind !== 'workout') rows.push(['Najwyższa prędkość', `${fmt(e.vmax * 3.6, 1)} km/h`]);
  const loss = e.loss ?? (e.kind !== 'workout' ? route?.climbedTo(e.distance).down : null);
  if (loss) rows.push(['Zjazdy', `${fmt(loss)} m`]);
  rows.push(['Praca', `${fmt(e.kj)} kJ, ok. ${fmt(Math.round(e.kj / 10) * 10)} kcal`]);
  const drift = heartDrift(series);
  if (drift != null) rows.push(['Dryf tętna', `${fmt(drift, 1)}% (${drift <= 5 ? 'dobra wytrzymałość' : 'do 5% = dobrze'})`]);
  if (e.kind === 'workout' && e.distance > 0) rows.push(['Dystans wirtualny (płasko)', `${fmt(e.distance / 1000, 1)} km`]);
  if (e.trainerDistance > 0) rows.push(['Dystans dla zegarka Garmin', `${fmt(e.trainerDistance / 1000, 2)} km`]);
  if (e.ftp) rows.push(['FTP w dniu jazdy', `${fmt(e.ftp)} W`]);
  return `<dl class="data">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

function tableHtml(e, series) {
  if (e.kind === 'workout') {
    if (!e.groups?.length) return '';
    const rows = e.groups.slice(0, 24).map((g) => `<tr><td>${esc(g.name)}</td><td>${fmtClock(g.time)}</td><td>${fmt(g.target)}</td><td>${fmt(g.power)}</td><td>${g.hr ? fmt(g.hr) : '—'}</td><td>${g.cad ? fmt(g.cad) : '—'}</td></tr>`).join('');
    return `<section class="s-sec"><h2>Odcinki</h2><div class="tbl"><table><thead><tr><th>Odcinek</th><th>Czas</th><th>Cel</th><th>Moc</th><th>Tętno</th><th>Kad.</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  let html = '';
  const row = (name, x) => `<tr><td>${name}</td><td>${fmtClock(x.time)}</td><td>${fmt((x.avgSpeed ?? x.speed) * 3.6, 1)}</td><td>${fmt(x.avgPower ?? x.power)}</td><td>${x.avgHr ?? x.hr ? fmt(x.avgHr ?? x.hr) : '—'}</td></tr>`;
  const head = (n) => `<thead><tr><th>${n}</th><th>Czas</th><th>km/h</th><th>W</th><th>bpm</th></tr></thead>`;
  if (e.laps?.length > 1) html += `<section class="s-sec"><h2>Pętle</h2><div class="tbl"><table>${head('Pętla')}<tbody>${e.laps.map((l) => row(l.lap, l)).join('')}</tbody></table></div></section>`;
  if (series) {
    const len = e.distance < 12000 ? 2000 : e.distance < 70000 ? 5000 : 10000;
    const list = splits(series, len);
    if (list.length > 1) {
      html += `<details class="s-sec"><summary><h2>Odcinki co ${len / 1000} km</h2></summary><div class="tbl"><table>${head('km')}<tbody>` +
        `${list.map((s) => row(`${fmt(s.from / 1000)}–${fmt(s.to / 1000, s.to % 1000 > 50 && s.to % 1000 < 950 ? 1 : 0)}`, s)).join('')}</tbody></table></div></details>`;
    }
  }
  return html;
}

/** Wykonanie treningu zapisane w ocenie i wpływ jazdy na FTP oraz formę. */
function formHtml(ctx) {
  const { entry: e, fit, change, justFinished } = ctx;
  let html = '';
  if (e.kind === 'workout' && e.workoutId !== 'ramp' && !e.demo) {
    html += `<section class="s-sec rate"><h2>${e.rpe ? 'Twoja ocena' : 'Jak było?'}</h2><div class="seg" role="group" aria-label="Ocena treningu">` +
      `${[1, 2, 3, 4].map((v) => `<button type="button" data-rpe="${v}" aria-pressed="${e.rpe === v}">${RPE[v]}</button>`).join('')}</div>` +
      '<p class="note">Od tej oceny zależy moc następnych treningów.</p></section>';
  }
  if (e.result) {
    html += `<section class="s-sec ftp-card"><h2>Wynik testu</h2><div class="ftp-big"><b>${fmt(e.result.ftp)}</b><span>W</span><small>FTP = 75% najlepszej minuty (${fmt(e.result.best60)} W). Dotychczas ${fmt(e.ftp)} W.</small></div>` +
      `<button type="button" class="btn primary" data-act="ftp">Zapisz FTP ${fmt(e.result.ftp)} W</button></section>`;
  } else if (e.workoutId === 'ramp') {
    html += '<section class="s-sec"><h2>Wynik testu</h2><p class="note">Za krótko, żeby policzyć FTP – test potrzebuje pełnej minuty w rampie.</p></section>';
  }
  if (change) {
    const up = change.to > change.from;
    html += `<section class="s-sec ftp-card"><h2>Twoje FTP ${up ? 'rośnie' : 'w dół'}</h2><div class="ftp-big"><s>${fmt(change.from)}</s><b>${fmt(change.to)}</b><span>W</span><small>${esc(change.why[0].toUpperCase() + change.why.slice(1))}. Od następnego treningu moce liczą się od ${fmt(change.to)} W.</small></div>` +
      `${justFinished ? '<button type="button" class="btn" data-act="undo">Zostaw stare FTP</button>' : ''}</section>`;
  }
  if (justFinished && fit?.load && !e.demo) {
    const l = fit.load;
    html += `<section class="s-sec"><h2>Forma po tej jeździe</h2><div class="facts3">${fact(fmt(l.fit), '', 'kondycja')}${fact(fmt(l.fat), '', 'zmęczenie')}${fact(signed(l.form), '', 'świeżość')}</div></section>`;
  }
  return html;
}

/** Cele treningu w kolejnych próbkach przebiegu (dla starszych zapisów bez pola w – z planu). */
function planOf(e, series) {
  if (series.w) return series.w;
  const plan = getWorkout(e.workoutId);
  return plan && e.ftp ? series.p.map((_, i) => Math.round(fracAt(plan, (i + 0.5) * series.step) * e.ftp)) : null;
}

/**
 * Buduje podsumowanie w `root`. ctx: { entry, series, route, prev, records, fit, change, justFinished, tiles, on }.
 * on(akcja, wartość): 'close' | 'rpe' | 'ftp' | 'undo' | 'delete'. Zwraca { destroy }.
 */
export function mountSummary(root, ctx) {
  const { entry: e, series, route, justFinished } = ctx;
  const isW = e.kind === 'workout';
  const hasMap = !isW && !!route?.shape;
  const finished = !isW && route && e.distance >= route.total - 1;
  const eyebrow = justFinished ? (finished ? 'Meta! Cała trasa za Tobą' : isW && e.complete ? 'Trening ukończony' : 'Zapisane') : when(e.date);
  root.innerHTML = `
    <header class="sum-hero${hasMap ? '' : ' flat'}${isW ? ' work' : ''}">
      ${hasMap ? '<div class="sum-map"></div>' : ''}
      <button type="button" class="icon-btn sum-close" data-act="close" aria-label="Zamknij">${ICONS.close}</button>
      <div class="sum-title"><p>${eyebrow}${e.demo ? ' · tryb demo' : ''}</p><h1>${esc(titleOf(e.route))}</h1></div>
    </header>
    <div class="facts4">${headline(e, route)}</div>
    ${!isW && route ? `<section class="s-sec course"><canvas class="course-pic" aria-label="Profil całej trasy z przejechaną częścią"></canvas>
      <p class="note">${finished ? `Cała trasa: ${fmt(route.total / 1000, 1)} km, ${fmt(route.totalGain)} m w górę.` : `Do mety ${fmt((route.total - e.distance) / 1000, 1)} km i ${fmt(Math.max(0, route.totalGain - route.climbedTo(e.distance).up))} m w górę.`}</p></section>` : ''}
    ${isW ? formHtml(ctx) : ''}
    ${series ? '<section class="s-sec"><div class="run-strips"></div></section>' : ''}
    ${e.zones?.some((z) => z > 0) ? `<section class="s-sec"><h2>Czas w strefach mocy</h2>${zonesHtml(e.zones, ZONES)}</section>` : ''}
    ${e.best && Object.keys(e.best).length ? `<section class="s-sec"><h2>Najlepsza moc</h2>${bestHtml(e, ctx.records)}</section>` : ''}
    ${compareHtml(e, ctx.prev)}
    ${isW ? '' : formHtml(ctx)}
    ${tableHtml(e, series)}
    <section class="s-sec"><h2>Wszystkie dane</h2>${detailsHtml(e, series, route)}
      <p class="note">NP to średnia moc z większą wagą mocnych odcinków. TSS 100 = godzina na progu.${justFinished ? ' Do Garmina i na Stravę trening trafia z zegarka – zapisz go też tam.' : ''}</p></section>
    <footer class="sum-foot"><button type="button" class="btn primary wide" data-act="close">${justFinished ? 'Gotowe' : 'Zamknij'}</button>
      <button type="button" class="btn quiet" data-act="delete">Usuń tę jazdę</button></footer>`;

  const parts = [];
  let map = null;
  if (hasMap) {
    map = new RouteMap(root.querySelector('.sum-map'), { tiles: ctx.tiles });
    map.show({ route, done: e.distance, animate: justFinished, pad: { t: 40, r: 30, b: 96, l: 30 } });
    parts.push(map);
  }
  const course = root.querySelector('.course-pic');
  if (course) {
    const draw = () => drawFullProfile(course, route, e.distance, { done: true });
    const ro = new ResizeObserver(draw);
    ro.observe(course);
    parts.push({ destroy: () => ro.disconnect() });
  }
  const box = root.querySelector('.run-strips');
  if (box) parts.push(runStrips(box, e, series, route, (x) => map?.point(x)));

  let armed = 0;
  root.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.rpe) { ctx.on('rpe', Number(b.dataset.rpe)); return; }
    if (b.dataset.act === 'delete') {
      if (Date.now() - armed > 4000) {
        armed = Date.now();
        b.textContent = 'Na pewno? Naciśnij ponownie';
        setTimeout(() => { if (b.isConnected && Date.now() - armed >= 4000) b.textContent = 'Usuń tę jazdę'; }, 4100);
        return;
      }
      ctx.on('delete');
    } else if (b.dataset.act) ctx.on(b.dataset.act);
  };
  return { destroy: () => { for (const p of parts) p.destroy(); root.onclick = null; root.replaceChildren(); } };
}

function runStrips(box, e, series, route, onCursor) {
  const isW = e.kind === 'workout';
  const nz = (a) => a.map((v) => (v > 0 ? v : null));
  const ds = distances(series);
  const hr = { height: 64, minSpan: 30, series: [{ label: 'Tętno', unit: 'bpm', values: nz(series.h), color: SERIES.hr, rest: e.avgHr ? fmt(e.avgHr) : '—', restNote: 'bpm średnio' }] };
  const strips = [];
  if (isW) {
    const plan = planOf(e, series);
    strips.push({
      height: 132, zero: true,
      series: [
        ...(plan ? [{ label: 'Cel', unit: 'W', values: plan, color: SERIES.plan, step: true, area: 0.34, fillOnly: true, rest: '', restNote: 'plan' }] : []),
        { label: 'Moc', unit: 'W', values: series.p, color: SERIES.power, rest: fmt(e.avgPower), restNote: 'W średnio' },
      ],
    });
    if (series.h.some((v) => v > 0)) strips.push(hr);
    strips.push({ height: 52, minSpan: 30, series: [{ label: 'Kadencja', unit: 'obr./min', values: nz(series.c), color: SERIES.cad, rest: e.avgCadence ? fmt(e.avgCadence) : '—', restNote: 'obr./min średnio' }] });
    return new Strips(box, { x: series.p.map((_, i) => (i + 1) * series.step), kind: 'time', strips, label: 'Przebieg treningu' });
  }
  if (route) {
    strips.push({ height: 56, minSpan: 25, series: [{ label: 'Wysokość', unit: 'm n.p.m.', values: ds.map((d) => route.eleAt(Math.min(route.total, d))), color: SERIES.ele, area: 0.28, rest: fmt(route.climbedTo(e.distance).up), restNote: 'm w górę' }] });
  }
  strips.push({ height: 60, zero: true, series: [{ label: 'Prędkość', unit: 'km/h', values: series.d.map((d) => (d / series.step) * 3.6), color: SERIES.speed, digits: 1, rest: fmt(e.avgSpeed * 3.6, 1), restNote: 'km/h średnio' }] });
  strips.push({ height: 76, zero: true, ref: { value: e.avgPower }, series: [{ label: 'Moc', unit: 'W', values: series.p, color: SERIES.power, area: true, rest: fmt(e.avgPower), restNote: 'W średnio' }] });
  if (series.h.some((v) => v > 0)) strips.push(hr);
  return new Strips(box, { x: ds, x0: series.d0 || 0, x1: ds.at(-1), kind: 'km', strips, onCursor, label: 'Przebieg jazdy' });
}

/** Krótki opis jazdy na listę: „31,7 km · 1:02 · ↑ 123 m · 157 W”. */
export function rideLine(e, route) {
  if (e.kind === 'workout') return `${fmtTime(e.elapsed ?? e.movingTime)} · ${fmt(e.avgPower)} W · TSS ${fmt(e.tss ?? 0)}`;
  const gain = e.gain ?? route?.climbedTo(e.distance).up;
  return `${fmt(e.distance / 1000, 1)} km · ${fmtTime(e.movingTime)}${gain != null ? ` · ↑ ${fmt(gain)} m` : ''} · ${fmt(e.avgPower)} W`;
}
