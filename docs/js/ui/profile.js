// Rysowanie profilu wysokości: cała trasa i najbliższe kilometry.
import { fmt } from './format.js';

export function gradeColor(g) {
  if (g <= -0.02) return '#4da3ff';
  if (g < 0.01) return '#3ccf73';
  if (g < 0.03) return '#f2c94c';
  if (g < 0.05) return '#f2994a';
  return '#eb5757';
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

/** Cała trasa (wszystkie pętle) z pozycją zawodnika; preview: podgląd bez zawodnika, z wysokościami. */
export function drawFullProfile(canvas, route, d, { preview = false } = {}) {
  const { ctx, w, h } = prepare(canvas);
  if (w < 10 || h < 10) return;
  const pad = { l: 2, r: 2, t: preview ? 16 : 8, b: 14 };
  const minE = route.minEle - 2;
  const maxE = Math.max(route.maxEle + 3, minE + 15);
  const iw = w - pad.l - pad.r;
  const X = (x) => pad.l + (x / route.total) * iw;
  const Y = (e) => h - pad.b - ((e - minE) / (maxE - minE)) * (h - pad.t - pad.b);
  const cols = Math.max(1, Math.floor(iw));
  for (let i = 0; i < cols; i++) {
    const x = ((i + 0.5) / cols) * route.total;
    const y = Y(route.eleAt(x));
    ctx.globalAlpha = x <= d ? 0.35 : 0.95;
    ctx.fillStyle = gradeColor(route.gradeAt(x));
    ctx.fillRect(pad.l + i, y, 1.02, h - pad.b - y);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.setLineDash([3, 3]);
  for (let L = 1; L < route.laps; L++) {
    const x = X(L * route.lapLength);
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
  }
  ctx.setLineDash([]);
  if (!preview) {
    const mx = X(Math.min(d, route.total));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(mx, pad.t - 4); ctx.lineTo(mx, h - pad.b); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(mx, Y(route.eleAt(d)), 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#8b96a5';
  ctx.font = '10px -apple-system, system-ui, sans-serif';
  if (preview) {
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`${fmt(route.minEle)}–${fmt(route.maxEle)} m n.p.m.`, pad.l + 2, 2);
  }
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText('0 km', pad.l, h);
  ctx.textAlign = 'right';
  ctx.fillText(`${fmt(route.total / 1000, 1)} km`, w - pad.r, h);
  if (route.laps > 1) {
    ctx.textAlign = 'center';
    ctx.fillText(`${fmt(route.lapLength / 1000, 1)}`, X(route.lapLength), h);
  }
}

/** Najbliższe kilometry (od 300 m za zawodnikiem do `ahead` przed nim). */
export function drawAhead(canvas, route, d, ahead = 3000) {
  const { ctx, w, h } = prepare(canvas);
  if (w < 10 || h < 10) return;
  const behind = 300;
  const x0 = Math.max(0, d - behind);
  const x1 = Math.min(route.total, x0 + behind + ahead);
  const pad = { l: 2, r: 2, t: 16, b: 14 };
  let mn = Infinity, mx = -Infinity;
  for (let x = x0; x <= x1; x += route.step) {
    const e = route.eleAt(x);
    if (e < mn) mn = e;
    if (e > mx) mx = e;
  }
  const span = Math.max(12, mx - mn);
  const minE = mn - span * 0.15;
  const maxE = minE + span * 1.3;
  const iw = w - pad.l - pad.r;
  const X = (x) => pad.l + ((x - x0) / (x1 - x0)) * iw;
  const Y = (e) => h - pad.b - ((e - minE) / (maxE - minE)) * (h - pad.t - pad.b);
  const cols = Math.max(1, Math.floor(iw / 2));
  for (let i = 0; i < cols; i++) {
    const x = x0 + ((i + 0.5) / cols) * (x1 - x0);
    const y = Y(route.eleAt(x));
    ctx.globalAlpha = x <= d ? 0.4 : 1;
    ctx.fillStyle = gradeColor(route.gradeAt(x));
    ctx.fillRect(pad.l + (i * iw) / cols, y, iw / cols + 0.5, h - pad.b - y);
  }
  ctx.globalAlpha = 1;
  // Znaczniki co 500 m z nachyleniem odcinka.
  ctx.font = '600 11px -apple-system, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let k = Math.ceil(x0 / 500) * 500; k < x1; k += 500) {
    const xs = X(k);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.moveTo(xs, pad.t); ctx.lineTo(xs, h - pad.b); ctx.stroke();
    const g = route.gradeAhead(k, 500);
    if (k + 250 < x1) {
      ctx.fillStyle = gradeColor(g);
      const label = `${g >= 0.0005 ? '+' : ''}${fmt(g * 100, 1)}%`;
      const half = ctx.measureText(label).width / 2 + 1;
      ctx.fillText(label, Math.min(w - pad.r - half, Math.max(pad.l + half, X(k + 250))), 2);
    }
  }
  // Ostre zakręty i nawroty: przerywana linia i prędkość [km/h], do której trzeba zwolnić.
  ctx.font = '600 10px -apple-system, system-ui, sans-serif';
  let lastLabel = -Infinity;
  for (let L = route.lapIndex(x0); L <= route.lapIndex(x1); L++) {
    for (const z of route.slow || []) {
      const pos = L * route.lapLength + z.d;
      if (pos < x0 || pos > x1) continue;
      const xs = X(pos);
      ctx.strokeStyle = 'rgba(242, 201, 76, 0.6)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(xs, pad.t + 12); ctx.lineTo(xs, h - pad.b); ctx.stroke();
      ctx.setLineDash([]);
      if (xs - lastLabel < 22) continue;
      lastLabel = xs;
      ctx.fillStyle = '#f2c94c';
      const right = xs > w - 22;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText(String(z.vmax), xs + (right ? -3 : 3), pad.t + 1);
    }
  }
  const mxp = X(d);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(mxp, pad.t); ctx.lineTo(mxp, h - pad.b); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(mxp, Y(route.eleAt(d)), 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8b96a5';
  ctx.font = '10px -apple-system, system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'right';
  ctx.fillText(`+${fmt((x1 - d) / 1000, 1)} km`, w - pad.r, h);
  ctx.textAlign = 'left';
  ctx.fillText(`${fmt(route.eleAt(d), 0)} m n.p.m.`, pad.l, h);
}
