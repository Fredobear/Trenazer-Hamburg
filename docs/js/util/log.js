// Dziennik diagnostyczny (pokazywany w aplikacji, do skopiowania przy zgłaszaniu problemów).
// Zapisywany w pamięci przeglądarki razem z poprzednimi sesjami (ostatnie ~700 wpisów), więc po zamknięciu
// i ponownym otwarciu aplikacji – nawet kilka razy – widać też, co działo się wcześniej w trakcie jazdy.
const MAX = 500; // wpisy bieżącej sesji w pamięci
const KEEP = 700; // wpisy zapisywane w telefonie (poprzednie sesje + bieżąca)
const KEY = 'th.log';
const lines = [];
const listeners = new Set();

const store = (() => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
})();

const started = (() => {
  try { return new Date().toLocaleString('pl-PL'); } catch { return new Date().toISOString(); }
})();
const header = `--- sesja ${started} ---`;

// Poprzednie sesje – osobno, żeby nie mieszać z bieżącą.
let previous = [];
try { previous = (store?.getItem(KEY) || '').split('\n').filter(Boolean).slice(-KEEP); } catch { previous = []; }
if (previous.length && !previous[0].startsWith('---')) previous.unshift('--- poprzednia sesja ---');

let saveTimer = null;
function persist() {
  saveTimer = null;
  try { store?.setItem(KEY, [...previous, header, ...lines].slice(-KEEP).join('\n')); } catch { /* brak miejsca – trudno */ }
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

export const getLog = () => [...previous, `--- ta sesja (${started}) ---`, ...lines].join('\n');

export function onLog(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Zapis od razu (np. przy zamykaniu strony). */
export function flushLog() {
  if (saveTimer) { clearTimeout(saveTimer); persist(); }
}
