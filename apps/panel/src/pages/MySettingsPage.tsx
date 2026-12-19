import {
  EXPERT_EDITABLE_KEYS,
  expertMayOverride,
  resolveSetting,
  SETTINGS,
  type SettingDef,
  type SettingKey,
  type SettingRecord,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { MyDeskSettings } from '../components/MyDeskSettings';
import { PageHead } from '../components/ui';
import { type IntakeItem, loadInstrumentChoices } from '../lib/intake';
import { formatSetting, parseInput, toInput, unitLabel } from '../lib/settingsForm';
import { supabase } from '../lib/supabase';
import { SettingInput } from './SettingsPage';

interface Row {
  key: string;
  scope: SettingRecord['scope'];
  workspace_id: string | null;
  scope_ref: string | null;
  value: unknown;
  valid_from: string;
  valid_to: string | null;
}

/** Sayfadaki bölümler: kayıt defterinin kategorisi ve (hatırlatmalarda) içerik türü. */
const SECTIONS: { title: string; hint?: string; keys: SettingKey[] }[] = [
  {
    title: 'Görüşmeler',
    keys: [
      'sessions.durations',
      'sessions.expert_buffer_minutes',
      'sessions.video_join_before_minutes',
      'sessions.reminder_offsets_minutes',
    ],
  },
  { title: 'Ön görüşme', keys: ['sessions.offers_intake', 'sessions.intake_minutes'] },
  {
    title: 'İlk görüşme öncesi bilgi formu',
    hint: 'Danışanın seninle ilk randevusu verildiğinde (ya da isteği onaylandığında).',
    keys: ['intake.mode'],
  },
  {
    title: 'Danışanın randevu alması',
    hint: "Danışan yalnız Ajanda'da girdiğin uygun saatlerden boş olanları görür.",
    keys: [
      'booking.client_mode',
      'booking.client_min_hours',
      'booking.client_max_days',
      'booking.client_max_open',
      'booking.request_hours',
    ],
  },
  {
    title: 'Ölçekler',
    keys: ['assessments.show_scores_to_client', 'assessments.overdue_days'],
  },
  {
    title: 'Egzersiz hatırlatmaları',
    hint: 'İçeriğin kendi hatırlatması ya da programa özel ayar varsa o geçerli olur.',
    keys: ['reminders.exercise_mode', 'reminders.exercise_after_days', 'reminders.exercise_time'],
  },
  {
    title: 'Form / ödev hatırlatmaları',
    keys: ['reminders.form_mode', 'reminders.form_after_days', 'reminders.form_time'],
  },
  {
    title: 'Ölçek hatırlatmaları',
    keys: [
      'reminders.assessment_mode',
      'reminders.assessment_after_days',
      'reminders.assessment_time',
    ],
  },
];

/**
 * Ayarlarım: uzman, kliniğin izin verdiği ayarlarda kendi değerini seçer.
 * Her satırda kliniğin değeri görünür; "Kliniğin ayarına dön" kendi değerini kapatır.
 * Yetki, izinli liste, kilit ve değer denetimi sunucuda (set_my_setting).
 */
export function MySettingsPage() {
  const { current, session } = useAuth();
  const ws = current?.id ?? null;
  const me = session?.user.id ?? null;
  const [records, setRecords] = useState<SettingRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!ws || !me) return;
    const { data, error: e } = await supabase
      .from('settings')
      .select('key, scope, workspace_id, scope_ref, value, valid_from, valid_to')
      .in('key', [...EXPERT_EDITABLE_KEYS, 'team.expert_locked'])
      .or(`workspace_id.is.null,workspace_id.eq.${ws}`);
    setError(e?.message ?? null);
    setRecords(
      ((data ?? []) as Row[])
        .filter((r) => r.scope !== 'expert' || r.scope_ref === me)
        .map((r) => ({
          key: r.key,
          scope: r.scope,
          workspaceId: r.workspace_id,
          scopeId: r.scope_ref,
          value: r.value,
          validFrom: r.valid_from,
          validTo: r.valid_to,
        })),
    );
    setLoaded(true);
  }, [ws, me]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="stack">
      <PageHead title="Ayarlarım" eyebrow={current?.brand.displayName} />
      <p className="muted" style={{ margin: 0 }}>
        Burada yaptığın değişiklik yalnız senin danışanlarına uygulanır. Değiştirmediğin ayarlarda
        kliniğin ayarı geçerli olur ve klinik değiştirirse seninki de değişir.
      </p>
      <div className="card row" style={{ flexWrap: 'wrap', gap: 12 }}>
        <span className="muted">Mesajlaşma ve görüşme bağlantın:</span>
        <Link to="/profil">Profilim</Link>
        <span className="muted">· Uygun saatlerin:</span>
        <Link to="/takvim">Ajanda</Link>
      </div>
      {error && <p className="error">Ayarlar okunamadı: {error}</p>}
      {!loaded && !error && <p className="muted">Yükleniyor…</p>}
      {loaded &&
        ws &&
        me &&
        SECTIONS.map((sec) => (
          <fieldset key={sec.title} className="card stack settings-list">
            <legend>{sec.title}</legend>
            {sec.hint && <p className="muted">{sec.hint}</p>}
            {sec.keys.map((k) => (
              <MySettingRow
                key={k}
                settingKey={k}
                records={records}
                workspaceId={ws}
                me={me}
                onSaved={load}
              />
            ))}
            {sec.keys.includes('intake.mode') && <IntakeListEditor workspaceId={ws} />}
            {sec.keys.includes('booking.client_mode') && (
              <AvailabilityHint workspaceId={ws} me={me} />
            )}
          </fieldset>
        ))}
      {ws && me && <MyDeskSettings workspaceId={ws} me={me} />}
    </section>
  );
}

function MySettingRow({
  settingKey,
  records,
  workspaceId,
  me,
  onSaved,
}: {
  settingKey: SettingKey;
  records: SettingRecord[];
  workspaceId: string;
  me: string;
  onSaved: () => Promise<void>;
}) {
  const def = SETTINGS[settingKey] as SettingDef;
  const ctx = useMemo(() => ({ at: new Date(), workspaceId, expertId: me }), [workspaceId, me]);
  const effective = resolveSetting(settingKey, records, ctx);
  const clinic = resolveSetting(settingKey, records, { at: ctx.at, workspaceId });
  const locked = !expertMayOverride(settingKey, records, ctx);
  const own = effective.source === 'expert';
  const [raw, setRaw] = useState(toInput(def, effective.value));
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRaw(toInput(def, effective.value));
  }, [def, effective.value]);

  async function save(value: unknown) {
    setBusy(true);
    const { error } = await supabase.rpc('set_my_setting', {
      p_workspace_id: workspaceId,
      p_key: settingKey,
      p_value: value,
    });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Kaydedilemedi: ${error.message}` });
    setMsg({ kind: 'ok', text: value === null ? 'Kliniğin ayarına dönüldü' : 'Kaydedildi' });
    await onSaved();
  }

  function submit() {
    const parsed = parseInput(def, raw);
    if (!parsed.ok) return setMsg({ kind: 'error', text: parsed.error });
    void save(parsed.value);
  }

  const id = `my-${settingKey}`;
  const unit = unitLabel(def);
  return (
    <div className="setting">
      <label htmlFor={id}>
        <strong>{def.label}</strong>
        <span className="muted">{def.description}</span>
      </label>
      <div className="row">
        <SettingInput
          id={id}
          def={def}
          raw={raw}
          setRaw={setRaw}
          initial={effective.value}
          disabled={locked || busy}
        />
        {unit && def.type !== 'int_list' && <span className="muted">{unit}</span>}
        {!locked && (
          <button
            type="button"
            disabled={busy || raw === toInput(def, effective.value)}
            onClick={submit}
          >
            Kaydet
          </button>
        )}
        {locked ? (
          <span className="chip grey">Kurum belirliyor</span>
        ) : own ? (
          <span className="chip">Sana özel</span>
        ) : null}
      </div>
      <div className="row lock-row">
        <small className="muted">Kliniğin ayarı: {formatSetting(def, clinic.value)}</small>
        {own && !locked && (
          <button type="button" className="link" disabled={busy} onClick={() => void save(null)}>
            Kliniğin ayarına dön
          </button>
        )}
      </div>
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  );
}

/** "Hep gönderilecekler": pencerede seçili gelen ya da kendiliğinden giden formlar. */
function IntakeListEditor({ workspaceId }: { workspaceId: string }) {
  const [items, setItems] = useState<IntakeItem[] | null>(null);
  const [choices, setChoices] = useState<IntakeItem[] | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  useEffect(() => {
    void supabase.rpc('intake_items', { p_workspace_id: workspaceId }).then(({ data }) =>
      setItems(
        (
          (data ?? []) as {
            instrument_id: string;
            version_id: string;
            name: string;
            purpose: IntakeItem['purpose'];
          }[]
        ).map((r) => ({
          instrumentId: r.instrument_id,
          versionId: r.version_id,
          name: r.name,
          purpose: r.purpose,
        })),
      ),
    );
  }, [workspaceId]);

  async function save(next: IntakeItem[]) {
    const { error } = await supabase.rpc('set_my_intake_items', {
      p_workspace_id: workspaceId,
      p_instrument_ids: next.map((i) => i.instrumentId),
    });
    if (error) return setMsg({ kind: 'error', text: `Kaydedilemedi: ${error.message}` });
    setItems(next);
    setMsg({ kind: 'ok', text: 'Kaydedildi' });
  }

  if (!items) return null;
  const extra = (choices ?? []).filter(
    (c) => !items.some((i) => i.instrumentId === c.instrumentId),
  );
  return (
    <div className="setting">
      <div>
        <strong>Hep gönderilecekler</strong>
        <span className="muted">
          {' '}
          Pencerede seçili gelir; "Kendiliğinden gönder"de bunlar gider.
        </span>
      </div>
      {items.length === 0 && <p className="muted">Liste boş.</p>}
      {items.map((i) => (
        <div key={i.instrumentId} className="intake-row">
          <span className="grow">{i.name}</span>
          <button
            type="button"
            className="link"
            onClick={() => void save(items.filter((x) => x.instrumentId !== i.instrumentId))}
          >
            Kaldır
          </button>
        </div>
      ))}
      {items.length < 10 &&
        (choices === null ? (
          <button
            type="button"
            className="link"
            onClick={() => void loadInstrumentChoices(workspaceId).then(setChoices)}
          >
            + Form ya da ölçek ekle
          </button>
        ) : (
          <select
            aria-label="Form ya da ölçek ekle"
            value=""
            onChange={(e) => {
              const c = extra.find((x) => x.instrumentId === e.target.value);
              if (c) void save([...items, c]);
            }}
          >
            <option value="">Form ya da ölçek seç…</option>
            {extra.map((c) => (
              <option key={c.instrumentId} value={c.instrumentId}>
                {c.name} ({c.purpose === 'exercise' ? 'form' : 'ölçek'})
              </option>
            ))}
          </select>
        ))}
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  );
}

/** Uygun saat girilmemişse danışan randevu alamaz: uzmana hatırlat. */
function AvailabilityHint({ workspaceId, me }: { workspaceId: string; me: string }) {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => {
    void supabase
      .from('expert_availability')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .eq('expert_id', me)
      .then(({ count }) => setHas((count ?? 0) > 0));
  }, [workspaceId, me]);
  if (has !== false) return null;
  return (
    <p className="error">
      Henüz uygun saat girmedin; danışanların randevu alamaz. <Link to="/takvim">Ajanda</Link>{' '}
      sayfasından "Kendi randevu saatlerim"i doldur.
    </p>
  );
}
