// Wykresy podsumowania i postępów (SVG): paski jeden pod drugim na wspólnej osi – dystans, czas albo dni –
// ze wspólną linią pod palcem. Każdy pasek ma własną skalę; wartości spod palca widać w nagłówkach pasków.
import { fmt, fmtClock } from './format.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (name, attrs = {}) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const div = (cls, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return e; };

/** Równe odstępy osi: najmniejszy krok z listy, przy którym podziałek jest najwyżej n. */
export function axisStep(span, steps, n = 5) {
  return steps.find((s) => span / s <= n) ?? steps.at(-1);
}
const X_STEPS = {
  km: [100, 250, 500, 1000, 2000, 5000, 10000, 20000, 25000, 50000, 100000],
  time: [30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200],
  day: [1, 7, 14, 28, 56],
};
const GUTTER = 30; // px na podpisy skali z prawej
const Y_STEPS = [2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

const dayLabel = (d) => new Date(d * 86400000 + 43200000).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const X_TEXT = {
  km: (x, step) => `${fmt(x / 1000, step < 1000 ? 1 : 0)}`,
  time: (x) => fmtClock(x),
  day: (x) => dayLabel(x),
};
const X_CURSOR = { km: (x) => `${fmt(x / 1000, 1)} km`, time: (x) => fmtClock(x), day: (x) => dayLabel(x) };

/** Średnia z kolejnych próbek, żeby linia miała najwyżej `cols` punktów; null = przerwa w danych. */
function thin(x, values, cols) {
  const k = Math.max(1, Math.ceil(x.length / cols));
  const out = [];
  for (let i = 0; i < x.length; i += k) {
    let s = 0, n = 0;
    for (let j = i; j < Math.min(x.length, i + k); j++) if (values[j] != null) { s += values[j]; n++; }
    out.push({ x: x[Math.min(x.length - 1, i + k - 1)], v: n ? s / n : null });
  }
  return out;
}

/**
 * strips: [{ height, zero (skala od zera), minSpan, type: 'line' | 'bars', step (schodki),
 *            series: [{ label, unit, values, color, area, digits, rest (tekst bez palca), dim }], ref: { value, text } }]
 * x – położenie próbek (rosnąco), x0 – początek osi, kind: 'km' | 'time' | 'day'. onCursor(x albo null).
 */
export class Strips {
  constructor(root, { x, x0 = 0, x1 = x.at(-1), kind, strips, onCursor = null, label = 'Wykres' }) {
    Object.assign(this, { root, x, x0, x1: Math.max(x1, x0 + 1e-6), kind, strips, onCursor });
    root.classList.add('strips');
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', `${label}. Strzałki w lewo i w prawo przesuwają odczyt.`);
    this.i = null;
    this.onMove = (e) => {
      if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return;
      const r = this.root.getBoundingClientRect();
      this.setCursor(this.nearest(this.x0 + ((e.clientX - r.left) / this.pw) * (this.x1 - this.x0)));
    };
    root.addEventListener('pointerdown', this.onMove);
    root.addEventListener('pointermove', this.onMove);
    root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.setCursor(null); });
    root.addEventListener('pointercancel', () => this.setCursor(null)); // palec przewija stronę, a nie czyta wykres
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = Math.max(1, Math.round(this.x.length / 60));
      const from = this.i ?? (e.key === 'ArrowLeft' ? this.x.length : -1);
      this.setCursor(Math.max(0, Math.min(this.x.length - 1, from + (e.key === 'ArrowLeft' ? -step : step))));
    });
    root.addEventListener('blur', () => this.setCursor(null));
    this.ro = new ResizeObserver(() => { if (root.clientWidth !== this.w) this.draw(); });
    this.ro.observe(root);
    this.draw();
  }

  destroy() { this.ro.disconnect(); }

  nearest(v) {
    let lo = 0, hi = this.x.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.x[m] < v) lo = m; else hi = m; }
    return Math.abs(this.x[lo] - v) <= Math.abs(this.x[hi] - v) ? lo : hi;
  }

  px(x) { return ((x - this.x0) / (this.x1 - this.x0)) * this.pw; }

  draw() {
    this.w = this.root.clientWidth;
    this.pw = this.w - GUTTER; // z prawej zostaje miejsce na podpisy skali
    this.root.replaceChildren();
    this.lines = [];
    this.heads = [];
    if (this.w < 40) return;
    const step = axisStep(this.x1 - this.x0, X_STEPS[this.kind], this.w < 420 ? 5 : 8);
    const ticks = [];
    for (let t = Math.ceil(this.x0 / step - 1e-9) * step; t <= this.x1 + 1e-6; t += step) ticks.push(t || 0);
    for (const s of this.strips) {
      const box = div('strip');
      const head = div('strip-head');
      this.heads.push(s.series.map((q) => {
        const e = div('sv', `${q.key === false ? '' : `<i style="background:${q.color}"></i>`}<span></span><b></b><small></small>`);
        e.children[q.key === false ? 0 : 1].textContent = q.label;
        head.append(e);
        return e;
      }));
      box.append(head, this.plot(s, ticks));
      this.root.append(box);
    }
    const axis = div('strip-axis');
    for (const t of ticks) {
      const e = document.createElement('span');
      const p = this.px(t);
      e.textContent = X_TEXT[this.kind](t, step);
      e.style.left = `${p}px`;
      e.className = p < 14 ? 'a-first' : '';
      axis.append(e);
    }
    this.tip = document.createElement('b');
    this.tip.hidden = true;
    axis.append(this.tip);
    this.axis = axis;
    this.root.append(axis);
    this.setCursor(null);
  }

  plot(s, ticks) {
    const w = this.pw, h = s.height || 72;
    const pts = s.series.map((q) => (s.type === 'bars' || q.step ? q.values.map((v, i) => ({ x: this.x[i], v })) : thin(this.x, q.values, Math.floor(w / 2))));
    const seen = pts.flat().map((p) => p.v).filter((v) => v != null);
    let lo = s.zero ? 0 : Math.min(...seen), hi = Math.max(...seen, s.ref?.value ?? -Infinity);
    if (!seen.length) { lo = 0; hi = 1; }
    const span = Math.max(s.minSpan || 0, hi - lo) * 1.12 || 1;
    if (!s.zero) lo -= (span - (hi - lo)) / 2;
    const top = 6, y = (v) => h - 1 - ((v - lo) / span) * (h - 1 - top);
    const svg = svgEl('svg', { width: this.w, height: h, viewBox: `0 0 ${this.w} ${h}`, 'aria-hidden': 'true' });
    for (const t of ticks) svg.append(svgEl('line', { x1: this.px(t).toFixed(1), x2: this.px(t).toFixed(1), y1: top, y2: h, class: 'grid' }));
    const ys = axisStep(span, Y_STEPS, 2.6);
    const labels = [];
    for (let t = Math.ceil((lo + span * 0.12) / ys) * ys; t <= lo + span * 0.92; t += ys) {
      svg.append(svgEl('line', { x1: 0, x2: w, y1: y(t).toFixed(1), y2: y(t).toFixed(1), class: 'grid' }));
      const e = svgEl('text', { x: this.w, y: (y(t) + 4).toFixed(1), class: 'y-tick' });
      e.textContent = fmt(t);
      labels.push(e);
    }
    s.series.forEach((q, k) => {
      if (s.type === 'bars') {
        const bw = Math.max(1.5, Math.min(24, (w / Math.max(1, (this.x1 - this.x0))) - 2));
        for (const p of pts[k]) {
          if (!p.v) continue;
          const bh = Math.max(2, h - 1 - y(p.v));
          const r = Math.min(4, bw / 2, bh);
          const x = Math.max(0, Math.min(w - bw, this.px(p.x) - bw / 2));
          svg.append(svgEl('path', { d: `M${x.toFixed(1)} ${h}v${-(bh - r).toFixed(1)}q0 ${-r} ${r} ${-r}h${(bw - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}v${(bh - r).toFixed(1)}z`, fill: q.color }));
        }
        return;
      }
      let d = '', area = '', start = null, last = null, prev = null;
      const flush = () => { if (start != null && q.area) area += `${d.slice(d.lastIndexOf('M'))}L${last.toFixed(1)} ${h}L${start.toFixed(1)} ${h}Z`; start = null; };
      for (const p of pts[k]) {
        if (p.v == null) { flush(); prev = null; continue; }
        const px = this.px(p.x), py = y(p.v);
        if (start == null) {
          const from = q.step ? this.px(prev ?? this.x0) : px;
          d += `M${from.toFixed(1)} ${py.toFixed(1)}`;
          start = from;
          if (q.step) d += `L${px.toFixed(1)} ${py.toFixed(1)}`;
        } else d += q.step ? `V${py.toFixed(1)}H${px.toFixed(1)}` : `L${px.toFixed(1)} ${py.toFixed(1)}`;
        last = px;
        prev = p.x;
      }
      if (start != null && q.area) area += `${d.slice(d.lastIndexOf('M'))}L${last.toFixed(1)} ${h}L${start.toFixed(1)} ${h}Z`;
      if (area) svg.append(svgEl('path', { d: area, fill: q.color, 'fill-opacity': q.area === true ? 0.14 : q.area }));
      if (!q.fillOnly) svg.append(svgEl('path', { d, class: 'line', stroke: q.color, ...(q.dim ? { 'stroke-opacity': 0.75 } : {}) }));
    });
    if (s.ref) svg.append(svgEl('line', { x1: 0, x2: w, y1: y(s.ref.value).toFixed(1), y2: y(s.ref.value).toFixed(1), class: 'ref' }));
    labels.forEach((e) => svg.append(e));
    const cur = svgEl('line', { x1: 0, x2: 0, y1: 0, y2: h, class: 'cur', visibility: 'hidden' });
    svg.append(cur);
    const dots = s.type === 'bars' ? [] : s.series.map((q) => svgEl('circle', { r: 4.5, fill: q.color, class: 'dot-on', visibility: 'hidden' }));
    dots.forEach((e) => svg.append(e));
    this.lines.push({ cur, dots, y, s });
    return svg;
  }

  setCursor(i) {
    this.i = i;
    const x = i == null ? null : this.x[i];
    this.strips.forEach((s, k) => {
      const l = this.lines[k];
      if (!l) return;
      l.cur.setAttribute('visibility', i == null ? 'hidden' : 'visible');
      if (i != null) { l.cur.setAttribute('x1', this.px(x)); l.cur.setAttribute('x2', this.px(x)); }
      s.series.forEach((q, j) => {
        const v = i == null ? null : q.values[i];
        const [b, small] = [...this.heads[k][j].children].slice(-2);
        b.textContent = i == null ? q.rest ?? '' : v == null ? '—' : fmt(v, q.digits || 0);
        small.textContent = i == null ? q.restNote ?? '' : q.unit || '';
        const dot = l.dots[j];
        if (!dot) return;
        dot.setAttribute('visibility', v == null ? 'hidden' : 'visible');
        if (v != null) { dot.setAttribute('cx', this.px(x)); dot.setAttribute('cy', l.y(v)); }
      });
    });
    if (this.tip) {
      this.tip.hidden = i == null;
      this.axis.classList.toggle('on', i != null);
      if (i != null) {
        this.tip.textContent = X_CURSOR[this.kind](x);
        const half = this.tip.offsetWidth / 2;
        this.tip.style.left = `${Math.max(half, Math.min(this.w - half, this.px(x)))}px`;
      }
    }
    this.onCursor?.(x);
  }
}

/** Czas w strefach mocy: paski z nazwą, czasem i udziałem. */
export function zonesHtml(zones, defs) {
  const total = zones.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return '';
  const max = Math.max(...zones);
  return `<div class="zones">${defs.map((z, i) => {
    const s = zones[i] || 0;
    const pct = Math.round((s / total) * 100);
    const [code, ...name] = z.name.split(' ');
    return `<div class="zone${s < 1 ? ' none' : ''}"><span><b>${code}</b> ${name.join(' ')}</span>` +
      `<span class="z-bar"><i style="width:${((s / max) * 100).toFixed(1)}%;background:${z.color}"></i></span>` +
      `<span class="z-t">${fmtClock(s)}</span><span class="z-p">${pct}%</span></div>`;
  }).join('')}</div>`;
}
