// Dziennik diagnostyczny (pokazywany w aplikacji, do skopiowania przy zgłaszaniu problemów).
// Zapisywany w pamięci przeglądarki, więc po zamknięciu i ponownym otwarciu aplikacji widać też poprzednią sesję
// (np. co działo się z manetką w trakcie jazdy, która skończyła się przeładowaniem strony).
const MAX = 500;
const KEY = 'th.log';
const lines = [];
const listeners = new Set();

const store = (() => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
})();

// Poprzednia sesja (ostatnie wpisy) – osobno, żeby nie mieszać z bieżącą.
let previous = [];
try { previous = (store?.getItem(KEY) || '').split('\n').filter(Boolean).slice(-300); } catch { previous = []; }

let saveTimer = null;
function persist() {
  saveTimer = null;
  try { store?.setItem(KEY, lines.join('\n')); } catch { /* brak miejsca – trudno */ }
}

export function log(...parts) {
  const ts = new Date().toTimeString().slice(0, 8);
  const msg = parts.map((p) => (typeof p === 'string' ? p : safeJson(p))).join(' ');
  const line = `${ts} ${msg}`;
  lines.push(line);
  if (lines.length > MAX) lines.shift();
  try { console.log('[trenazer]', msg); } catch { /* brak konsoli */ }
  for (const fn of listeners) fn(line);
  if (store && !saveTimer) saveTimer = setTimeout(persist, 2000);
}

function safeJson(x) {
  try { return JSON.stringify(x); } catch { return String(x); }
}

export const getLog = () => (previous.length
  ? `--- poprzednia sesja ---\n${previous.join('\n')}\n--- ta sesja (${new Date().toLocaleDateString('pl-PL')}) ---\n`
  : '') + lines.join('\n');

export function onLog(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Zapis od razu (np. przy zamykaniu strony). */
export function flushLog() {
  if (saveTimer) { clearTimeout(saveTimer); persist(); }
}
