import { describe, expect, it } from 'vitest';
import { Branding, InviteCode, isClinician, isManager, WorkspaceSlug } from '../src/index.js';

describe('çalışma alanı', () => {
  it('rolleri doğru sınıflar', () => {
    expect(isManager('owner')).toBe(true);
    expect(isManager('expert')).toBe(false);
    expect(isClinician('expert')).toBe(true);
    expect(isClinician('staff')).toBe(false);
    expect(isClinician(null)).toBe(false);
  });
  it('kısa adı doğrular', () => {
    expect(WorkspaceSlug.safeParse('klinik-a').success).toBe(true);
    expect(WorkspaceSlug.safeParse('Klinik A').success).toBe(false);
    expect(WorkspaceSlug.safeParse('-a').success).toBe(false);
  });
  it('marka alanlarını sınırlar', () => {
    expect(Branding.safeParse({ primary_color: '#123456', tagline: 'x' }).success).toBe(true);
    expect(Branding.safeParse({ primary_color: 'kırmızı' }).success).toBe(false);
    expect(Branding.safeParse({ script: 'x' }).success).toBe(false);
  });
  it('davet kodunu büyük harfe çevirir', () => {
    expect(InviteCode.parse(' klinikadavet ')).toBe('KLINIKADAVET');
    expect(InviteCode.safeParse('kısa').success).toBe(false);
  });
});
