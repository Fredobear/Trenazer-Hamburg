// Mapa trasy bez zewnętrznych bibliotek: podkład z kafelków OpenStreetMap (przyciemniony w CSS), a na nim ślad –
// cała trasa słabo, przejechana część jasno. Bez internetu albo z wyłączonym podkładem zostaje sam ślad.
const TILE = 256;
const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const NS = 'http://www.w3.org/2000/svg';

/** Punkt na mapie świata 256×256 (odwzorowanie Mercatora, jak kafelki OSM w powiększeniu 0). */
export function project({ lat, lon }) {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * TILE, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE };
}

/** Widok obejmujący wszystkie punkty w polu w × h z marginesami; piksel = x · scale + ox. */
export function fitView(points, w, h, pad = {}) {
  const { t = 24, r = 24, b = 24, l = 24 } = pad;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of points) {
    const q = project(p);
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
    y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  }
  const iw = Math.max(20, w - l - r), ih = Math.max(20, h - t - b);
  const scale = Math.min(iw / Math.max(1e-9, x1 - x0), ih / Math.max(1e-9, y1 - y0), 2 ** 16);
  return { scale, ox: l + (iw - (x0 + x1) * scale) / 2, oy: t + (ih - (y0 + y1) * scale) / 2 };
}

/** Kafelki pokrywające pole. Zawsze lekko pomniejszane (128–256 px), więc na telefonie są ostre. */
export function tilesFor(view, w, h) {
  const z = Math.max(0, Math.min(18, Math.ceil(Math.log2(view.scale) - 1e-6)));
  const n = 2 ** z;
  const size = (TILE * view.scale) / n;
  const out = [];
  for (let ty = Math.max(0, Math.floor(-view.oy / size)); ty < n && ty * size + view.oy < h; ty++) {
    for (let tx = Math.floor(-view.ox / size); tx * size + view.ox < w; tx++) {
      out.push({ url: TILE_URL(z, ((tx % n) + n) % n, ty), left: tx * size + view.ox, top: ty * size + view.oy, size });
    }
  }
  return out.length <= 60 ? out : [];
}

const el = (name, attrs = {}) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Mapa w elemencie `root`. data: { route, done (m albo null), animate, pad }. */
export class RouteMap {
  constructor(root, { tiles = true } = {}) {
    this.root = root;
    this.tiles = tiles;
    this.data = null;
    root.classList.add('map');
    this.ro = new ResizeObserver(() => { if (this.data && (root.clientWidth !== this.w || root.clientHeight !== this.h)) this.draw(false); });
    this.ro.observe(root);
  }

  destroy() { this.ro.disconnect(); }

  show(data) {
    this.data = data;
    this.draw(!!data.animate);
  }

  draw(animate) {
    const { route, done = null, pad } = this.data;
    const w = (this.w = this.root.clientWidth), h = (this.h = this.root.clientHeight);
    const pts = route.shape;
    this.root.replaceChildren();
    if (!pts || w < 20 || h < 20) return;
    const view = (this.view = fitView(pts, w, h, pad));
    const at = (p) => { const q = project(p); return [q.x * view.scale + view.ox, q.y * view.scale + view.oy]; };
    if (this.tiles) this.addTiles(view, w, h);
    const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'map-line', role: 'img', 'aria-label': `Mapa trasy ${route.name}` });
    const line = (points) => {
      let d = '', lx = 0, ly = 0;
      points.forEach((p, i) => {
        const [x, y] = at(p);
        if (i && i < points.length - 1 && Math.hypot(x - lx, y - ly) < 1.3) return;
        d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
        lx = x; ly = y;
      });
      return d;
    };
    const all = line(pts);
    svg.append(el('path', { d: all, class: 'r-case' }), el('path', { d: all, class: 'r-todo' }));
    if (done != null && done > 0) {
      const lap = route.lapIndex(done);
      const local = route.local(done);
      const n = Math.max(1, Math.floor((local / route.lapLength) * (pts.length - 1)));
      const part = line([...pts.slice(0, n + 1), route.posAt(done)]);
      // Po pełnej pętli cały ślad jest jasny, a trwająca kolejna pętla to jaśniejszy środek linii.
      const main = lap > 0 ? all : part;
      svg.append(el('path', { d: main, class: 'r-done glow', pathLength: 1 }), el('path', { d: main, class: 'r-done', pathLength: 1 }));
      if (lap > 0 && done < route.total - 1) svg.append(el('path', { d: part, class: 'r-done r-again', pathLength: 1 }));
      if (animate) svg.classList.add('draw');
    }
    const [sx, sy] = at(pts[0]);
    svg.append(el('circle', { cx: sx.toFixed(1), cy: sy.toFixed(1), r: 5, class: 'm-start' }));
    if (done != null && done > 0) {
      const [ex, ey] = at(route.posAt(done));
      svg.append(el('circle', { cx: ex.toFixed(1), cy: ey.toFixed(1), r: 7, class: 'm-end' }));
    }
    this.cursor = el('circle', { r: 7, class: 'm-cursor', visibility: 'hidden' });
    svg.append(this.cursor);
    this.at = at;
    this.root.append(svg);
    if (this.tiles) this.root.append(credit());
  }

  addTiles(view, w, h) {
    const box = document.createElement('div');
    box.className = 'map-tiles';
    for (const t of tilesFor(view, w, h)) {
      const img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.referrerPolicy = 'strict-origin-when-cross-origin'; // wymóg OSM: przeglądarka podaje adres strony
      img.style.cssText = `left:${t.left.toFixed(2)}px;top:${t.top.toFixed(2)}px;width:${(t.size + 0.6).toFixed(2)}px;height:${(t.size + 0.6).toFixed(2)}px`;
      img.onload = () => img.classList.add('in');
      img.onerror = () => img.remove();
      img.src = t.url;
      box.append(img);
    }
    this.root.append(box);
  }

  /** Kropka w odległości d od startu (przesuwanie palcem po wykresie); null – schowaj. */
  point(d) {
    if (!this.cursor || !this.at) return;
    const p = d == null ? null : this.data.route.posAt(d);
    this.cursor.setAttribute('visibility', p ? 'visible' : 'hidden');
    if (!p) return;
    const [x, y] = this.at(p);
    this.cursor.setAttribute('cx', x.toFixed(1));
    this.cursor.setAttribute('cy', y.toFixed(1));
  }
}

function credit() {
  const a = document.createElement('a');
  a.className = 'map-credit';
  a.href = 'https://www.openstreetmap.org/copyright';
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = '© OpenStreetMap';
  return a;
}

/** Miniatura kształtu trasy (SVG, bez podkładu) – listy tras i jazd; done [m] podświetla przejechaną część. */
export function shapeThumb(route, { size = 56, done = null } = {}) {
  const pts = route?.shape;
  if (!pts) return '';
  const v = fitView(pts, size, size, { t: 5, r: 5, b: 5, l: 5 });
  const every = Math.max(1, Math.floor(pts.length / 160));
  const path = (a) => a.filter((_, i) => i % every === 0 || i === a.length - 1).map((p, i) => {
    const q = project(p);
    return `${i ? 'L' : 'M'}${(q.x * v.scale + v.ox).toFixed(1)} ${(q.y * v.scale + v.oy).toFixed(1)}`;
  }).join('');
  let part = '';
  if (done != null && done > 0) {
    const full = route.lapIndex(done) > 0;
    const n = Math.max(2, Math.ceil((route.local(done) / route.lapLength) * pts.length));
    part = `<path class="t-done" d="${path(full ? pts : pts.slice(0, n))}"/>`;
  }
  return `<svg class="thumb" viewBox="0 0 ${size} ${size}" aria-hidden="true"><path class="t-all" d="${path(pts)}"/>${part}</svg>`;
}
