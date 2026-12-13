import { type Role, STAFF_ROLES } from '@imustro/shared';

export interface NavItem {
  path: string;
  label: string;
  roles: readonly Role[];
  /** Henüz yapılmadıysa hangi aşamada geleceği. */
  comingIn?: string;
}

/** Menü tek yerde: her rol, seçili klinikte yalnız kendi maddelerini görür. */
export const NAV: readonly NavItem[] = [
  { path: '/', label: 'Genel bakış', roles: STAFF_ROLES },
  { path: '/takvim', label: 'Takvim ve randevular', roles: STAFF_ROLES, comingIn: 'Aşama 3' },
  { path: '/danisanlar', label: 'Danışanlar', roles: STAFF_ROLES, comingIn: 'Aşama 3' },
  { path: '/kutuphane', label: 'İçerik kütüphanesi', roles: STAFF_ROLES, comingIn: 'Aşama 2' },
  { path: '/olcekler', label: 'Ölçme araçları', roles: STAFF_ROLES, comingIn: 'Aşama 2' },
  { path: '/ekip', label: 'Ekip ve davetler', roles: ['owner', 'admin'], comingIn: 'Aşama 2' },
  { path: '/marka', label: 'Marka', roles: ['owner', 'admin'], comingIn: 'Aşama 2' },
  { path: '/projeler', label: 'Projeler', roles: ['owner', 'admin'], comingIn: 'Aşama 7' },
  { path: '/ayarlar', label: 'Ayarlar', roles: ['owner', 'admin'] },
];

export const navFor = (roles: readonly Role[]): NavItem[] =>
  NAV.filter((n) => n.roles.some((r) => roles.includes(r)));

export const PANEL_ROLES: readonly Role[] = STAFF_ROLES;
