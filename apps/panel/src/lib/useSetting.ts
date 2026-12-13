import {
  resolveSetting,
  type SettingKey,
  type SettingRecord,
  type SettingValue,
} from '@imustro/shared';
import { useEffect, useState } from 'react';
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
      .eq('key', key);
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
