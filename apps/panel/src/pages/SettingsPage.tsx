import {
  checkSettingInvariants,
  resolveAll,
  resolveSetting,
  SETTING_KEYS,
  SETTINGS,
  type SettingDef,
  type SettingKey,
  type SettingRecord,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CATEGORY_LABEL, parseInput, toInput, unitLabel } from '../lib/settingsForm';
import { supabase } from '../lib/supabase';

interface Row {
  key: string;
  scope: SettingRecord['scope'];
  scope_ref: string | null;
  value: unknown;
  valid_from: string;
  valid_to: string | null;
}

const toRecord = (r: Row): SettingRecord => ({
  key: r.key,
  scope: r.scope,
  scopeId: r.scope_ref,
  value: r.value,
  validFrom: r.valid_from,
  validTo: r.valid_to,
});

/**
 * Genel (global) ayarlar. Ekran ortak kayıt defterinden üretilir.
 * Kaydetmek eski değeri silmez: yeni, şu andan geçerli bir satır ekler
 * (geçmiş ve denetim kaydı korunur). Proje/program bazlı ezmeler Aşama 7'de.
 */
export function SettingsPage() {
  const [records, setRecords] = useState<SettingRecord[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Yalnız genel kapsam; sütunlar seçilerek gereksiz veri taşınmaz.
    const { data, error } = await supabase
      .from('settings')
      .select('key, scope, scope_ref, value, valid_from, valid_to')
      .eq('scope', 'global');
    if (error) setLoadError(error.message);
    else setRecords((data as Row[]).map(toRecord));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const m = new Map<SettingDef['category'], SettingKey[]>();
    for (const k of SETTING_KEYS) {
      const c = SETTINGS[k].category;
      m.set(c, [...(m.get(c) ?? []), k]);
    }
    return [...m.entries()];
  }, []);

  return (
    <section className="stack">
      <h1>Ayarlar</h1>
      <p className="muted">
        Değişiklik kaydedildiği andan itibaren geçerli olur; önceki değerler geçmişte saklanır.
        Fiyatlar ve gelir paylaşımı ayrı ekranda.
      </p>
      {loadError && <p className="error">Ayarlar okunamadı: {loadError}</p>}
      {groups.map(([cat, keys]) => (
        <fieldset key={cat} className="card stack">
          <legend>{CATEGORY_LABEL[cat]}</legend>
          {keys.map((k) => (
            <SettingRow key={k} settingKey={k} records={records} onSaved={load} />
          ))}
        </fieldset>
      ))}
    </section>
  );
}

function SettingRow({
  settingKey,
  records,
  onSaved,
}: {
  settingKey: SettingKey;
  records: SettingRecord[];
  onSaved: () => Promise<void>;
}) {
  const def = SETTINGS[settingKey] as SettingDef;
  const resolved = resolveSetting(settingKey, records, { at: new Date() });
  const [raw, setRaw] = useState(toInput(def, resolved.value));
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setRaw(toInput(def, resolved.value)), [def, resolved.value]);

  async function save() {
    const parsed = parseInput(def, raw);
    if (!parsed.ok) return setMsg({ kind: 'error', text: parsed.error });
    const current = resolveAll(records, { at: new Date() }) as Record<string, unknown>;
    const next = { ...current, [settingKey]: parsed.value };
    const problems = checkSettingInvariants((k) => next[k] as never);
    if (problems.length) return setMsg({ kind: 'error', text: problems.join(' ') });

    setBusy(true);
    const { error } = await supabase
      .from('settings')
      .insert({ key: settingKey, scope: 'global', value: parsed.value });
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
                {o}
              </option>
            ))}
          </select>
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
          {resolved.source === 'default' ? 'varsayılan' : 'özel değer'}
        </small>
      </div>
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  );
}
