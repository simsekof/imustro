/**
 * Ekrana eklenebilen kütüphane içerikleri: ölçekler, formlar/ödevler
 * (instruments) ve egzersizler (programs.kind = 'exercise'). Her biri bir
 * SÜRÜME bağlanır; kendi hatırlatma ayarı (varsa) da okunur ki programa
 * eklerken gösterilebilsin.
 */
import { Reminder, type ReminderKind } from '@imustro/shared';
import { supabase } from './supabase';

export type RefKind = 'assessment' | 'exercise' | 'practice';

export const REF_LABEL: Record<RefKind, string> = {
  assessment: 'Ölçek',
  exercise: 'Form / ödev',
  practice: 'Egzersiz',
};

/** Ekran bloğu türü → hatırlatma ayarındaki içerik türü. */
export const REMINDER_KIND: Record<RefKind, ReminderKind> = {
  assessment: 'assessment',
  exercise: 'form',
  practice: 'exercise',
};

export interface RefItem {
  kind: RefKind;
  itemId: string;
  versionId: string;
  name: string;
  version: number;
  status: 'published' | 'draft';
  library: boolean;
  own: Reminder | undefined;
  editHref: string;
}

const ownReminder = (raw: unknown): Reminder | undefined => {
  const r = Reminder.safeParse(raw);
  return r.success ? r.data : undefined;
};

/** Kliniğin ve ortak kütüphanenin arşivlenmemiş içerikleri; taslaklar yalnız kliniğin kendisininkiler. */
export async function loadRefs(workspaceId: string): Promise<RefItem[]> {
  const [ins, prg] = await Promise.all([
    supabase
      .from('instruments')
      .select(
        'id, name, purpose, workspace_id, exercise_settings, instrument_versions!instrument_versions_instrument_id_fkey(id, version, status)',
      )
      .is('archived_at', null)
      .or(`workspace_id.eq.${workspaceId},visibility.eq.library`)
      .order('name'),
    supabase
      .from('programs')
      .select(
        'id, name, workspace_id, program_versions!program_versions_program_id_fkey(id, version, status, reminders)',
      )
      .eq('kind', 'exercise')
      .is('archived_at', null)
      .or(`workspace_id.eq.${workspaceId},visibility.eq.library`)
      .order('name'),
  ]);
  const out: RefItem[] = [];
  for (const i of (ins.data ?? []) as {
    id: string;
    name: string;
    purpose: 'assessment' | 'exercise';
    workspace_id: string;
    exercise_settings: { reminder?: unknown } | null;
    instrument_versions: { id: string; version: number; status: string }[];
  }[]) {
    const own = i.workspace_id === workspaceId;
    for (const v of i.instrument_versions)
      if (v.status === 'published' || (own && v.status === 'draft'))
        out.push({
          kind: i.purpose,
          itemId: i.id,
          versionId: v.id,
          name: i.name,
          version: v.version,
          status: v.status as RefItem['status'],
          library: !own,
          own: ownReminder(i.exercise_settings?.reminder),
          editHref: i.purpose === 'exercise' ? `/kutuphane/form/${i.id}` : `/olcekler/${i.id}`,
        });
  }
  for (const p of (prg.data ?? []) as {
    id: string;
    name: string;
    workspace_id: string;
    program_versions: {
      id: string;
      version: number;
      status: string;
      reminders: { reminder?: unknown };
    }[];
  }[]) {
    const own = p.workspace_id === workspaceId;
    for (const v of p.program_versions)
      if (v.status === 'published' || (own && v.status === 'draft'))
        out.push({
          kind: 'practice',
          itemId: p.id,
          versionId: v.id,
          name: p.name,
          version: v.version,
          status: v.status as RefItem['status'],
          library: !own,
          own: ownReminder(v.reminders?.reminder),
          editHref: `/kutuphane/${p.id}`,
        });
  }
  return out;
}

/** Bir bloğun bağlandığı sürüm kimliği. */
export const refVersionId = (type: string, props: Record<string, unknown>): string =>
  String((type === 'practice' ? props.programVersionId : props.instrumentVersionId) ?? '');
