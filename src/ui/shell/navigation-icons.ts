/** Line icons (24×24 path data) of the left navigation, by navigation key. */
const navIconPaths: Record<string, string[]> = {
  home: ["M3 11 12 3l9 8","M5 10v11h14V10","M9 21v-7h6v7"],
  account: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8","M4 21c0-4 3.6-6 8-6s8 2 8 6"],
  announcements: ["M3 5h18v14H3z","M7 9h10M7 13h10M7 17h6"],
  customers: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8","M22 21v-2a4 4 0 0 0-3-3.87","M16 3.13a4 4 0 0 1 0 7.75"],
  items: ["m12 2 9 5-9 5-9-5 9-5Z","m3 7 9 5 9-5","M3 7v10l9 5 9-5V7","M12 12v10"],
  defects: ["m10.3 3.9-8.4 14.6A2 2 0 0 0 3.6 21h16.8a2 2 0 0 0 1.7-2.5L13.7 3.9a2 2 0 0 0-3.4 0Z","M12 9v4","M12 17h.01"],
  orders: ["M8 2v4","M16 2v4","M4 6h16","M4 4h16v18H4z","M8 11h8","M8 15h6"],
  outsourcing: ["M10 17h4V5H2v12h3","M14 9h4l4 4v4h-3","M5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0","M15 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0","M14 17V9"],
  // Every nav item has its own glyph; add one here when adding a module (no fallback reuse).
  ordering: ["M3 4h2l2.2 11h10.6L20 7H6.2","M9 20a1 1 0 1 0 0-.01","M17 20a1 1 0 1 0 0-.01"],
  finance: ["M3 6h18v12H3z","M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6","M6 9.5v0M18 14.5v0"],
  store: ["M3 9 4.5 4h15L21 9","M3 9h18","M5 9v11h14V9","M10 20v-5h4v5"],
  worklogs: ["M5 3h11v18H5z","M8 7h5","M8 11h5","m14 18 5-5 2 2-5 5h-2z"],
  hr: ["M3 5h18v14H3z","M9 10a2 2 0 1 0 0-.01","M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4","M14 10h4","M14 14h4"],
  "erp-item-query": ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16","m21 21-4.4-4.4"],
  "bot-center": ["M8 4h8","M12 2v2","M5 8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V8Z","M9 11h.01","M15 11h.01","M9 16h6","M2 10v5","M22 10v5"],
  identity: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z","M9 12l2 2 4-4"],
  settings: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8","M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-3v-.8a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-2-2 .1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 5.6 14H5v-3h.6A1.7 1.7 0 0 0 7.2 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V4h3v.8a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 2 2-.1.1a1.7 1.7 0 0 0-.3 1.9A1.7 1.7 0 0 0 21 11h.5v3H21a1.7 1.7 0 0 0-1.6 1Z"],
  audit: ["M3 12a9 9 0 1 0 3-6.7","M3 3v6h6","M12 7v5l3 2"],
  backups: ["M3 5h18v6H3z","M3 13h18v6H3z","M7 8h.01","M7 16h.01"],
  programs: ["M3 3h7v7H3z","M14 3h7v7h-7z","M3 14h7v7h-7z","M14 14h7v7h-7z"],
  external: ["M14 3h7v7","M10 14 21 3","M21 13v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h7"]
};

export function navigationIcon(key: string): string[] {
  return navIconPaths[key] ?? (key.startsWith("web-") ? navIconPaths.external : navIconPaths.programs);
}
