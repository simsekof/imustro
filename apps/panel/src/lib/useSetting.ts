import {
  type Reminder,
  type ReminderKind,
  resolveSetting,
  SETTING_KEYS,
  type SettingKey,
  type SettingRecord,
  type SettingValue,
  typeDefaultReminder,
} from '@imustro/shared';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';

interface Row {
  key: string;
  scope: SettingRecord['scope'];
  workspace_id: string | null;
  scope_ref: string | null;
  value: unknown;
  valid_from: string;
  valid_to: string | null;
}

/**
 * Bir ayarın bu klinikte (ve varsa bu uzman için) geçerli değeri.
 * Tek anahtar, yalnız gereken sütunlar: küçük, ucuz bir sorgu.
 */
export function useSetting<K extends SettingKey>(
  key: K,
  ctx: { workspaceId: string | null; expertId?: string | null },
): SettingValue<K> | undefined {
  const [value, setValue] = useState<SettingValue<K>>();
  const { workspaceId, expertId } = ctx;
  useEffect(() => {
    let alive = true;
    let q = supabase
      .from('settings')
      .select('key, scope, workspace_id, scope_ref, value, valid_from, valid_to')
      // Kurum kilidi uzmanın değerini etkiler: kilit listesi de gelir.
      .in('key', [key, 'team.expert_locked']);
    q = workspaceId
      ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`)
      : q.is('workspace_id', null);
    void q.then(({ data }) => {
      if (!alive) return;
      const records: SettingRecord[] = ((data ?? []) as Row[]).map((r) => ({
        key: r.key,
        scope: r.scope,
        workspaceId: r.workspace_id,
        scopeId: r.scope_ref,
        value: r.value,
        validFrom: r.valid_from,
        validTo: r.valid_to,
      }));
      setValue(
        resolveSetting(key, records, { at: new Date(), workspaceId, expertId: expertId ?? null })
          .value,
      );
    });
    return () => {
      alive = false;
    };
  }, [key, workspaceId, expertId]);
  return value;
}

/**
 * Üç içerik türünün genel hatırlatma varsayılanları (Ayarlar › Hatırlatmalar):
 * reminders.* anahtarları tek sorguda okunur.
 */
export function useReminderDefaults(workspaceId: string | null): Record<ReminderKind, Reminder> {
  const [records, setRecords] = useState<SettingRecord[]>([]);
  useEffect(() => {
    let alive = true;
    let q = supabase
      .from('settings')
      .select('key, scope, workspace_id, scope_ref, value, valid_from, valid_to')
      .in('key', [...SETTING_KEYS.filter((k) => k.startsWith('reminders.')), 'team.expert_locked']);
    q = workspaceId
      ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`)
      : q.is('workspace_id', null);
    void q.then(({ data }) => {
      if (!alive) return;
      setRecords(
        ((data ?? []) as Row[]).map((r) => ({
          key: r.key,
          scope: r.scope,
          workspaceId: r.workspace_id,
          scopeId: r.scope_ref,
          value: r.value,
          validFrom: r.valid_from,
          validTo: r.valid_to,
        })),
      );
    });
    return () => {
      alive = false;
    };
  }, [workspaceId]);
  return useMemo(() => {
    const ctx = { at: new Date(), workspaceId };
    const get = <K extends SettingKey>(k: K) => resolveSetting(k, records, ctx).value;
    return {
      exercise: typeDefaultReminder('exercise', get),
      form: typeDefaultReminder('form', get),
      assessment: typeDefaultReminder('assessment', get),
    };
  }, [records, workspaceId]);
}
