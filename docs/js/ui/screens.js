// Ekrany poza jazdą: listy treningów i tras, postępy, historia. Funkcje zwracają HTML; zdarzenia obsługuje app.js
// (atrybuty data-act / data-id).
import { CATEGORIES, listWorkouts, getWorkout } from '../sim/workouts.js';
import { MAX_LAPS } from '../sim/routeImport.js';
import { fmt, fmtDur } from './format.js';
import { shapeThumb } from './map.js';
import { workoutSpark } from './workoutChart.js';
import { rideLine } from './summary.js';
import { ICONS } from './icons.js';
import { esc, lapsText, plural, titleOf } from './text.js';

export const KINDS = { laps: 'pętle w pliku', loop: 'pętla', outback: 'tam i z powrotem', line: 'z punktu A do B' };
export const VERDICT = {
  none: () => 'Po pierwszych jazdach zobaczysz tu kondycję, zmęczenie i świeżość.',
  fresh: () => 'Nogi wypoczęte – dobry dzień na mocny trening.',
  ready: () => 'Obciążenie w równowadze – trenuj według planu.',
  tired: () => 'Widać zmęczenie z ostatnich dni – dziś lżej.',
  spent: () => 'Dużo treningu w krótkim czasie – odpocznij albo tylko rozkręć nogi.',
  break: (gap) => `Ostatnia jazda ${gap} dni temu – zacznij spokojniej.`,
};

const shortDate = (d) => new Date(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
const level = (n) => `<span class="lvl" role="img" aria-label="trudność ${n} z 5">${[1, 2, 3, 4, 5].map((k) => `<i${k <= n ? ' class="on"' : ''}></i>`).join('')}</span>`;

/** Najmocniejsza moc odcinków treningu jako ułamek FTP (bez rozgrzewki). */
export function peakFrac(p) {
  const main = p.steps.filter((s) => s.kind === 'work' || s.kind === 'steady');
  return main.length ? Math.max(...main.map((s) => Math.max(s.from, s.to))) : 0;
}

// ---------- Treningi ----------
export const TIMES = [
  { id: 'all', name: 'Dowolny czas', ok: () => true },
  { id: 'short', name: 'do 45 min', ok: (t) => t <= 2700 },
  { id: 'mid', name: '45–75 min', ok: (t) => t > 2700 && t <= 4500 },
  { id: 'long', name: 'ponad 75 min', ok: (t) => t > 4500 },
];

function workoutRow(p, { ftp, factor, selected, last, count }) {
  const facts = [`${p.test ? 'ok. ' : ''}${fmtDur(p.typical)}`];
  if (!p.test) facts.push(`do ${fmt(peakFrac(p) * ftp * factor)} W`, `TSS ${fmt(p.tss)}`);
  if (count) facts.push(`${count}× zrobiony, ostatnio ${shortDate(last)}`);
  return `<button type="button" class="w-row${selected ? ' on' : ''}" data-act="workout" data-id="${esc(p.id)}">${workoutSpark(p)}
    <span class="row-main"><b>${esc(p.name)}</b><small>${facts.join(' · ')}</small></span>${level(p.lvl)}</button>`;
}

export function workoutsHtml({ cat, time, ftp, factor, selectedId, rides }) {
  const done = new Map();
  for (const e of rides) {
    if (!e.workoutId || e.demo) continue;
    const d = done.get(e.workoutId) || { count: 0, last: e.date };
    d.count++;
    done.set(e.workoutId, d);
  }
  const t = TIMES.find((x) => x.id === time) ?? TIMES[0];
  const all = listWorkouts().filter((p) => t.ok(p.typical));
  let html = '';
  for (const c of CATEGORIES) {
    if (cat !== 'all' && cat !== c.id) continue;
    const list = all.filter((p) => p.cat === c.id);
    if (!list.length) continue;
    html += `<section class="group"><h2>${c.name}<small>${c.hint}</small></h2>${list.map((p) => workoutRow(p, { ftp, factor, selected: p.id === selectedId, ...done.get(p.id) })).join('')}</section>`;
  }
  return html || '<p class="note">Nie ma treningów o takiej długości w tej kategorii.</p>';
}

export const workoutFilters = () => ({
  cats: [{ id: 'all', name: 'Wszystkie' }, ...CATEGORIES].map((c) => `<button type="button" data-cat="${c.id}">${c.name}</button>`).join(''),
  times: TIMES.map((t) => `<button type="button" data-time="${t.id}">${t.name}</button>`).join(''),
});

export function todayPick(rec, { ftp, factor }) {
  const p = getWorkout(rec.id);
  const facts = [`${p.test ? 'ok. ' : ''}${fmtDur(p.typical)}`];
  if (!p.test) facts.push(`do ${fmt(peakFrac(p) * ftp * factor)} W`);
  return `<button type="button" class="pick" data-act="workout" data-id="${esc(p.id)}"><span class="pick-pic">${workoutSpark(p, { w: 320, h: 56, cols: 160 })}</span>
    <span class="pick-top">Na dziś</span><b>${esc(p.name)}</b><small>${facts.join(' · ')}</small><span class="pick-why">${esc(rec.why)}</span></button>`;
}

/** Propozycja treningu jako jeden wiersz na ekranie Start (obok wybranej trasy). */
export function todayRow(rec) {
  const p = getWorkout(rec.id);
  return `${workoutSpark(p)}<span class="row-main"><small>Na dziś zamiast trasy</small><b>${esc(p.name)}</b></span>${ICONS.next}`;
}

// ---------- Trasy ----------
function sparkSvg(vals) {
  if (!vals?.length) return '<svg class="thumb" viewBox="0 0 56 56" aria-hidden="true"></svg>';
  const w = 56, h = 56;
  const mn = Math.min(...vals), span = Math.max(15, Math.max(...vals) - mn);
  const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 10 - ((v - mn) / span) * (h - 26)).toFixed(1)}`);
  return `<svg class="thumb" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polygon class="t-prof" points="0,${h - 6} ${pts.join(' ')} ${w},${h - 6}"/></svg>`;
}

/** r – skrót trasy z biblioteki, route – pełna trasa (kształt do miniatury). */
export function routeRow(r, { route, laps, active }) {
  const dist = laps > 1 ? `${laps} × ${fmt(r.lapLength / 1000, 1)} km` : `${fmt(r.lapLength / 1000, 1)} km`;
  const facts = [dist, `↑ ${fmt((r.gain || 0) * laps)} m`];
  if (r.maxGrade != null) facts.push(`do ${fmt(r.maxGrade, 1)}%`);
  facts.push(KINDS[r.kind] && r.kind !== 'laps' ? KINDS[r.kind] : 'pętla');
  const name = esc(titleOf(r.name));
  return `<article class="r-row${active ? ' on' : ''}" data-id="${esc(r.id)}">${shapeThumb(route) || sparkSvg(r.spark)}
    <div class="row-main"><b>${name}</b><small>${facts.join(' · ')}</small>
      <div class="row-act">
        ${active ? '<span class="chosen">Wybrana</span>' : '<button type="button" class="btn small" data-act="use">Jedź tą trasą</button>'}
        ${r.closed ? `<span class="stepper"><button type="button" data-act="laps" data-d="-1" aria-label="Mniej pętli"${laps <= 1 ? ' disabled' : ''}>−</button><span>${lapsText(laps)}</span><button type="button" data-act="laps" data-d="1" aria-label="Więcej pętli"${laps >= MAX_LAPS ? ' disabled' : ''}>+</button></span>` : ''}
        ${r.builtin ? '' : `<button type="button" class="icon-btn" data-act="del" aria-label="Usuń trasę ${name}">${ICONS.trash}</button>`}
      </div></div></article>`;
}

// ---------- Postępy ----------
const hours = (s) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, '0')} h`;
const signed = (x) => `${x > 0 ? '+' : ''}${fmt(x)}`;
const dayText = (d, o) => new Date(d * 86400000 + 43200000).toLocaleDateString('pl-PL', { timeZone: 'UTC', ...o });

export function formHtml(fit) {
  const l = fit.load;
  const f = fit.form;
  const head = `<p class="verdict">${VERDICT[f.key](f.gap)}</p>`;
  if (!l) return head;
  return `${head}<div class="facts3"><div><b>${fmt(l.fit)}</b><small>kondycja</small></div><div><b>${fmt(l.fat)}</b><small>zmęczenie</small></div><div><b>${signed(l.form)}</b><small>świeżość</small></div></div>`;
}

export function ftpHtml(fit, { known, adapt }) {
  const last = fit.changes.at(-1);
  let html = `<div class="ftp-now"><b>${fmt(fit.ftp)}</b><span>W</span><small>${known
    ? fit.ftp !== fit.base ? `${signed(fit.ftp - fit.base)} W od ostatniego testu lub wpisu (${fmt(fit.base)} W)` : 'z testu albo wpisane ręcznie'
    : 'wartość na start – zrób „Test FTP – rampa”'}</small></div>`;
  if (last && adapt) {
    html += `<ul class="ftp-log">${fit.changes.slice(-4).reverse().map((c) => `<li><span>${shortDate(c.at)}</span><b class="${c.to > c.from ? 'up' : 'down'}">${signed(c.to - c.from)} W</b><span>${esc(c.why)}</span></li>`).join('')}</ul>`;
  }
  if (fit.trend) {
    const t = fit.trend;
    const d = t.before == null ? null : t.watts - t.before;
    html += `<p class="note">Przy tętnie ${t.hr} jedziesz teraz ok. <b>${fmt(t.watts)} W</b>${d == null ? '.' : d === 0 ? ' – tyle samo co wcześniej.' : ` – o ${fmt(Math.abs(d))} W ${d > 0 ? 'więcej' : 'mniej'} niż w poprzednich tygodniach.`}</p>`;
  }
  return html;
}

export function weeksHtml(list, sel) {
  const max = Math.max(3600, ...list.map((w) => w.time));
  const w = list[sel];
  const facts = w.rides
    ? [`${w.rides} ${plural(w.rides, 'jazda', 'jazdy', 'jazd')}`, hours(w.time), ...(w.distance > 500 ? [`${fmt(w.distance / 1000)} km`, `↑ ${fmt(w.gain)} m`] : []), `TSS ${fmt(w.tss)}`]
    : ['bez jazd'];
  const from = dayText(w.day, { day: 'numeric', month: 'short' }), to = dayText(w.day + 6, { day: 'numeric', month: 'short' });
  return `<div class="weeks">${list.map((x, i) => `<button type="button" data-act="week" data-i="${i}" aria-pressed="${i === sel}" aria-label="Tydzień od ${dayText(x.day, { day: 'numeric', month: 'long' })}: ${hours(x.time)}">
      <span class="wk-bar"><i style="height:${((x.time / max) * 100).toFixed(1)}%"></i></span><small>${dayText(x.day, { day: 'numeric', month: 'numeric' })}</small></button>`).join('')}</div>
    <p class="wk-text"><b>${weekName(sel, list.length, from, to)}</b> ${facts.join(' · ')}</p>`;
}
const weekName = (sel, n, from, to) => (sel === n - 1 ? 'Ten tydzień' : sel === n - 2 ? 'Poprzedni tydzień' : `${from} – ${to}`);

export function rideRow(e, route) {
  const p = e.kind === 'workout' ? getWorkout(e.workoutId) : null;
  const pic = p ? workoutSpark(p) : shapeThumb(route, { done: e.distance }) || sparkSvg(null);
  return `<button type="button" class="h-row${p ? ' work' : ''}" data-act="ride" data-id="${esc(e.id)}">${pic}
    <span class="row-main"><b>${esc(titleOf(e.route))}</b><small>${rideLine(e, route)}</small></span>
    <span class="h-date">${shortDate(e.date)}${e.demo ? '<small>demo</small>' : ''}</span></button>`;
}
