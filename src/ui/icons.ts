// The icons the extension needs, copied from lucide (ISC licence, see THIRD_PARTY.md) as path
// data. No icon package is bundled. Drawn on a 24 × 24 grid with a 2 px round stroke.
export type IconShape = { path: string } | { circle: [number, number, number] };

export const ICONS = {
  check: [{ path: "M20 6 9 17l-5-5" }],
  alert: [
    { path: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" },
    { path: "M12 9v4" },
    { path: "M12 17h.01" },
  ],
  loader: [{ path: "M21 12a9 9 0 1 1-6.219-8.56" }],
  external: [
    { path: "M15 3h6v6" },
    { path: "M10 14 21 3" },
    { path: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" },
  ],
  x: [{ path: "M18 6 6 18" }, { path: "m6 6 12 12" }],
  settings: [
    { path: "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" },
    { circle: [12, 12, 3] },
  ],
  // The redesigned popup and panel (2026-12-17): the header's buttons, Copy, and one icon per kind
  // of plan step and of timing signal (src/ui/step-style.ts).
  home: [
    { path: "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" },
    { path: "M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" },
  ],
  messageSquare: [{ path: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }],
  panelRight: [{ path: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" }, { path: "M15 3v18" }],
  flag: [{ path: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" }, { path: "M4 22v-7" }],
  copy: [{ path: "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z" }, { path: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" }],
  userSearch: [{ circle: [10, 7, 4] }, { path: "M10.3 15H7a4 4 0 0 0-4 4v2" }, { circle: [17, 17, 3] }, { path: "m21 21-1.9-1.9" }],
  userPlus: [{ path: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" }, { circle: [9, 7, 4] }, { path: "M19 8v6" }, { path: "M22 11h-6" }],
  heart: [{ path: "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" }],
  messageSquareText: [{ path: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }, { path: "M13 8H7" }, { path: "M17 12H7" }],
  send: [{ path: "M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z" }, { path: "m21.854 2.147-10.94 10.939" }],
  messageCircle: [{ path: "M7.9 20A9 9 0 1 0 4 16.1L2 22Z" }],
  calendarClock: [{ path: "M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5" }, { path: "M16 2v4" }, { path: "M8 2v4" }, { path: "M3 10h5" }, { path: "M17.5 17.5 16 16.3V14" }, { circle: [16, 16, 6] }],
  reply: [{ path: "m9 17-5-5 5-5" }, { path: "M20 18v-2a4 4 0 0 0-4-4H4" }],
  briefcase: [{ path: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" }, { path: "M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" }],
  trendingUp: [{ path: "M16 7h6v6" }, { path: "m22 7-8.5 8.5-5-5L2 17" }],
  fileText: [{ path: "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" }, { path: "M14 2v4a2 2 0 0 0 2 2h4" }, { path: "M10 9H8" }, { path: "M16 13H8" }, { path: "M16 17H8" }],
  zap: [{ path: "M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" }],
  target: [{ circle: [12, 12, 10] }, { circle: [12, 12, 6] }, { circle: [12, 12, 2] }],
  minimize: [{ path: "m14 10 7-7" }, { path: "M20 10h-6V4" }, { path: "m3 21 7-7" }, { path: "M4 14h6v6" }],
  maximize: [{ path: "M15 3h6v6" }, { path: "m21 3-7 7" }, { path: "m3 21 7-7" }, { path: "M9 21H3v-6" }],
} as const satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof ICONS;
