// Formatowanie liczb po polsku (przecinek dziesiętny).
const cache = new Map();
function nf(d) {
  if (!cache.has(d)) cache.set(d, new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }));
  return cache.get(d);
}

export function fmt(x, d = 0) {
  if (!Number.isFinite(x)) return '—';
  return nf(d).format((d === 0 ? Math.round(x) : x) || 0).replace('-', '−'); // „|| 0”: bez „−0”
}

/** Czas w formacie g:mm:ss. */
export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Krótki czas: m:ss, od godziny g:mm:ss. */
export function fmtClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** Długość treningu: „45 min”, „1:05 h”. */
export function fmtDur(sec) {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
}

/** Nachylenie (ułamek) jako „+3,7”. */
export function fmtGrade(g) {
  const pct = g * 100;
  const v = Math.abs(pct) < 0.05 ? 0 : pct;
  return (v > 0 ? '+' : '') + fmt(v, 1);
}
