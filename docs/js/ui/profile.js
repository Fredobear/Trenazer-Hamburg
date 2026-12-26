// Rysowanie profilu wysokości: cała trasa i najbliższe kilometry. Kolor = nachylenie.
import { fmt } from './format.js';

const INK = { text: '#9bb0ba', dim: '#6c8794', fog: '#eef4f3', night: '#0a161d', corner: '#dcbc4c' };
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';

export function gradeColor(g) {
  if (g <= -0.02) return '#4a9ce6';
  if (g < 0.01) return '#4f9488';
  if (g < 0.03) return '#dcbc4c';
  if (g < 0.05) return '#e0722c';
  return '#c4365f';
}

/** Płótno w rozdzielczości ekranu, wyczyszczone; zwraca kontekst i wymiary w punktach CSS. */
export function prepare(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

/** Wypełniony profil od x0 do x1 [m] w kolorach nachylenia; alpha – [wypełnienie, linia]. */
function hill(ctx, route, { from, to, X, Y, base, alpha }) {
  const a = X(from), b = X(to);
  if (b - a < 0.5) return;
  const at = (px) => from + ((px - a) / (b - a)) * (to - from);
  const grad = ctx.createLinearGradient(a, 0, b, 0);
  const stops = Math.min(160, Math.max(2, Math.round((b - a) / 3)));
  for (let i = 0; i <= stops; i++) grad.addColorStop(i / stops, gradeColor(route.gradeAt(at(a + ((b - a) * i) / stops))));
  ctx.beginPath();
  ctx.moveTo(a, Y(route.eleAt(from)));
  for (let px = a + 1; px < b; px++) ctx.lineTo(px, Y(route.eleAt(at(px))));
  ctx.lineTo(b, Y(route.eleAt(Math.min(to, route.total - 0.01))));
  ctx.strokeStyle = grad;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha[1];
  ctx.stroke();
  ctx.lineTo(b, base);
  ctx.lineTo(a, base);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.globalAlpha = alpha[0];
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Zawodnik na profilu: pionowa linia i jasna kropka z obwódką w kolorze tła. */
function rider(ctx, x, y, top, base) {
  ctx.strokeStyle = INK.fog;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, base); ctx.stroke();
  ctx.fillStyle = INK.night;
  ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = INK.fog;
  ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
}

/**
 * Cała trasa (wszystkie pętle) z zawodnikiem w odległości d. W trakcie jazdy jasne jest to, co przed nim,
 * a w podsumowaniu (done) – to, co przejechane. preview: podgląd bez zawodnika, z wysokościami; plain: sam profil.
 */
export function drawFullProfile(canvas, route, d, { preview = false, plain = false, done = false } = {}) {
  const { ctx, w, h } = prepare(canvas);
  if (w < 10 || h < 10) return;
  const pad = { l: 1, r: 1, t: preview ? 18 : plain ? 4 : 12, b: plain ? 0 : 15 };
  const minE = route.minEle - 2;
  const maxE = Math.max(route.maxEle + 3, minE + 15);
  const base = h - pad.b;
  const X = (x) => pad.l + (x / route.total) * (w - pad.l - pad.r);
  const Y = (e) => base - 2 - ((e - minE) / (maxE - minE)) * (base - 2 - pad.t);
  const at = Math.min(d, route.total);
  const bright = [0.45, 0.95], faint = [0.14, 0.4];
  if (preview || plain) hill(ctx, route, { from: 0, to: route.total, X, Y, base, alpha: bright });
  else {
    hill(ctx, route, { from: 0, to: at, X, Y, base, alpha: done ? bright : faint });
    hill(ctx, route, { from: at, to: route.total, X, Y, base, alpha: done ? faint : bright });
  }
  if (plain) return;
  ctx.strokeStyle = 'rgba(155,176,186,0.4)';
  ctx.lineWidth = 1;
  for (let L = 1; L < route.laps; L++) {
    const x = Math.round(X(L * route.lapLength)) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, base); ctx.stroke();
  }
  if (!preview) rider(ctx, Math.max(6, Math.min(w - 6, X(Math.min(d, route.total)))), Y(route.eleAt(d)), 2, base);
  ctx.fillStyle = INK.text;
  ctx.font = `11px ${FONT}`;
  if (preview) {
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`${fmt(route.minEle)}–${fmt(route.maxEle)} m n.p.m.`, pad.l + 2, 2);
  }
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText('0', pad.l, h);
  ctx.textAlign = 'right';
  ctx.fillText(`${fmt(route.total / 1000, 1)} km`, w - pad.r, h);
  if (route.laps > 1) {
    ctx.textAlign = 'center';
    for (let L = 1; L < route.laps && route.laps <= 5; L++) ctx.fillText(`${fmt((L * route.lapLength) / 1000, 1)}`, X(L * route.lapLength), h);
  }
}

/** Najbliższe kilometry (od 300 m za zawodnikiem do `ahead` przed nim). */
export function drawAhead(canvas, route, d, ahead = 3000) {
  const { ctx, w, h } = prepare(canvas);
  if (w < 10 || h < 10) return;
  const behind = 300;
  const x0 = Math.max(0, d - behind);
  const x1 = Math.min(route.total, x0 + behind + ahead);
  const pad = { l: 1, r: 1, t: 20, b: 15 };
  let mn = Infinity, mx = -Infinity;
  for (let x = x0; x <= x1; x += route.step) {
    const e = route.eleAt(x);
    if (e < mn) mn = e;
    if (e > mx) mx = e;
  }
  const span = Math.max(12, mx - mn);
  const minE = mn - span * 0.2;
  const maxE = minE + span * 1.35;
  const base = h - pad.b;
  const X = (x) => pad.l + ((x - x0) / Math.max(1, x1 - x0)) * (w - pad.l - pad.r);
  const Y = (e) => base - ((e - minE) / (maxE - minE)) * (base - pad.t);
  if (d > x0) hill(ctx, route, { from: x0, to: d, X, Y, base, alpha: [0.16, 0.45] });
  if (x1 > d) hill(ctx, route, { from: d, to: x1, X, Y, base, alpha: [0.5, 1] });
  // Znaczniki co 500 m z nachyleniem odcinka.
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 1;
  for (let k = Math.ceil(x0 / 500) * 500; k < x1; k += 500) {
    const xs = Math.round(X(k)) + 0.5;
    ctx.strokeStyle = 'rgba(155,176,186,0.16)';
    ctx.beginPath(); ctx.moveTo(xs, pad.t); ctx.lineTo(xs, base); ctx.stroke();
    if (k + 250 >= x1) continue;
    const g = route.gradeAhead(k, 500);
    const label = `${g >= 0.0005 ? '+' : ''}${fmt(g * 100, 1)}%`;
    const half = ctx.measureText(label).width / 2 + 1;
    ctx.fillStyle = Math.abs(g) >= 0.01 ? INK.fog : INK.dim;
    ctx.fillText(label, Math.min(w - pad.r - half, Math.max(pad.l + half, X(k + 250))), 3);
  }
  // Ostre zakręty i nawroty: linia i prędkość [km/h], do której trzeba zwolnić.
  ctx.font = `600 11px ${FONT}`;
  let lastLabel = -Infinity;
  for (let L = route.lapIndex(x0); L <= route.lapIndex(x1); L++) {
    for (const z of route.slow || []) {
      const pos = L * route.lapLength + z.d;
      if (pos < x0 || pos > x1) continue;
      const xs = X(pos);
      ctx.strokeStyle = 'rgba(220,188,76,0.6)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(xs, pad.t + 13); ctx.lineTo(xs, base); ctx.stroke();
      ctx.setLineDash([]);
      if (xs - lastLabel < 24) continue;
      lastLabel = xs;
      ctx.fillStyle = INK.corner;
      const right = xs > w - 24;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText(String(z.vmax), xs + (right ? -3 : 3), pad.t + 1);
    }
  }
  rider(ctx, X(d), Y(route.eleAt(d)), pad.t, base);
  ctx.fillStyle = INK.text;
  ctx.font = `11px ${FONT}`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'right';
  ctx.fillText(`+${fmt((x1 - d) / 1000, 1)} km`, w - pad.r, h);
  ctx.textAlign = 'left';
  ctx.fillText(`${fmt(route.eleAt(d), 0)} m n.p.m.`, pad.l, h);
}
