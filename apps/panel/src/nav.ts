import { type Role, STAFF_ROLES, type WorkspaceKind } from '@imustro/shared';
import type { IconName } from './components/ui';

export interface NavItem {
  path: string;
  label: string;
  roles: readonly Role[];
  /** Henüz yapılmadıysa hangi aşamada geleceği. */
  comingIn?: string;
  icon: IconName;
  /** Yan menüdeki bölüm başlığı. */
  group: 'Günlük' | 'İçerik' | 'Klinik' | 'Hesap';
  /** Bu tür alanlarda gösterilmez (ör. tek kişilik alanda "Ayarlarım": Ayarlar yeter). */
  hideIn?: readonly WorkspaceKind[];
}

/** Menü tek yerde: her rol, seçili klinikte yalnız kendi maddelerini görür. */
export const NAV: readonly NavItem[] = [
  { path: '/', label: 'Genel bakış', roles: STAFF_ROLES, icon: 'home', group: 'Günlük' },
  { path: '/takvim', label: 'Ajanda', roles: STAFF_ROLES, icon: 'calendar', group: 'Günlük' },
  {
    path: '/pano',
    label: 'Randevu panosu',
    roles: ['owner', 'admin', 'secretary'],
    icon: 'calendar',
    group: 'Günlük',
  },
  { path: '/istekler', label: 'İstekler', roles: ['secretary'], icon: 'bell', group: 'Günlük' },
  {
    path: '/danisan-listesi',
    label: 'Danışanlar',
    roles: ['secretary'],
    icon: 'users',
    group: 'Günlük',
  },
  { path: '/danisanlar', label: 'Danışanlar', roles: STAFF_ROLES, icon: 'users', group: 'Günlük' },
  { path: '/mesajlar', label: 'Mesajlar', roles: STAFF_ROLES, icon: 'message', group: 'Günlük' },
  { path: '/raporlar', label: 'Raporlar', roles: STAFF_ROLES, icon: 'chart', group: 'Günlük' },
  {
    path: '/kutuphane',
    label: 'İçerik kütüphanesi',
    roles: STAFF_ROLES,
    icon: 'book',
    group: 'İçerik',
  },
  {
    path: '/olcekler',
    label: 'Ölçme araçları',
    roles: STAFF_ROLES,
    icon: 'chart',
    group: 'İçerik',
  },
  {
    path: '/ekip',
    label: 'Ekip ve davetler',
    roles: ['owner', 'admin'],
    icon: 'team',
    group: 'Klinik',
  },
  {
    path: '/odalar',
    label: 'Saatler ve odalar',
    roles: ['owner', 'admin'],
    icon: 'team',
    group: 'Klinik',
    hideIn: ['solo'],
  },
  {
    path: '/randevu-sayfasi',
    label: 'Randevu sayfası',
    roles: ['owner', 'admin'],
    icon: 'calendar',
    group: 'Klinik',
  },
  { path: '/marka', label: 'Marka', roles: ['owner', 'admin'], icon: 'palette', group: 'Klinik' },
  {
    path: '/onam-metinleri',
    label: 'Onam metinleri',
    roles: ['owner', 'admin'],
    icon: 'lock',
    group: 'Klinik',
  },
  {
    path: '/projeler',
    label: 'Projeler',
    roles: ['owner', 'admin'],
    comingIn: 'Aşama 7',
    icon: 'folder',
    group: 'Klinik',
  },
  {
    path: '/ayarlar',
    label: 'Ayarlar',
    roles: ['owner', 'admin'],
    icon: 'settings',
    group: 'Klinik',
  },
  {
    path: '/profil',
    label: 'Profilim',
    roles: [...STAFF_ROLES, 'secretary'],
    icon: 'user',
    group: 'Hesap',
  },
  {
    path: '/ayarlarim',
    label: 'Ayarlarım',
    roles: ['expert'],
    icon: 'settings',
    group: 'Hesap',
    hideIn: ['solo'],
  },
];

export const navFor = (roles: readonly Role[], kind?: WorkspaceKind | null): NavItem[] =>
  NAV.filter((n) => n.roles.some((r) => roles.includes(r)) && !(kind && n.hideIn?.includes(kind)));

/** Sekreter de paneli kullanır, ama yalnız pano, istekler, danışan listesi ve profil. */
export const PANEL_ROLES: readonly Role[] = [...STAFF_ROLES, 'secretary'];
export const isStaff = (roles: readonly Role[]) =>
  roles.some((r) => (STAFF_ROLES as readonly Role[]).includes(r));
