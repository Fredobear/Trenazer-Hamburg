// Drobne funkcje tekstowe wspólne dla ekranów.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Polska odmiana: 1 pętla, 2–4 pętle, 5 pętli (12–14 pętli). */
export function plural(n, one, few, many) {
  const t = n % 100, u = n % 10;
  if (n === 1) return one;
  return u >= 2 && u <= 4 && (t < 12 || t > 14) ? few : many;
}
/** Tytuł trasy lub jazdy: bez dopisku „– trasa rowerowa” w nazwie wbudowanego Hamburga. */
export const titleOf = (name) => String(name || 'Jazda').replace(/ – trasa rowerowa$/, '');
export const lapsText = (n) => `${n} ${plural(n, 'pętla', 'pętle', 'pętli')}`;
