import {
  checkSettingInvariants,
  resolveAll,
  resolveSetting,
  SETTING_KEYS,
  SETTINGS,
  type SettingDef,
  type SettingKey,
  type SettingRecord,
  type SettingScope,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { CATEGORY_LABEL, parseInput, toInput, unitLabel } from '../lib/settingsForm';
import { supabase } from '../lib/supabase';

interface Row {
  key: string;
  scope: SettingRecord['scope'];
  workspace_id: string | null;
  scope_ref: string | null;
  value: unknown;
  valid_from: string;
  valid_to: string | null;
}

const toRecord = (r: Row): SettingRecord => ({
  key: r.key,
  scope: r.scope,
  workspaceId: r.workspace_id,
  scopeId: r.scope_ref,
  value: r.value,
  validFrom: r.valid_from,
  validTo: r.valid_to,
});

/**
 * Ayarlar. Ekran ortak kayıt defterinden üretilir.
 * Klinik yöneticisi kendi kliniğinin ayarlarını (workspace kapsamı) değiştirir;
 * platform yöneticisi, platform alanındayken tüm klinikler için varsayılanları (genel).
 * Kaydetmek eski değeri silmez: yeni, şu andan geçerli bir satır ekler
 * (geçmiş ve denetim kaydı korunur).
 */
export function SettingsPage() {
  const { current, isPlatformAdmin } = useAuth();
  const target: SettingScope =
    current?.kind === 'platform' && isPlatformAdmin ? 'global' : 'workspace';
  const workspaceId = target === 'workspace' ? (current?.id ?? null) : null;
  const [records, setRecords] = useState<SettingRecord[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Genel + bu kliniğin klinik düzeyi kayıtları; sütunlar seçilerek gereksiz veri taşınmaz.
    let q = supabase
      .from('settings')
      .select('key, scope, workspace_id, scope_ref, value, valid_from, valid_to')
      .in('scope', ['global', 'workspace']);
    q = workspaceId
      ? q.or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`)
      : q.is('workspace_id', null);
    const { data, error } = await q;
    if (error) setLoadError(error.message);
    else setRecords((data as Row[]).map(toRecord));
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const m = new Map<SettingDef['category'], SettingKey[]>();
    for (const k of SETTING_KEYS) {
      if (!(SETTINGS[k].scopes as readonly SettingScope[]).includes(target)) continue;
      const c = SETTINGS[k].category;
      m.set(c, [...(m.get(c) ?? []), k]);
    }
    return [...m.entries()];
  }, [target]);

  return (
    <section className="stack">
      <h1>Ayarlar</h1>
      <p>
        {target === 'global'
          ? 'Platform varsayılanları: klinik kendi değerini girmedikçe tüm kliniklerde geçerli.'
          : `${current?.brand.displayName ?? 'Bu klinik'} için geçerli değerler. Boş bıraktığınız ayarlar platform varsayılanını kullanır.`}
      </p>
      <p className="muted">
        Değişiklik kaydedildiği andan itibaren geçerli olur; önceki değerler geçmişte saklanır.
        Fiyatlar ve gelir paylaşımı ayrı ekranda.
      </p>
      {loadError && <p className="error">Ayarlar okunamadı: {loadError}</p>}
      {groups.map(([cat, keys]) => {
        const row = (k: SettingKey) => (
          <SettingRow
            key={k}
            settingKey={k}
            records={records}
            target={target}
            workspaceId={workspaceId}
            onSaved={load}
          />
        );
        const plain = keys.filter((k) => !(SETTINGS[k] as SettingDef).group);
        const sub = [
          ...new Set(keys.map((k) => (SETTINGS[k] as SettingDef).group).filter(Boolean)),
        ];
        return (
          <fieldset key={cat} className="card stack">
            <legend>{CATEGORY_LABEL[cat]}</legend>
            {cat === 'reminders' && (
              <p className="muted">
                Hangisi geçerli? <strong>Programa özel ayar</strong> → içeriğin kendi ayarı →
                buradaki varsayılan. Danışana izin verildiyse saati kendisi de seçebilir. Günlük
                bildirim sınırı ve sessiz saatler her zaman uygulanır.
              </p>
            )}
            {sub.length > 0 && (
              <div className="setting-groups">
                {sub.map((g) => (
                  <div key={g} className="setting-group stack tight">
                    <strong>{g}</strong>
                    {keys.filter((k) => (SETTINGS[k] as SettingDef).group === g).map(row)}
                  </div>
                ))}
              </div>
            )}
            {plain.map(row)}
          </fieldset>
        );
      })}
    </section>
  );
}

function SettingRow({
  settingKey,
  records,
  target,
  workspaceId,
  onSaved,
}: {
  settingKey: SettingKey;
  records: SettingRecord[];
  target: SettingScope;
  workspaceId: string | null;
  onSaved: () => Promise<void>;
}) {
  const def = SETTINGS[settingKey] as SettingDef;
  const ctx = { at: new Date(), workspaceId };
  const resolved = resolveSetting(settingKey, records, ctx);
  const [raw, setRaw] = useState(toInput(def, resolved.value));
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setRaw(toInput(def, resolved.value)), [def, resolved.value]);

  async function save() {
    const parsed = parseInput(def, raw);
    if (!parsed.ok) return setMsg({ kind: 'error', text: parsed.error });
    const current = resolveAll(records, ctx) as Record<string, unknown>;
    const next = { ...current, [settingKey]: parsed.value };
    const problems = checkSettingInvariants((k) => next[k] as never);
    if (problems.length) return setMsg({ kind: 'error', text: problems.join(' ') });

    setBusy(true);
    const { error } = await supabase
      .from('settings')
      .insert({ key: settingKey, scope: target, workspace_id: workspaceId, value: parsed.value });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Kaydedilemedi: ${error.message}` });
    setMsg({ kind: 'ok', text: 'Kaydedildi' });
    await onSaved();
  }

  const id = `s-${settingKey}`;
  const unit = unitLabel(def);
  return (
    <div className="setting">
      <label htmlFor={id}>
        <strong>{def.label}</strong>
        <span className="muted">{def.description}</span>
      </label>
      <div className="row">
        {def.type === 'enum' ? (
          <select id={id} value={raw} onChange={(e) => setRaw(e.target.value)}>
            {def.options.map((o) => (
              <option key={o} value={o}>
                {def.optionLabels?.[o] ?? o}
              </option>
            ))}
          </select>
        ) : def.type === 'time' ? (
          <input id={id} type="time" value={raw} onChange={(e) => setRaw(e.target.value)} />
        ) : def.type === 'boolean' ? (
          <select id={id} value={raw} onChange={(e) => setRaw(e.target.value)}>
            <option value="true">Açık</option>
            <option value="false">Kapalı</option>
          </select>
        ) : (
          <input id={id} inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value)} />
        )}
        {unit && <span className="muted">{unit}</span>}
        <button
          type="button"
          disabled={busy || raw === toInput(def, resolved.value)}
          onClick={() => void save()}
        >
          Kaydet
        </button>
        <small className="muted">
          {resolved.source === 'default'
            ? 'varsayılan'
            : resolved.source === 'global'
              ? target === 'global'
                ? 'özel değer'
                : 'platform değeri'
              : 'bu kliniğe özel'}
        </small>
      </div>
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  );
}
