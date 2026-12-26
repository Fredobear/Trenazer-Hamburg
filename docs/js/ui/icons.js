// Ikony (SVG, 24×24, jedna grubość linii) – wstawiane w HTML jako tekst.
const icon = (body) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  ride: icon('<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16 9 8.5h6.5L18.5 16M9 8.5 12.5 16l3-7.5M8 6h2.5M15.5 8.5 14.8 5.5H17"/>'),
  workouts: icon('<path d="M3 20h18M5 20v-5h3v5M10.5 20V6h3v14M16 20v-9h3v9"/>'),
  routes: icon('<circle cx="6" cy="18.5" r="2.2"/><circle cx="18" cy="5.5" r="2.2"/><path d="M8.2 18.5H15a3.4 3.4 0 0 0 0-6.8H9a3.1 3.1 0 0 1 0-6.2h6.8"/>'),
  progress: icon('<path d="M3 17.5 9 11l4 3.8L21 6M15.5 6H21v5.5"/>'),
  settings: icon('<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>'),
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  next: icon('<path d="M9 5.5 15.5 12 9 18.5"/>'),
  trash: icon('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 10.5v5.5M13.8 10.5v5.5"/>'),
  up: icon('<path d="M4 18.5 10.5 8l3.6 5 2-2.6L20 18.5z"/>'),
  expand: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
};
