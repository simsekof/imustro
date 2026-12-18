import {
  checkSettingInvariants,
  EXPERT_EDITABLE_KEYS,
  expertLock,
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
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import {
  CATEGORY_LABEL,
  type ListRow,
  listUnits,
  parseInput,
  rowsToInput,
  toInput,
  toRows,
  unitLabel,
} from '../lib/settingsForm';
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
      // Kilit listesi kendi satırında değil, her ayarın yanındaki anahtarla yönetilir.
      if (k === 'team.expert_locked') continue;
      if (!(SETTINGS[k].scopes as readonly SettingScope[]).includes(target)) continue;
      const c = SETTINGS[k].category;
      m.set(c, [...(m.get(c) ?? []), k]);
    }
    return [...m.entries()].sort(
      ([a], [b]) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b),
    );
  }, [target]);

  const [params, setParams] = useSearchParams();
  const tab = (groups.find(([c]) => c === params.get('sekme'))?.[0] ?? groups[0]?.[0]) as
    | SettingDef['category']
    | undefined;
  const keys = groups.find(([c]) => c === tab)?.[1] ?? [];
  const subs = [...new Set(keys.map((k) => (SETTINGS[k] as SettingDef).group ?? 'Genel'))];
  const sub = subs.includes(params.get('alt') ?? '') ? (params.get('alt') as string) : subs[0];
  const shown = keys.filter((k) => ((SETTINGS[k] as SettingDef).group ?? 'Genel') === sub);
  const go = (sekme: string, alt?: string) =>
    setParams(alt ? { sekme, alt } : { sekme }, { replace: true });

  return (
    <section className="stack">
      <h1>Ayarlar</h1>
      <p className="muted">
        {target === 'global'
          ? 'Platform varsayılanları: klinik kendi değerini girmedikçe tüm kliniklerde geçerli.'
          : `${current?.brand.displayName ?? 'Bu klinik'} için geçerli değerler. Değiştirmediğiniz ayarlar platform varsayılanını kullanır.`}{' '}
        Değişiklik kaydedildiği andan itibaren geçerli olur; önceki değerler saklanır.
      </p>
      {loadError && <p className="error">Ayarlar okunamadı: {loadError}</p>}

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Ayar konuları">
          {groups.map(([c, ks]) => (
            <button
              key={c}
              type="button"
              className={c === tab ? 'on' : ''}
              aria-current={c === tab ? 'page' : undefined}
              onClick={() => go(c)}
            >
              <strong>{CATEGORY_LABEL[c]}</strong>
              <small>{CATEGORY_HINT[c] ?? `${ks.length} ayar`}</small>
            </button>
          ))}
        </nav>

        {tab && (
          <div className="stack settings-pane">
            <h2>{CATEGORY_LABEL[tab]}</h2>
            {CATEGORY_HELP[tab] && <p className="muted">{CATEGORY_HELP[tab]}</p>}
            {subs.length > 1 && (
              <div className="tabs" role="tablist">
                {subs.map((g) => (
                  <button
                    key={g}
                    type="button"
                    role="tab"
                    aria-selected={g === sub}
                    className={g === sub ? 'tab on' : 'tab'}
                    onClick={() => go(tab, g)}
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}
            <div className="card stack settings-list">
              {shown.map((k) => (
                <SettingRow
                  key={k}
                  settingKey={k}
                  records={records}
                  target={target}
                  workspaceId={workspaceId}
                  onSaved={load}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

const CATEGORY_ORDER: SettingDef['category'][] = [
  'reminders',
  'notifications',
  'sessions',
  'enrollment',
  'assessments',
  'team',
  'media',
  'client_app',
  'privacy',
  'ai',
  'payments',
];

const CATEGORY_HINT: Partial<Record<SettingDef['category'], string>> = {
  reminders: 'Program, egzersiz, form, ölçek',
  notifications: 'Günlük sınır, sessiz saatler',
  sessions: 'Süreler, hatırlatmalar, ön görüşme',
  enrollment: 'Hafta tekrarı, dondurma, takvim',
  assessments: 'Uyarı düzeyi, puan gösterimi',
  team: 'Davetler',
  media: 'Dosya boyutları, kota',
  ai: 'Word/PDF içe aktarma',
  client_app: 'Ana ekran, duygu kartı',
  privacy: 'Onaylar, saklama süresi, iki adımlı giriş',
  payments: 'Ödeme dönemi',
};

const CATEGORY_HELP: Partial<Record<SettingDef['category'], string>> = {
  reminders:
    'Burada varsayılanları belirlersiniz. Hangisi geçerli: programa özel ayar → içeriğin kendi ayarı → buradaki varsayılan. Günlük sınır ve sessiz saatler (Bildirimler) her zaman uygulanır.',
  notifications:
    'Danışanı bildirimlere boğmamak için üst sınırlar. Seans hatırlatmaları bunlardan muaftır.',
};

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

  useEffect(() => {
    setRaw(toInput(def, resolved.value));
  }, [def, resolved.value]);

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
        <SettingInput id={id} def={def} raw={raw} setRaw={setRaw} initial={resolved.value} />
        {unit && def.type !== 'int_list' && <span className="muted">{unit}</span>}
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
      {(EXPERT_EDITABLE_KEYS as readonly string[]).includes(settingKey) && (
        <ExpertLockToggle
          settingKey={settingKey}
          records={records}
          target={target}
          workspaceId={workspaceId}
          onSaved={onSaved}
        />
      )}
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  );
}

/**
 * "Uzmanlar değiştirebilir": kapatılınca uzmanların kendi değeri yok sayılır
 * (silinmez). Kilit listesi team.expert_locked; platform kilidini klinik açamaz.
 */
function ExpertLockToggle({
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
  const ctx = { at: new Date(), workspaceId };
  const lock = expertLock(settingKey, records, ctx);
  const mine = target === 'global' ? lock.platform : lock.clinic;
  const byPlatform = target === 'workspace' && lock.platform;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function toggle(open: boolean) {
    const list = resolveSetting('team.expert_locked', records, ctx).value;
    // Çözümlenen değer platformunki olabilir; yalnız bu düzeyin kendi listesini yaz.
    const own =
      records
        .filter(
          (r) =>
            r.key === 'team.expert_locked' &&
            r.scope === target &&
            (target === 'global' || r.workspaceId === workspaceId),
        )
        .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]?.value ?? [];
    const base = (Array.isArray(own) ? own : list) as string[];
    const next = open
      ? base.filter((k) => k !== settingKey)
      : [...new Set([...base, settingKey])].filter((k) =>
          (EXPERT_EDITABLE_KEYS as readonly string[]).includes(k),
        );
    setBusy(true);
    const { error } = await supabase
      .from('settings')
      .insert({ key: 'team.expert_locked', scope: target, workspace_id: workspaceId, value: next });
    setBusy(false);
    if (error) return setErr(`Kaydedilemedi: ${error.message}`);
    setErr(null);
    await onSaved();
  }

  return (
    <div className="row lock-row">
      <label className="row">
        <input
          type="checkbox"
          checked={!mine && !byPlatform}
          disabled={busy || byPlatform}
          onChange={(e) => void toggle(e.target.checked)}
        />
        Uzmanlar kendileri için değiştirebilir
      </label>
      <small className="muted">
        {byPlatform
          ? 'Platform belirliyor'
          : mine
            ? 'Kilitli: uzmanların kendi değeri yok sayılır'
            : 'Uzman kendi değerini girmezse bu değer geçerli'}
      </small>
      {err && <span className="error">{err}</span>}
    </div>
  );
}

/** Bir ayarın türüne göre giriş alanı (klinik Ayarlar ve uzmanın Ayarlarım sayfası ortak). */
export function SettingInput({
  id,
  def,
  raw,
  setRaw,
  initial,
  disabled = false,
}: {
  id: string;
  def: SettingDef;
  raw: string;
  setRaw: (v: string) => void;
  initial: unknown;
  disabled?: boolean;
}) {
  return (
    <fieldset className="plain" disabled={disabled}>
      {def.type === 'enum' ? (
        <select id={id} value={raw} onChange={(e) => setRaw(e.target.value)}>
          {def.options.map((o) => (
            <option key={o} value={o}>
              {def.optionLabels?.[o] ?? o}
            </option>
          ))}
        </select>
      ) : def.type === 'text' ? (
        <textarea
          id={id}
          rows={3}
          maxLength={def.maxLength}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
        />
      ) : def.type === 'enum_list' ? (
        <span className="row">
          {def.options.map((o) => {
            const sel = raw === '' ? [] : raw.split(',');
            return (
              <label key={o} className="row">
                <input
                  type="checkbox"
                  checked={sel.includes(o)}
                  onChange={(e) =>
                    setRaw((e.target.checked ? [...sel, o] : sel.filter((x) => x !== o)).join(','))
                  }
                />
                {def.optionLabels?.[o] ?? o}
              </label>
            );
          })}
        </span>
      ) : def.type === 'time' ? (
        <input id={id} type="time" value={raw} onChange={(e) => setRaw(e.target.value)} />
      ) : def.type === 'boolean' ? (
        <select id={id} value={raw} onChange={(e) => setRaw(e.target.value)}>
          <option value="true">Açık</option>
          <option value="false">Kapalı</option>
        </select>
      ) : def.type === 'int_list' ? (
        <IntListEditor id={id} def={def} initial={initial as readonly number[]} onChange={setRaw} />
      ) : (
        <input id={id} inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value)} />
      )}
    </fieldset>
  );
}

/**
 * Sayı listesi ayarı: her değer ayrı satır (sayı + birim + Sil), altta
 * "+ … ekle". Kayıt biçimi aynı kalır (ör. dakika dizisi); doğrulama parseInput'ta.
 */
function IntListEditor({
  id,
  def,
  initial,
  onChange,
}: {
  id: string;
  def: Extract<SettingDef, { type: 'int_list' }>;
  initial: readonly number[];
  onChange: (raw: string) => void;
}) {
  const units = listUnits(def);
  const [rows, setRows] = useState<ListRow[]>(() => toRows(def, initial));
  // Kayıttan sonra (ya da kapsam değişince) gelen değerle yeniden başla.
  useEffect(() => {
    setRows(toRows(def, initial));
  }, [def, initial]);
  const update = (next: ListRow[]) => {
    setRows(next);
    onChange(rowsToInput(next));
  };
  const first = units[0]?.mult ?? 1;
  return (
    <div className="int-list">
      {rows.map((r, i) => (
        // Satırların kimliği yok; sıra değişmediği için konum anahtar olarak yeterli.
        // biome-ignore lint/suspicious/noArrayIndexKey: satırlar yalnız sondan eklenir/silinir
        <div className="row" key={i}>
          <input
            id={i === 0 ? id : undefined}
            aria-label={`${def.itemLabel ?? 'Değer'} ${i + 1}`}
            inputMode="numeric"
            className="int-list-n"
            value={r.n}
            onChange={(e) =>
              update(rows.map((x, j) => (j === i ? { ...x, n: e.target.value } : x)))
            }
          />
          {units.length > 1 ? (
            <select
              aria-label="Birim"
              value={r.mult}
              onChange={(e) =>
                update(rows.map((x, j) => (j === i ? { ...x, mult: Number(e.target.value) } : x)))
              }
            >
              {units.map((u) => (
                <option key={u.mult} value={u.mult}>
                  {u.label}
                </option>
              ))}
            </select>
          ) : (
            units[0]?.label && <span className="muted">{units[0].label}</span>
          )}
          {def.itemSuffix && <span className="muted">{def.itemSuffix}</span>}
          <button
            type="button"
            className="link"
            disabled={rows.length <= (def.minItems ?? 0)}
            onClick={() => update(rows.filter((_, j) => j !== i))}
          >
            Sil
          </button>
        </div>
      ))}
      {rows.length === 0 && <span className="muted">Hiç yok</span>}
      {rows.length < def.maxItems && (
        <button
          type="button"
          className="link"
          onClick={() => update([...rows, { n: '', mult: first }])}
        >
          + {def.itemLabel ?? 'Değer'} ekle
        </button>
      )}
    </div>
  );
}
