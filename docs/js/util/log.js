// Dziennik diagnostyczny (pokazywany w aplikacji, do skopiowania przy zgłaszaniu problemów).
const MAX = 500;
const lines = [];
const listeners = new Set();

export function log(...parts) {
  const ts = new Date().toTimeString().slice(0, 8);
  const msg = parts.map((p) => (typeof p === 'string' ? p : safeJson(p))).join(' ');
  const line = `${ts} ${msg}`;
  lines.push(line);
  if (lines.length > MAX) lines.shift();
  try { console.log('[trenazer]', msg); } catch { /* brak konsoli */ }
  for (const fn of listeners) fn(line);
}

function safeJson(x) {
  try { return JSON.stringify(x); } catch { return String(x); }
}

export const getLog = () => lines.join('\n');
export function onLog(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
