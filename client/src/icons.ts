/** Small stroke icons (24x24). Inline SVG so there are no asset files to license. */
const svg = (body: string, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icon = {
  lantern: (s = 20) => svg('<path d="M9 3h6M10 3v2.5M14 3v2.5M8 8h8l1 9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/><path d="M12 11c1.1 1.3 1.3 2.1 0 3.4-1.3-1.3-1.1-2.1 0-3.4z"/>', s),
  shield: (s = 20) => svg('<path d="M12 3l7 3v5.2c0 4.6-3 7.8-7 9.8-4-2-7-5.2-7-9.8V6z"/>', s),
  shuffle: (s = 20) => svg('<path d="M3 7h3.5c3 0 4.5 2 6 5s3 5 6 5H21M3 17h3.5c1.6 0 2.8-.6 3.8-1.7M13.5 8.7C14.6 7.6 15.8 7 17.5 7H21"/><path d="M18 4l3 3-3 3M18 14l3 3-3 3"/>', s),
  help: (s = 20) => svg('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8M12 17h.01"/>', s),
  soundOn: (s = 20) => svg('<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>', s),
  soundOff: (s = 20) => svg('<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 9.5l4.5 5M21.5 9.5l-4.5 5"/>', s),
  zoom: (s = 20) => svg('<circle cx="11" cy="11" r="6"/><path d="M16 16l5 5M11 8.5v5M8.5 11h5"/>', s),
  hourglass: (s = 20) => svg('<path d="M7 3h10M7 21h10M8 3v4l4 5-4 5v4M16 3v4l-4 5 4 5v4"/>', s),
  lock: (s = 20) => svg('<rect x="5.5" y="11" width="13" height="9.5" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2"/>', s),
  bell: (s = 20) => svg('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.6 2H4.4z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>', s),
  eye: (s = 20) => svg('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>', s),
  boots: (s = 20) => svg('<ellipse cx="8.5" cy="8" rx="2.6" ry="3.8"/><ellipse cx="8.5" cy="15.2" rx="1.9" ry="1.8"/><ellipse cx="15.5" cy="11" rx="2.6" ry="3.8"/><ellipse cx="15.5" cy="18.2" rx="1.9" ry="1.8"/>', s),
  arrowRight: (s = 18) => svg('<path d="M5 12h14M13 6l6 6-6 6"/>', s),
  back: (s = 18) => svg('<path d="M19 12H5M11 18l-6-6 6-6"/>', s),
  share: (s = 18) => svg('<path d="M12 15V3M7.5 7.5L12 3l4.5 4.5M5 13v6.5h14V13"/>', s),
  copy: (s = 18) => svg('<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/>', s),
  users: (s = 20) => svg('<circle cx="9" cy="8" r="3"/><path d="M3.5 20v-1.5a5.5 5.5 0 0 1 11 0V20zM16 5.5a3 3 0 0 1 0 5.8M17 14a4.5 4.5 0 0 1 3.5 4.4V20h-4"/>', s),
  play: (s = 18) => svg('<path d="M7 4.5v15l12-7.5z"/>', s),
  pause: (s = 18) => svg('<path d="M8 5v14M16 5v14"/>', s),
};
