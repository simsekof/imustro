import type { Role, WorkspaceKind } from '@imustro/shared';

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Sahip',
  admin: 'Yönetici',
  expert: 'Uzman',
  secretary: 'Sekreter',
  client: 'Danışan',
};

export const KIND_LABEL: Record<WorkspaceKind, string> = {
  platform: 'Platform',
  clinic: 'Klinik',
  solo: 'Bağımsız uzman',
};

const dateFmt = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium' });
export const fmtDate = (iso: string | null | undefined): string =>
  iso ? dateFmt.format(new Date(iso)) : '—';
