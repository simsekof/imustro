import type { CSSProperties, ReactNode } from 'react';

/** Çizgi ikonlar: tek dosyada, bağımlılıksız (ikon kütüphanesi paket boyutunu büyütürdü). */
const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  users:
    'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20a6 6 0 0112 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6 6 0 013 5.5',
  message: 'M4 5h16v11H9l-5 4z',
  book: 'M5 4h5v16H5zM10 4h4v16h-4zM15 5l4-1 3 15-4 1z',
  chart: 'M4 20h16M7 16v-4M12 16V7M17 16v-7',
  team: 'M4 21V8l8-5 8 5v13M9 21v-6h6v6M9 10h.1M15 10h.1',
  palette:
    'M12 3a9 9 0 100 18c2 0 2-2 1-3s0-3 2-3h2a4 4 0 004-4c0-5-4-8-9-8zM8 10h.1M12 7h.1M16 10h.1',
  folder: 'M3 6h6l2 2h10v11H3z',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  plus: 'M12 5v14M5 12h14',
  video: 'M3 7h12v10H3zM15 11l6-3v8l-6-3',
  pen: 'M4 20l1-5L16 4l4 4L9 19z',
  smile:
    'M12 21a9 9 0 100-18 9 9 0 000 18zM8.5 14.5s1.2 1.5 3.5 1.5 3.5-1.5 3.5-1.5M9 9.5h.1M15 9.5h.1',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.1',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5',
  mic: 'M12 15a3.5 3.5 0 003.5-3.5v-5a3.5 3.5 0 00-7 0v5A3.5 3.5 0 0012 15zM5.5 11.5a6.5 6.5 0 0013 0M12 18v3',
  play: 'M8 5l11 7-11 7z',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  bell: 'M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Pastel avatar renkleri: kimliğe göre sabit (her açılışta aynı kişi aynı renk). */
const AV = ['#dcebe2', '#dbe7f8', '#fbe3cf', '#efe2f7', '#fdeeb9', '#f5d6d6', '#d9efec'];
export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return AV[Math.abs(h) % AV.length] as string;
}
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const pick = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return pick.map((p) => (p as string).charAt(0).toLocaleUpperCase('tr')).join('') || '?';
}

export function Avatar({
  name,
  id,
  size,
}: {
  name: string;
  id?: string | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
}) {
  return (
    <span
      className={`av${size ? ` ${size}` : ''}`}
      style={{ '--a': avatarColor(id ?? name) } as CSSProperties}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function IconBadge({ name, tone }: { name: IconName; tone?: string | undefined }) {
  return (
    <span className="av sq" style={{ '--a': tone ?? '#dcebe2' } as CSSProperties}>
      <Icon name={name} />
    </span>
  );
}

export function PageHead({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

/** "Cuma, 18 Aralık" */
export const todayLabel = () => {
  const d = new Date();
  const wd = d.toLocaleDateString('tr-TR', { weekday: 'long' });
  const dm = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
  return `${wd.charAt(0).toLocaleUpperCase('tr')}${wd.slice(1)}, ${dm}`;
};
