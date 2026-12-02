// Wykresy treningu mocy: odcinki jako słupki w kolorach stref, linia FTP i pozycja zawodnika.
import { zoneColor, fracAt } from '../sim/workouts.js';
import { prepare } from './profile.js';
import { fmt, fmtClock } from './format.js';

/**
 * Trening na płótnie. run – WorkoutRun (cele z bieżącą intensywnością), ftp [W].
 * from/to [s] – okno czasu (domyślnie cały trening); ahead – okno najbliższych minut z mocą odcinków.
 */
export function drawWorkout(canvas, run, { ftp, from = 0, to = run.plan.total, ahead = false } = {}) {
  const { ctx, w, h } = prepare(canvas);
  if (w < 10 || h < 10) return;
  const plan = run.plan;
  const t = Math.min(run.t, plan.total);
  const span = Math.max(1, to - from);
  const pad = { l: 2, r: 2, t: ahead ? 16 : 8, b: 14 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const cols = Math.max(1, Math.floor(iw / (ahead ? 2 : 1)));
  const fr = new Array(cols);
  // Skala do najmocniejszego odcinka w oknie (co najmniej 125% FTP, żeby linia FTP była zawsze widoczna).
  let top = 1.25;
  for (let i = 0; i < cols; i++) {
    const x = from + ((i + 0.5) / cols) * span;
    fr[i] = x <= plan.total ? run.frac(x) : null;
    if (fr[i] != null && fr[i] + 0.06 > top) top = fr[i] + 0.06;
  }
  const X = (x) => pad.l + ((x - from) / span) * iw;
  const Y = (f) => h - pad.b - (f / top) * ih;
  for (let i = 0; i < cols; i++) {
    if (fr[i] == null) continue;
    const x = from + ((i + 0.5) / cols) * span;
    const y = Y(fr[i]);
    ctx.globalAlpha = x < t ? 0.35 : 0.95;
    ctx.fillStyle = zoneColor(fr[i]);
    ctx.fillRect(pad.l + (i * iw) / cols, y, iw / cols + 0.5, h - pad.b - y);
  }
  ctx.globalAlpha = 1;
  // Linia FTP
  const yF = Y(1);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(pad.l, yF); ctx.lineTo(w - pad.r, yF); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '10px -apple-system, system-ui, sans-serif';
  ctx.fillStyle = '#8b96a5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`FTP ${fmt(ftp)} W`, pad.l + 2, yF - 1);
  // Moc najbliższych odcinków nad słupkami
  if (ahead) {
    ctx.font = '600 11px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const s of plan.steps) {
      const a = Math.max(from, s.start, t);
      const b = Math.min(to, s.start + s.dur);
      if (b - a < 1 || X(b) - X(a) < 30) continue;
      const f1 = run.frac(s.start + 0.01);
      const f2 = run.frac(s.start + s.dur - 0.01);
      const label = Math.abs(f1 - f2) * ftp < 3 ? fmt(f1 * ftp) : `${fmt(f1 * ftp)}→${fmt(f2 * ftp)}`;
      const fm = Math.max(f1, f2);
      ctx.fillStyle = zoneColor(fm);
      const half = ctx.measureText(label).width / 2 + 2;
      ctx.fillText(label, Math.min(w - pad.r - half, Math.max(pad.l + half, (X(a) + X(b)) / 2)), Math.max(pad.t + 1, Y(fm) - 2));
    }
  }
  // Pozycja zawodnika
  if (t >= from && t <= to) {
    const mx = X(t);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(mx, pad.t - (ahead ? 0 : 4)); ctx.lineTo(mx, h - pad.b); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(mx, Y(run.frac(t)), ahead ? 5 : 4, 0, Math.PI * 2); ctx.fill();
  }
  // Oś czasu
  ctx.fillStyle = '#8b96a5';
  ctx.font = '10px -apple-system, system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText(fmtClock(from), pad.l, h);
  ctx.textAlign = 'right';
  ctx.fillText(ahead ? `+${fmtClock(Math.max(0, to - t))}` : fmtClock(plan.total), w - pad.r, h);
}

/** Miniatura treningu na liście (SVG): słupki w kolorach stref. */
export function workoutSpark(plan, { w = 72, h = 36, cols = 48 } = {}) {
  const total = plan.typical || plan.total;
  const top = Math.max(1.3, Math.min(plan.max, 1.6));
  let rects = '';
  for (let i = 0; i < cols; i++) {
    const a = (i / cols) * total;
    const b = ((i + 1) / cols) * total;
    let f = 0;
    for (let k = 0; k < 4; k++) f = Math.max(f, fracAt(plan, a + ((b - a) * (k + 0.5)) / 4));
    const bh = Math.max(1, (Math.min(f, top) / top) * (h - 3));
    rects += `<rect x="${((i * w) / cols).toFixed(2)}" y="${(h - bh).toFixed(2)}" width="${(w / cols + 0.25).toFixed(2)}" height="${bh.toFixed(2)}" fill="${zoneColor(f)}"/>`;
  }
  return `<svg class="wspark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${rects}</svg>`;
}
