import type { Role } from '@imustro/shared';

export interface NavItem {
  path: string;
  label: string;
  roles: readonly Role[];
  /** Henüz yapılmadıysa hangi aşamada geleceği. */
  comingIn?: string;
}

/** Menü tek yerde: her rol yalnız kendi maddelerini görür. */
export const NAV: readonly NavItem[] = [
  { path: '/', label: 'Genel bakış', roles: ['admin', 'expert', 'org_admin'] },
  { path: '/bugun', label: 'Bugünün görüşmeleri', roles: ['expert'], comingIn: 'Aşama 3' },
  { path: '/danisanlar', label: 'Danışanlar', roles: ['expert', 'admin'], comingIn: 'Aşama 3' },
  { path: '/programlar', label: 'Programlar ve içerik', roles: ['admin'], comingIn: 'Aşama 2' },
  { path: '/uzmanlar', label: 'Uzmanlar ve doğrulama', roles: ['admin'], comingIn: 'Aşama 3' },
  {
    path: '/projeler',
    label: 'Kurumlar ve projeler',
    roles: ['admin', 'org_admin'],
    comingIn: 'Aşama 7',
  },
  { path: '/fiyatlar', label: 'Fiyatlar ve paylaşım', roles: ['admin'], comingIn: 'Aşama 5' },
  { path: '/ayarlar', label: 'Ayarlar', roles: ['admin'] },
];

export const navFor = (roles: readonly Role[]): NavItem[] =>
  NAV.filter((n) => n.roles.some((r) => roles.includes(r)));

export const PANEL_ROLES: readonly Role[] = ['admin', 'expert', 'org_admin'];
