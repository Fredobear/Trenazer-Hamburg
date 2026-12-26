// Zapisane jazdy (pamięć przeglądarki). Lista `history` (najnowsze na górze) ma same liczby potrzebne do historii
// i analizy formy; przebieg jazdy (wykresy, mapa) leży osobno pod kluczem rs.<id>, dla ostatnich MAX_SERIES jazd.
// Magazyn wstrzykiwany: { load, save, remove } – jak util/storage.js.
const KEY = 'history';
const SERIES = (id) => `rs.${id}`;
export const MAX_RIDES = 400;
export const MAX_SERIES = 60;

let seq = 0;
const newId = () => `j${Date.now().toString(36)}${(seq++ % 36).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export class RideStore {
  constructor(store) {
    this.store = store;
    this.items = null;
  }

  /** Wszystkie jazdy, najnowsze na górze. Wpisy z poprzednich wersji (bez id) dostają id z daty. */
  list() {
    if (this.items) return this.items;
    const raw = this.store.load(KEY, []);
    this.items = (Array.isArray(raw) ? raw : []).filter((e) => e && e.date);
    let changed = this.items.length !== raw.length;
    const seen = new Set();
    for (const e of this.items) {
      if (e.id && !seen.has(e.id)) { seen.add(e.id); continue; }
      let id = `s${(Date.parse(e.date) || 0).toString(36)}`;
      while (seen.has(id)) id += 'x';
      e.id = id;
      seen.add(id);
      changed = true;
    }
    if (changed) this.store.save(KEY, this.items);
    return this.items;
  }

  get(id) { return this.list().find((e) => e.id === id) ?? null; }

  /** Przebieg jazdy albo null (stare jazdy, zwolnione miejsce). */
  series(id) { return this.store.load(SERIES(id), null); }

  /** Zapisuje jazdę i jej przebieg. Gdy brakuje miejsca, znikają przebiegi najstarszych jazd – same jazdy zostają. */
  add(entry, series = null) {
    const list = this.list();
    const e = { ...entry, id: newId() };
    if (series) {
      let ok = this.store.save(SERIES(e.id), series);
      while (!ok && this.dropOldestSeries()) ok = this.store.save(SERIES(e.id), series);
      e.s = ok ? 1 : 0;
    }
    list.unshift(e);
    while (list.length > MAX_RIDES) this.store.remove(SERIES(list.pop().id));
    while (list.filter((x) => x.s).length > MAX_SERIES) this.dropOldestSeries();
    this.full = !this.saveList(); // true: jazda jest tylko w pamięci, nie zmieściła się w telefonie
    return e;
  }

  update(id, patch) {
    const e = this.get(id);
    if (!e) return null;
    Object.assign(e, patch);
    this.saveList();
    return e;
  }

  remove(id) {
    const list = this.list();
    const i = list.findIndex((e) => e.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    this.store.remove(SERIES(id));
    this.saveList();
    return true;
  }

  dropOldestSeries() {
    const list = this.list();
    for (let i = list.length - 1; i >= 0; i--) {
      if (!list[i].s) continue;
      list[i].s = 0;
      this.store.remove(SERIES(list[i].id));
      return true;
    }
    return false;
  }

  /** Zapisuje listę, w razie potrzeby zwalniając miejsce po najstarszych przebiegach. Zwraca false, gdy się nie udało. */
  saveList() {
    let ok = this.store.save(KEY, this.items);
    while (!ok && this.dropOldestSeries()) ok = this.store.save(KEY, this.items);
    return ok;
  }
}

/** Najlepsze moce z innych jazd (bez demo): { 60: W, … } – do oznaczania rekordów. */
export function bestOf(rides, exceptId = null) {
  const out = {};
  for (const e of rides) {
    if (e.demo || e.id === exceptId || !e.best) continue;
    for (const [w, p] of Object.entries(e.best)) if (p > (out[w] || 0)) out[w] = p;
  }
  return out;
}

/** Poprzednia jazda tą samą trasą o podobnym dystansie (±25%) – do porównania w podsumowaniu. */
export function previousSimilar(rides, entry) {
  if (!entry || entry.kind === 'workout') return null;
  const at = Date.parse(entry.date);
  return rides.find((e) => e.id !== entry.id && !e.demo === !entry.demo && e.kind !== 'workout' && Date.parse(e.date) < at &&
    (entry.routeId && e.routeId ? e.routeId === entry.routeId : e.route === entry.route) &&
    e.distance > 2000 && Math.abs(e.distance - entry.distance) <= 0.25 * entry.distance) ?? null;
}
