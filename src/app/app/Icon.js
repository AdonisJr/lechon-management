// Small line icons drawn for this app, so no icon package is needed. Decorative: hidden from screen readers.
const c = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

const paths = {
  home: 'M3 11l9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5',
  bookings: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4',
  customers: `${c(9, 8, 3.5)}M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.8.7 2.8 2.4 3 5.2`,
  slaughterhouse: 'M14.5 3.5l6 6-8.5 8.5H8v-4zM3 21l5-5M12 6l6 6',
  preparation: 'M3 12h18a9 9 0 0 1-18 0zM8 8.5c0-1.6.8-2.6 1.6-3.5M12.5 8.5c0-1.6.8-2.6 1.6-3.5',
  schedule: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4M7.5 14h3M13.5 14h3M7.5 17.5h3',
  cooking: 'M12 2.5c.8 3.4 5.5 5.6 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.7 1.6-3.9 2-6.2 1.7 1 2.7 2.6 2.8 4.4 1.3-2.6.3-5.8.7-8.7z',
  pickup: 'M5 8h14l-1.2 13H6.2zM9 8V6.5a3 3 0 0 1 6 0V8',
  payments: 'M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM3 10.5h18M16 15h2',
  reports: 'M4 20V11M10 20V4M16 20v-6M2 20h20',
  settings: `${c(12, 12, 3)}M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1`,
  users: 'M12 3l8 3v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z',
  account: `${c(12, 8, 4)}M4 21c.6-4 3.8-6 8-6s7.4 2 8 6`,
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6 6 18',
  clock: `${c(12, 12, 9)}M12 7.5V12l3 2`,
  plus: 'M12 5v14M5 12h14',
  peso: 'M8 21V3h5a4.5 4.5 0 0 1 0 9H8M5 6.5h14M5 9.5h14',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  down: 'M3 7l6 6 4-4 8 8M15 17h6v-6',
  arrow: 'M9 6l6 6-6 6',
  pin: `M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z${c(12, 9.5, 2.5)}`,
  check: 'M5 12.5l4.5 4.5L19 7.5',
  search: `${c(11, 11, 7)}M20.5 20.5 16 16`,
  tag: `M3 3h8.5L21 12.5 12.5 21 3 11.5z${c(7.5, 7.5, 1.5)}`,
};

export default function Icon({ name, size = 20, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name] ?? paths.arrow} />
    </svg>
  );
}
