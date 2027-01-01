const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  home: '<path d="M3.5 10.5 12 3l8.5 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6h5v6"/>',
  book: '<path d="M4 19.2A2.8 2.8 0 0 1 6.8 16.4H20"/><path d="M6.8 2.5H20v18.3H6.8A2.8 2.8 0 0 1 4 18V5.3a2.8 2.8 0 0 1 2.8-2.8Z"/><path d="M8 7h8"/><path d="M8 11h5"/>',
  bookOpen: '<path d="M2.5 5.5A2.5 2.5 0 0 1 5 3h5.5A2 2 0 0 1 12 5v16a2.4 2.4 0 0 0-2-1H4.5a2 2 0 0 1-2-2Z"/><path d="M21.5 5.5A2.5 2.5 0 0 0 19 3h-5.5A2 2 0 0 0 12 5v16a2.4 2.4 0 0 1 2-1h5.5a2 2 0 0 0 2-2Z"/>',
  swap: '<path d="M4 8h14"/><path d="m14 4 4 4-4 4"/><path d="M20 16H6"/><path d="m10 12-4 4 4 4"/>',
  users: '<path d="M16 21v-1.8a4 4 0 0 0-4-4H6.5a4 4 0 0 0-4 4V21"/><circle cx="9.2" cy="7.2" r="4"/><path d="M22 21v-1.6a4 4 0 0 0-3-3.85"/><path d="M16 3.4a4 4 0 0 1 0 7.5"/>',
  user: '<circle cx="12" cy="8" r="4.2"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  userPlus: '<circle cx="9.5" cy="8" r="4"/><path d="M2.5 21a7 7 0 0 1 14 0"/><path d="M19 8v6"/><path d="M16 11h6"/>',
  bookmark: '<path d="M6 4.5A2.5 2.5 0 0 1 8.5 2h7A2.5 2.5 0 0 1 18 4.5V21l-6-3.5L6 21Z"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h2l4 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M14 8.5a5 5 0 0 1 0 7"/><path d="M17.5 5.5a9 9 0 0 1 0 13"/>',
  chart: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/><path d="M19 20v-3"/>',
  activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.35a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.65 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.65a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.65a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.35 9c.08.39.3.73.62.97.27.22.6.34.94.34H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z"/>',
  bell: '<path d="M18 8.2a6 6 0 0 0-12 0c0 7-3 7-3 8.8h18c0-1.8-3-1.8-3-8.8Z"/><path d="M9.8 21a2.3 2.3 0 0 0 4.4 0"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12"/><path d="M18 6 6 18"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  arrowRight: '<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H4"/><path d="m10 6-6 6 6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  logout: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M21 19V5a2 2 0 0 0-2-2h-6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  trash: '<path d="M3.5 6h17"/><path d="M8 6V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 4v2"/><path d="M18.5 6 17.7 20a2 2 0 0 1-2 1.8H8.3a2 2 0 0 1-2-1.8L5.5 6"/><path d="M10 10.5v6"/><path d="M14 10.5v6"/>',
  eye: '<path d="M2.2 12S5.5 5 12 5s9.8 7 9.8 7-3.3 7-9.8 7-9.8-7-9.8-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.2A10.7 10.7 0 0 1 12 5c6.5 0 9.8 7 9.8 7a17 17 0 0 1-2.2 3.2"/><path d="M6.5 6.8C3.8 8.6 2.2 12 2.2 12s3.3 7 9.8 7a10 10 0 0 0 4.3-.95"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  heart: '<path d="M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 5.9l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6l1.2 1.2L12 21l7.6-7.5 1.2-1.2a5.4 5.4 0 0 0 0-7.6Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M16 2.5v4"/><path d="M8 2.5v4"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 17.5h.01"/><path d="M12 17.5h.01"/>',
  alertTriangle: '<path d="M10.3 3.7 2.2 17.5A2 2 0 0 0 3.9 20.5h16.2a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5"/><path d="M12 17h.01"/>',
  alertCircle: '<circle cx="12" cy="12" r="9.2"/><path d="M12 7.5v5.2"/><path d="M12 16.5h.01"/>',
  info: '<circle cx="12" cy="12" r="9.2"/><path d="M12 11v5"/><path d="M12 7.5h.01"/>',
  check: '<path d="m4.5 12.5 5 5 10-11"/>',
  checkCircle: '<circle cx="12" cy="12" r="9.2"/><path d="m8 12.2 2.7 2.7L16.2 9"/>',
  refresh: '<path d="M20.5 11a8.5 8.5 0 1 0-2.1 6.2"/><path d="M20.5 4.5V11H14"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 20h16"/>',
  filter: '<path d="M4 5h16l-6.2 7.2v6.3l-3.6 1.8v-8.1Z"/>',
  mail: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3.5 6.5 8.5 6 8.5-6"/>',
  phone: '<path d="M20.5 16.6v2.7a2 2 0 0 1-2.2 2 19.7 19.7 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.7 19.7 0 0 1 .6 3.7 2 2 0 0 1 2.6 1.5h2.7A2 2 0 0 1 7.3 3.2a12.8 12.8 0 0 0 .7 2.8 2 2 0 0 1-.45 2.1L6.4 9.2a16 16 0 0 0 6 6l1.1-1.15a2 2 0 0 1 2.1-.45 12.8 12.8 0 0 0 2.8.7 2 2 0 0 1 2.1 2.3Z"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  pin: '<path d="M12 17v5"/><path d="M7 3h10l-1.3 5.2 2.8 3.3H5.5l2.8-3.3Z"/><path d="M9 11.5h6"/>',
  star: '<path d="m12 2.8 2.85 5.8 6.4.93-4.63 4.52 1.1 6.35L12 17.4l-5.72 3 1.1-6.35L2.75 9.53l6.4-.93Z"/>',
  message: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-4-.9L3 21l1.85-4.55A8.35 8.35 0 0 1 4 11.5 8.4 8.4 0 0 1 12.4 3 8.4 8.4 0 0 1 21 11.5Z"/>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/>',
  xCircle: '<circle cx="12" cy="12" r="9.2"/><path d="m9 9 6 6"/><path d="m15 9-6 6"/>',
  key: '<circle cx="7.5" cy="15.5" r="4"/><path d="m10.5 12.5 8.5-8.5"/><path d="m16 7 2.5 2.5"/><path d="m13.5 9.5 2 2"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M7 3v6h9V3"/><path d="M7 21v-7h10v7"/>',
  wallet: '<path d="M20 7V5.5A2.5 2.5 0 0 0 17.5 3h-12A2.5 2.5 0 0 0 3 5.5v13A2.5 2.5 0 0 0 5.5 21h13a2.5 2.5 0 0 0 2.5-2.5V17"/><path d="M3 7h17.5A1.5 1.5 0 0 1 22 8.5v7a1.5 1.5 0 0 1-1.5 1.5H16a4 4 0 0 1 0-8h6"/><path d="M16.5 12h.01"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  filterLines: '<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  circle: '<circle cx="12" cy="12" r="8.5"/>',
  dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  sort: '<path d="M8 5v14"/><path d="m4 9 4-4 4 4"/><path d="M16 19V5"/><path d="m12 15 4 4 4-4"/>',
  library: '<path d="M3 21V8l6-4v17"/><path d="M9 21V10l6-4v15"/><path d="M15 21V12l6-4v13"/><path d="M2 21h20"/>',
};

export function icon(name, size = 18, className = '') {
  const markup = ICONS[name] || ICONS.circle;
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${markup}</svg>`;
}

export function logoMark(size = 42) {
  return `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <rect width="64" height="64" rx="18" fill="#D9A45D"/>
    <path d="M15 19c6-2 11-1 17 4v24c-6-5-11-6-17-4V19Z" fill="#153D2F"/>
    <path d="M49 19c-6-2-11-1-17 4v24c6-5 11-6 17-4V19Z" fill="#1E4E3C"/>
    <path d="M32 23v24" stroke="#F6E7CF" stroke-width="2" stroke-linecap="round"/>
    <path d="M39 12c4.5 0 8 3.5 8 8-4.5 0-8-3.5-8-8Z" fill="#FFF6E8"/>
  </svg>`;
}

export function hasIcon(name) {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}
