const PATHS = {
  mic: 'M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v4',
  cam: 'M3 7h12v10H3zM15 11l6-3v8l-6-3',
  flip: 'M4 9a8 8 0 0115-1M20 15a8 8 0 01-15 1M19 3v5h-5M5 21v-5h5',
  msg: 'M4 5h16v11H9l-5 4z',
  leave: 'M3 14c5-5 13-5 18 0l-3 3-3-2v-3M9 12v3l-3 2-3-3',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  headset: 'M4 15v-3a8 8 0 0116 0v3M4 14h3v6H4zM17 14h3v6h-3z',
} as const;

/** Onaylı tasarımdaki çizgi simgeler. */
export function Icon({ name, small }: { name: keyof typeof PATHS; small?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={small ? 'ic-ico ic-sm' : 'ic-ico'}>
      <path d={PATHS[name]} />
    </svg>
  );
}
