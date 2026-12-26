// Wykresy treningu mocy: odcinki jako słupki w kolorach stref, linia FTP i pozycja zawodnika.
import { zoneColor, fracAt, ZONES } from '../sim/workouts.js';
import { prepare } from './profile.js';
import { fmt, fmtClock } from './format.js';

const INK = { text: '#9bb0ba', fog: '#eef4f3', night: '#0a161d' };
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';

/**
 * Trening na płótnie. run – WorkoutRun (cele z bieżącą intensywnością), ftp [W].
 * from/to [s] – okno czasu (domyślnie cały trening); ahead – najbliższe minuty z mocą odcinków;
 * plain – sylwetka treningu na ekranie Start (bez osi i zawodnika).
 */
export function drawWorkout(canvas, run, { ftp, from = 0, to = run.plan.total, ahead = false, plain = false } = {}) {
  const { ctx, w, h } = prepare(canvas);
  if (w < 10 || h < 10) return;
  const plan = run.plan;
  if (plain) to = plan.typical || to;
  const t = Math.min(run.t, plan.total);
  const span = Math.max(1, to - from);
  const pad = plain ? { l: 0, r: 0, t: 14, b: 0 } : { l: 1, r: 1, t: ahead ? 20 : 8, b: 15 };
  const iw = w - pad.l - pad.r;
  const base = h - pad.b;
  const ih = base - pad.t;
  // Skala do najmocniejszego odcinka w oknie (co najmniej 115% FTP, żeby linia FTP była zawsze widoczna).
  let top = plain ? 1.05 : 1.15;
  for (const s of plan.steps) if (s.start < to && s.start + s.dur > from) top = Math.max(top, Math.max(s.from, s.to) * run.scale + 0.05);
  const X = (x) => pad.l + ((x - from) / span) * iw;
  const Y = (f) => base - (f / top) * ih;
  // Odcinki: osobne bloki z odstępem. Moc narastająca dzielona tam, gdzie zmienia się strefa (kolor) i przy zawodniku.
  for (const s of plan.steps) {
    const a = Math.max(from, s.start), b = Math.min(to, s.start + s.dur);
    if (b <= a) continue;
    const gap = X(b) - X(a) > 5 ? 1.5 : X(b) - X(a) > 2 ? 0.6 : 0;
    const cuts = [a, b];
    if (!plain && t > a && t < b) cuts.push(t);
    if (s.from !== s.to) {
      for (const z of ZONES) {
        const x = s.start + ((z.max / run.scale - s.from) / (s.to - s.from)) * s.dur;
        if (x > a && x < b) cuts.push(x);
      }
    }
    cuts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const ta = cuts[k], tb = cuts[k + 1];
      const f1 = run.frac(ta + 0.001), f2 = run.frac(tb - 0.001);
      const x1 = X(ta), x2 = X(tb) - (tb === b ? gap : 0);
      ctx.fillStyle = zoneColor((f1 + f2) / 2);
      ctx.globalAlpha = plain ? 1 : tb <= t ? 0.38 : 0.95;
      ctx.beginPath();
      ctx.moveTo(x1, base); ctx.lineTo(x1, Y(f1)); ctx.lineTo(x2, Y(f2)); ctx.lineTo(x2, base);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Linia FTP
  const yF = Math.round(Y(1)) + 0.5;
  ctx.strokeStyle = plain ? 'rgba(238,244,243,0.28)' : 'rgba(155,176,186,0.6)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.moveTo(pad.l, yF); ctx.lineTo(w - pad.r, yF); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `11px ${FONT}`;
  ctx.fillStyle = INK.text;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = plain ? 'left' : 'right';
  if (plain || ahead) ctx.fillText(`FTP ${fmt(ftp)} W`, plain ? 18 : w - pad.r - 2, yF - 2);
  if (plain) return;
  // Moc najbliższych odcinków nad słupkami
  if (ahead) {
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = INK.fog;
    for (const s of plan.steps) {
      const a = Math.max(from, s.start, t);
      const b = Math.min(to, s.start + s.dur);
      const f1 = run.frac(s.start + 0.01);
      const f2 = run.frac(s.start + s.dur - 0.01);
      const label = Math.abs(f1 - f2) * ftp < 3 ? fmt(f1 * ftp) : `${fmt(f1 * ftp)}→${fmt(f2 * ftp)}`;
      const tw = ctx.measureText(label).width;
      if (b - a < 1 || X(b) - X(a) < tw + 4) continue;
      const half = tw / 2 + 2;
      ctx.fillText(label, Math.min(w - pad.r - half, Math.max(pad.l + half, (X(a) + X(b)) / 2)), Math.max(pad.t - 3, Y(Math.max(f1, f2)) - 4));
    }
  }
  // Pozycja zawodnika
  if (t >= from && t <= to) {
    const mx = Math.max(6, Math.min(w - 6, X(t)));
    ctx.strokeStyle = INK.fog;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mx, pad.t - 4); ctx.lineTo(mx, base); ctx.stroke();
    ctx.fillStyle = INK.night;
    ctx.beginPath(); ctx.arc(mx, Y(run.frac(t)), 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = INK.fog;
    ctx.beginPath(); ctx.arc(mx, Y(run.frac(t)), 4.5, 0, Math.PI * 2); ctx.fill();
  }
  // Oś czasu
  ctx.fillStyle = INK.text;
  ctx.font = `11px ${FONT}`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText(ahead ? fmtClock(Math.max(from, 0)) : '0', pad.l, h);
  ctx.textAlign = 'right';
  ctx.fillText(ahead ? `+${fmtClock(Math.max(0, to - t))}` : fmtClock(plan.total), w - pad.r, h);
}

/** Miniatura treningu na liście (SVG): sylwetka w kolorach stref. */
export function workoutSpark(plan, { w = 92, h = 44, cols = 46 } = {}) {
  const total = plan.typical || plan.total;
  const top = Math.max(1.1, Math.min(plan.max, 1.55));
  let rects = '';
  let run = null;
  const flush = () => { if (run) rects += `<rect x="${run.x.toFixed(2)}" y="${(h - run.h).toFixed(2)}" width="${(run.w + 0.2).toFixed(2)}" height="${run.h.toFixed(2)}" fill="${run.c}"/>`; };
  for (let i = 0; i < cols; i++) {
    const a = (i / cols) * total;
    const b = ((i + 1) / cols) * total;
    let f = 0;
    for (let k = 0; k < 4; k++) f = Math.max(f, fracAt(plan, a + ((b - a) * (k + 0.5)) / 4));
    const bh = Math.max(1, (Math.min(f, top) / top) * (h - 2));
    const c = zoneColor(f);
    if (run && run.c === c && Math.abs(run.h - bh) < 0.01) { run.w += w / cols; continue; }
    flush();
    run = { x: (i * w) / cols, w: w / cols, h: bh, c };
  }
  flush();
  return `<svg class="wspark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${rects}</svg>`;
}
