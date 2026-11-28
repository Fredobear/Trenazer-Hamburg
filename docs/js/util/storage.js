// Trwały zapis w localStorage (ustawienia, niedokończona jazda, historia, własna trasa).
const PREFIX = 'th.';

export function load(key, fallback) {
  try {
    const s = localStorage.getItem(PREFIX + key);
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* ignoruj */ }
}
