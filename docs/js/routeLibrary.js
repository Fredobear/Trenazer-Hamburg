// Biblioteka tras: wbudowana trasa IRONMAN Hamburg i trasy wczytane z plików GPX/TCX
// (zapisane w pamięci przeglądarki). Magazyn wstrzykiwany: { load, save, remove } – jak util/storage.js.
import { Route } from './sim/route.js';
import { MAX_LAPS } from './sim/routeImport.js';

export const DEFAULT_ROUTE = 'hamburg';
const INDEX = 'routes'; // skróty tras użytkownika (do listy w ustawieniach)
const ACTIVE = 'route.active'; // wybrana trasa
const LAPS = 'route.laps'; // wybrana liczba pętli { id: n }
const DATA = (id) => `rt.${id}`; // pełne dane trasy

/** Uproszczony profil (n wartości) do miniatury na liście tras. */
export function sparkline(ele, n = 48) {
  if (!ele?.length) return [];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * ele.length);
    const b = Math.max(a + 1, Math.floor(((i + 1) / n) * ele.length));
    let s = 0;
    for (let k = a; k < b; k++) s += ele[k];
    out.push(Math.round((s / (b - a)) * 10) / 10);
  }
  return out;
}

/** Pętla (można jechać kilka okrążeń)? Stare dane bez pola `closed`: pętla, gdy laps > 1. */
export const isClosed = (data) => data.closed ?? (data.laps || 1) > 1;

export function summarize(data) {
  const closed = isClosed(data);
  return {
    id: data.id,
    name: data.name || 'Trasa',
    builtin: !!data.builtin,
    lapLength: data.lapLength ?? (data.ele.length - 1) * data.step,
    laps: Math.max(1, Math.round(data.laps || 1)),
    closed,
    kind: data.kind || (closed ? 'loop' : 'line'),
    gain: data.stats?.gain ?? 0,
    maxGrade: data.stats?.maxGrade ?? null,
    minGrade: data.stats?.minGrade ?? null,
    corners: data.slow?.length ?? 0,
    climbs: data.climbs?.length ?? null,
    eleSource: data.source?.ele ?? null,
    spark: sparkline(data.ele),
  };
}

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class RouteLibrary {
  constructor(store) {
    this.store = store;
    this.builtins = new Map();
  }

  addBuiltin(data) {
    this.builtins.set(data.id, { ...data, builtin: true });
  }

  /** Wbudowane, potem trasy użytkownika (najnowsze na górze). */
  list() {
    return [...[...this.builtins.values()].map(summarize), ...this.store.load(INDEX, [])];
  }

  has(id) {
    return this.builtins.has(id) || this.store.load(INDEX, []).some((r) => r.id === id);
  }

  get(id) {
    if (this.builtins.has(id)) return this.builtins.get(id);
    const d = this.store.load(DATA(id), null);
    return d ? { ...d, id } : null;
  }

  /** Trasa gotowa do jazdy, z wybraną liczbą pętli. */
  route(id) {
    const d = this.get(id);
    if (!d) throw new Error('Nie ma takiej trasy');
    const closed = isClosed(d);
    return new Route({ ...d, closed, laps: closed ? this.lapsFor(id, d) : 1 });
  }

  lapsFor(id, d = this.get(id)) {
    const n = this.store.load(LAPS, {})[id];
    return Number.isInteger(n) && n >= 1 && n <= MAX_LAPS ? n : Math.max(1, Math.round(d?.laps || 1));
  }

  setLaps(id, n) {
    const all = this.store.load(LAPS, {});
    all[id] = Math.max(1, Math.min(MAX_LAPS, Math.round(n) || 1));
    this.store.save(LAPS, all);
    return all[id];
  }

  activeId() {
    const id = this.store.load(ACTIVE, DEFAULT_ROUTE);
    return this.has(id) ? id : DEFAULT_ROUTE;
  }

  setActive(id) {
    this.store.save(ACTIVE, id);
  }

  /**
   * Zapisuje trasę. Ta sama nazwa i długość (±1%) co zapisana wcześniej = aktualizacja tamtej.
   * Zwraca { id, replaced }; przy braku miejsca rzuca błąd i niczego nie zmienia.
   */
  save(data) {
    const index = this.store.load(INDEX, []);
    const same = index.find((r) => r.name === data.name && Math.abs(r.lapLength - data.lapLength) <= 0.01 * data.lapLength);
    const id = data.id && !this.builtins.has(data.id) ? data.id : same?.id || newId();
    const full = { ...data, id };
    delete full.builtin;
    new Route(full); // walidacja
    const full0 = this.store.load(DATA(id), null);
    if (!this.store.save(DATA(id), full)) throw new Error('Za mało miejsca w pamięci przeglądarki – usuń nieużywaną trasę.');
    if (!this.store.save(INDEX, [summarize(full), ...index.filter((r) => r.id !== id)])) {
      if (full0) this.store.save(DATA(id), full0); else this.store.remove(DATA(id));
      throw new Error('Za mało miejsca w pamięci przeglądarki – usuń nieużywaną trasę.');
    }
    return { id, replaced: !!(same || full0) };
  }

  remove(id) {
    if (this.builtins.has(id)) return false;
    this.store.remove(DATA(id));
    this.store.save(INDEX, this.store.load(INDEX, []).filter((r) => r.id !== id));
    const laps = this.store.load(LAPS, {});
    if (id in laps) { delete laps[id]; this.store.save(LAPS, laps); }
    if (this.store.load(ACTIVE, null) === id) this.store.save(ACTIVE, DEFAULT_ROUTE);
    return true;
  }

  /** Własna trasa z poprzedniej wersji aplikacji (klucz route.custom) → do biblioteki, jako wybrana. */
  migrateLegacy() {
    const legacy = this.store.load('route.custom', null);
    if (!legacy) return null;
    let id = null;
    try {
      ({ id } = this.save({ ...legacy, name: legacy.name || 'Własna trasa' }));
      this.setActive(id);
    } catch { /* uszkodzona albo brak miejsca – pomijamy */ }
    this.store.remove('route.custom');
    return id;
  }
}
