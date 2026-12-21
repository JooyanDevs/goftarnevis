/* GPL-3.0-or-later */
// Authored inline icon set for GoftarNevis — one 24px grid, 1.75 stroke, round joins.

const P = {
  wave: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>',
  layers: '<path d="M12 3 3 7.5 12 12l9-4.5L12 3Z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5 12 21l9-4.5"/>',
  sliders: '<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6h.01"/>',
  upload: '<path d="M12 15.5V4"/><path d="M7.5 8.5 12 4l4.5 4.5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  fileaudio: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/><path d="M9 13v3M12 11.5v6M15 13.5v2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16.2 9.5"/>',
  trash: '<path d="M4 7h16"/><path d="M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M6.5 7l.9 11.6A2 2 0 0 0 9.4 20.5h5.2a2 2 0 0 0 2-1.9L17.5 7"/><path d="M10 11v5.5M14 11v5.5"/>',
  download: '<path d="M12 4v11.5"/><path d="M7.5 11.5 12 16l4.5-4.5"/><path d="M4 20h16"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.2"/><path d="M5 15V6.2A2.2 2.2 0 0 1 7.2 4H15"/>',
  save: '<path d="M5 3.5h11l3.5 3.5v11.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M8 3.5v5h7v-5"/><path d="M7.5 20.5V14h9v6.5"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M6.8 11.5h4.2M13.6 11.5h3.6M6.8 15h2.6M12 15h4.8"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.6L4 8.2"/><path d="M4 4v4.2h4.2"/><path d="M4 13a8 8 0 0 0 14.3 4.6L20 15.8"/><path d="M20 20v-4.2h-4.2"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.7"/><path d="M12 16.4h.01"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M10.5 7.5h6M10.5 16.5h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.8 2.6 2.8 15.4 0 18M12 3c-2.8 2.6-2.8 15.4 0 18"/>',
  shield: '<path d="M12 3l7 2.8v5.4c0 4.5-2.9 7.9-7 9.8-4.1-1.9-7-5.3-7-9.8V5.8L12 3Z"/><path d="M9 12l2.2 2.2 3.9-4"/>',
  wifiOff: '<path d="M3 3l18 18"/><path d="M8.6 16.4a4.8 4.8 0 0 1 6.8 0"/><path d="M5.4 12.9a9.5 9.5 0 0 1 3.9-2.3"/><path d="M12 20h.01"/><path d="M2.6 9.4A14 14 0 0 1 7 6.5"/><path d="M12 5.2c3.4 0 6.6 1.5 9.4 4.2"/><path d="M15.6 10.1c1.6.5 3 1.4 4.3 2.6"/>',
  userX: '<circle cx="10" cy="8" r="3.6"/><path d="M3 20c.4-3.4 3.2-5.6 7-5.6 1.3 0 2.5.3 3.6.8"/><path d="M16.5 10.5l4.5 4.5M21 10.5l-4.5 4.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  play: '<path d="M8.5 5.6v12.8l10.5-6.4L8.5 5.6Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="7" y="5.5" width="3.6" height="13" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.4" y="5.5" width="3.6" height="13" rx="1.2" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/>',
};

export const ICONS = P;

export function icon(name, size = 20, extraClass = '') {
  const body = P[name] || P.info;
  return `<svg class="ico${extraClass ? ' ' + extraClass : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

// Brand mark: five bars of a quiet waveform inside the primary tile.
export function brandMark() {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M5 9.5v5M8.5 7.5v9M12 5v14M15.5 7.5v9M19 9.5v5"/></svg>`;
}
