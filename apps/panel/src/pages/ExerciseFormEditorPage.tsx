import {
  type ExerciseSettings,
  InstrumentDefinition,
  type InstrumentItem,
  type Reminder,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AssignDialog } from '../components/AssignDialog';
import { ConfirmButton } from '../components/ConfirmButton';
import {
  asForm,
  asSettings,
  DAY_LABEL,
  FIELD_KIND_LABEL,
  FIELD_KINDS,
  type FieldKind,
  type FullSettings,
  fieldKind,
  move,
  newField,
  reminderText,
  renumber,
  withMode,
} from '../lib/exerciseForm';
import { supabase } from '../lib/supabase';
import { useSetting } from '../lib/useSetting';

type Form = InstrumentDefinition;

interface FormRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  exercise_settings: ExerciseSettings;
  instrument_versions: { id: string; version: number; status: string; definition: unknown }[];
}

const MODES: { mode: Reminder['mode']; label: string }[] = [
  { mode: 'daily', label: 'Her gün' },
  { mode: 'weekdays', label: 'Belirli günler' },
  { mode: 'after_session', label: 'Seanstan sonra' },
  { mode: 'none', label: 'Hatırlatma yok' },
];

/**
 * Egzersiz / ödev formu düzenleyicisi (onaylanan önizlemeye göre): yönerge,
 * alanlar, hatırlatma, paylaşım ve canlı telefon önizlemesi. Taslak her
 * değişiklikten kısa süre sonra kendiliğinden kaydedilir; danışanlar yalnız
 * YAYINDAKİ sürümü görür. Hatırlatma ve paylaşım sürümsüzdür, yeni atamalara
 * uygulanır.
 */
export function ExerciseFormEditorPage() {
  const { id } = useParams();
  const { current, roles } = useAuth();
  const [row, setRow] = useState<FormRow | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [settings, setSettings] = useState<FullSettings | null>(null);
  const [save, setSave] = useState<'saved' | 'saving' | 'error' | 'idle'>('idle');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const savedForm = useRef('');
  const savedSettings = useRef('');
  const maxPerDay = useSetting('notifications.max_per_day', { workspaceId: current?.id ?? null });

  const load = useCallback(async () => {
    if (!id) return;
    const { data, error } = await supabase
      .from('instruments')
      .select(
        'id, workspace_id, name, description, exercise_settings, instrument_versions!instrument_versions_instrument_id_fkey(id, version, status, definition)',
      )
      .eq('id', id)
      .single();
    if (error) return setMsg({ kind: 'error', text: error.message });
    const r = data as FormRow;
    setRow(r);
    const d = draftOf(r) ?? publishedOf(r);
    const f = asForm(d?.definition);
    setForm(f);
    savedForm.current = JSON.stringify(f);
    const s = asSettings(r.exercise_settings);
    setSettings(s);
    savedSettings.current = JSON.stringify(s);
    setSave('idle');
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const own = !!row && row.workspace_id === current?.id && roles.some((r) => r !== 'client');
  const draft = row ? draftOf(row) : undefined;
  const published = row ? publishedOf(row) : undefined;
  const editable = own && !!draft;

  // Kendiliğinden kaydetme: yazmayı bıraktıktan 800 ms sonra, yalnız değişen kısım.
  useEffect(() => {
    if (!own || !row || !form || !settings) return;
    const f = JSON.stringify(form);
    const s = JSON.stringify(settings);
    const formDirty = editable && draft && f !== savedForm.current;
    const settingsDirty = s !== savedSettings.current;
    if (!formDirty && !settingsDirty) return;
    const t = setTimeout(async () => {
      setSave('saving');
      const results = await Promise.all([
        formDirty && draft
          ? supabase.from('instrument_versions').update({ definition: form }).eq('id', draft.id)
          : null,
        settingsDirty
          ? supabase.from('instruments').update({ exercise_settings: settings }).eq('id', row.id)
          : null,
      ]);
      const err = results.find((r) => r?.error)?.error;
      if (err) {
        setSave('error');
        return setMsg({ kind: 'error', text: `Kaydedilemedi: ${err.message}` });
      }
      if (formDirty) savedForm.current = f;
      if (settingsDirty) savedSettings.current = s;
      setSave('saved');
    }, 800);
    return () => clearTimeout(t);
  }, [form, settings, own, editable, draft, row]);

  const check = useMemo(() => (form ? InstrumentDefinition.safeParse(form) : null), [form]);

  if (!row || !form || !settings) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;

  const setItems = (items: InstrumentItem[]) => setForm({ ...form, items });
  const setItem = (i: number, item: InstrumentItem) =>
    setItems(form.items.map((x, j) => (j === i ? item : x)));

  async function rename(name: string) {
    if (!row || !name.trim() || name === row.name) return;
    const { error } = await supabase
      .from('instruments')
      .update({ name: name.trim() })
      .eq('id', row.id);
    if (error) return setMsg({ kind: 'error', text: error.message });
    setRow({ ...row, name: name.trim() });
  }

  async function publish() {
    if (!draft || !check?.success) return;
    setMsg(null);
    await supabase.from('instrument_versions').update({ definition: form }).eq('id', draft.id);
    savedForm.current = JSON.stringify(form);
    const { error } = await supabase.rpc('publish_instrument_version', { p_version_id: draft.id });
    if (error) return setMsg({ kind: 'error', text: `Yayınlanamadı: ${error.message}` });
    setMsg({
      kind: 'ok',
      text: `Sürüm ${draft.version} yayınlandı. Artık danışanlara atanabilir.`,
    });
    await load();
  }

  async function openDraft() {
    if (!row) return;
    const { error } = await supabase.rpc('new_instrument_draft', { p_instrument_id: row.id });
    if (error) return setMsg({ kind: 'error', text: error.message });
    await load();
  }

  const problem = check && !check.success ? check.error.issues[0] : null;
  const r = settings.reminder;

  return (
    <section className="stack">
      <p>
        <Link to="/kutuphane">← İçerik kütüphanesi</Link>
      </p>
      <div className="lib-head">
        <div className="stack tight grow">
          {own ? (
            <input
              className="title-input"
              aria-label="Formun adı"
              defaultValue={row.name}
              maxLength={200}
              onBlur={(e) => void rename(e.target.value)}
            />
          ) : (
            <h1>{row.name}</h1>
          )}
          <div className="row wrap tight">
            <span className="tag">Form / ödev</span>
            {published && <span className="pill ok-pill">Yayında · sürüm {published.version}</span>}
            {draft && <span className="pill draft-pill">Taslak · sürüm {draft.version}</span>}
            {own && (
              <small className="muted" aria-live="polite">
                {save === 'saving'
                  ? 'Kaydediliyor…'
                  : save === 'saved'
                    ? 'Otomatik kaydedildi'
                    : save === 'error'
                      ? 'Kaydedilemedi'
                      : ''}
              </small>
            )}
          </div>
        </div>
        {own && (
          <div className="row tight">
            {published && (
              <button type="button" className="secondary" onClick={() => setAssigning(true)}>
                Danışana ata
              </button>
            )}
            {draft ? (
              <button type="button" disabled={!check?.success} onClick={() => void publish()}>
                Yayınla
              </button>
            ) : (
              <button type="button" className="secondary" onClick={() => void openDraft()}>
                Alanları düzenlemek için yeni sürüm aç
              </button>
            )}
          </div>
        )}
      </div>
      {msg && <p className={msg.kind}>{msg.text}</p>}
      {editable && problem && (
        <p className="muted">
          Yayınlamadan önce: {problem.path.length ? `${problem.path.join('.')}: ` : ''}
          {problem.message}
        </p>
      )}
      {own && !draft && (
        <p className="muted">
          Yayındaki sürüm değişmez. Alanları değiştirmek için yeni sürüm açın; hatırlatma ve
          paylaşım ayarları her zaman değiştirilebilir (yeni atamalara uygulanır).
        </p>
      )}

      <div className="editor-grid">
        <div className="stack">
          <fieldset className="card stack">
            <legend>Danışana yönerge</legend>
            <textarea
              rows={3}
              value={form.instructions ?? ''}
              disabled={!editable}
              maxLength={4000}
              placeholder="Örn. Gün içinde seni zorlayan bir anı düşün ve aşağıya yaz."
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
            />
          </fieldset>

          <fieldset className="card stack">
            <legend>Alanlar ({form.items.length})</legend>
            {form.items.length === 0 && <p className="muted">Henüz alan yok.</p>}
            {form.items.map((item, i) => (
              <FieldEditor
                key={item.id}
                item={item}
                editable={editable}
                first={i === 0}
                last={i === form.items.length - 1}
                onChange={(x) => setItem(i, x)}
                onMove={(d) => setItems(move(form.items, i, d))}
                onDelete={() => setItems(form.items.filter((_, j) => j !== i))}
              />
            ))}
            {editable && (
              <div className="stack tight">
                <small className="muted">+ Alan ekle</small>
                <div className="row wrap tight">
                  {FIELD_KINDS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      className="chip"
                      onClick={() => setItems([...form.items, newField(form.items, k)])}
                    >
                      {FIELD_KIND_LABEL[k]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </fieldset>

          <fieldset className="card stack">
            <legend>Hatırlatma</legend>
            <fieldset className="row wrap tight plain" aria-label="Hatırlatma sıklığı">
              {MODES.map((m) => (
                <button
                  key={m.mode}
                  type="button"
                  aria-pressed={r.mode === m.mode}
                  className={r.mode === m.mode ? 'choice on' : 'choice'}
                  disabled={!own}
                  onClick={() => setSettings({ ...settings, reminder: withMode(r, m.mode) })}
                >
                  {m.label}
                </button>
              ))}
            </fieldset>
            {r.mode === 'weekdays' && (
              <fieldset className="row wrap tight plain" aria-label="Günler">
                {DAY_LABEL.map((d, i) => {
                  const on = r.days.includes(i + 1);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      className={on ? 'chip on' : 'chip'}
                      disabled={!own || (on && r.days.length === 1)}
                      onClick={() =>
                        setSettings({
                          ...settings,
                          reminder: {
                            ...r,
                            days: on
                              ? r.days.filter((x) => x !== i + 1)
                              : [...r.days, i + 1].sort(),
                          },
                        })
                      }
                    >
                      {d}
                    </button>
                  );
                })}
              </fieldset>
            )}
            {r.mode !== 'none' && (
              <div className="row wrap">
                {r.mode === 'after_session' && (
                  <label>
                    Seanstan kaç gün sonra
                    <input
                      type="number"
                      min={0}
                      max={14}
                      value={r.afterDays}
                      disabled={!own}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          reminder: {
                            ...r,
                            afterDays: Math.max(0, Math.min(14, Number(e.target.value) || 0)),
                          },
                        })
                      }
                    />
                  </label>
                )}
                <label>
                  Saat
                  <input
                    type="time"
                    value={r.time}
                    disabled={!own}
                    onChange={(e) =>
                      e.target.value &&
                      setSettings({ ...settings, reminder: { ...r, time: e.target.value } })
                    }
                  />
                </label>
              </div>
            )}
            <p className="muted">{reminderText(r)}</p>
            <label className="check">
              <input
                type="checkbox"
                checked={r.clientCanChange ?? true}
                disabled={!own}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    reminder: { ...r, clientCanChange: e.target.checked },
                  })
                }
              />
              Danışan saati kendi telefonundan değiştirebilir
            </label>
            <small className="muted">
              Danışana günde en fazla {maxPerDay ?? 1} hatırlatma gider (Ayarlar › Bildirimler).
              Formu o gün doldurduysa hatırlatılmaz.
            </small>
          </fieldset>

          <fieldset className="card stack">
            <legend>Gizlilik</legend>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.shareWithExpert}
                disabled={!own}
                onChange={(e) => setSettings({ ...settings, shareWithExpert: e.target.checked })}
              />
              Notlar uzmanla paylaşılsın
            </label>
            <small className="muted">
              {settings.shareWithExpert
                ? 'Uzman, danışanın yazdıklarını görür. Danışan bunu formun altında görür.'
                : 'Notlar yalnız danışanın hesabında kalır; uzman yalnız formun doldurulup doldurulmadığını görür.'}{' '}
              Bu tercih kayıt anında sabitlenir: sonradan açılsa bile eski notlar paylaşılmaz.
            </small>
          </fieldset>
        </div>

        <FormPreview name={row.name} form={form} settings={settings} />
      </div>

      {assigning && published && current && (
        <AssignDialog
          workspaceId={current.id}
          title={row.name}
          target={{ instrumentVersionId: published.id }}
          note={`${reminderText(r)} ${settings.shareWithExpert ? 'Notlar uzmanla paylaşılır.' : 'Notlar uzmanla paylaşılmaz.'}`}
          onClose={() => setAssigning(false)}
        />
      )}
    </section>
  );
}

const draftOf = (r: FormRow) =>
  r.instrument_versions
    .filter((v) => v.status === 'draft')
    .sort((a, b) => b.version - a.version)[0];
const publishedOf = (r: FormRow) => r.instrument_versions.find((v) => v.status === 'published');

function FieldEditor({
  item,
  editable,
  first,
  last,
  onChange,
  onMove,
  onDelete,
}: {
  item: InstrumentItem;
  editable: boolean;
  first: boolean;
  last: boolean;
  onChange: (x: InstrumentItem) => void;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
}) {
  const kind = fieldKind(item);
  const required = item.required !== false;

  function changeKind(k: FieldKind) {
    const fresh = newField([], k);
    onChange({
      ...fresh,
      id: item.id,
      text: item.text,
      ...(item.section ? { section: item.section } : {}),
    } as InstrumentItem);
  }

  return (
    <div className="field-edit">
      {(editable || item.section) && (
        <input
          aria-label="Yeni bölüm başlığı"
          className="section-input"
          value={item.section ?? ''}
          disabled={!editable}
          maxLength={200}
          placeholder="Yeni bölüm başlığı (isteğe bağlı: danışan formu bölüm bölüm doldurur)"
          onChange={(e) =>
            onChange(
              e.target.value
                ? { ...item, section: e.target.value }
                : (({ section: _s, ...rest }) => rest)(item),
            )
          }
        />
      )}
      <div className="row wrap tight">
        <input
          className="grow"
          aria-label="Alan başlığı"
          value={item.text}
          disabled={!editable}
          maxLength={1000}
          placeholder="Alan başlığı"
          onChange={(e) => onChange({ ...item, text: e.target.value })}
        />
        <select
          aria-label="Alan türü"
          value={kind}
          disabled={!editable}
          onChange={(e) => changeKind(e.target.value as FieldKind)}
        >
          {FIELD_KINDS.map((k) => (
            <option key={k} value={k}>
              {FIELD_KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={required}
            disabled={!editable}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? (({ required: _r, ...rest }) => rest)(item)
                  : { ...item, required: false },
              )
            }
          />
          Zorunlu
        </label>
        {editable && (
          <span className="row tools">
            <button
              type="button"
              className="link"
              disabled={first}
              onClick={() => onMove(-1)}
              aria-label="Yukarı"
            >
              ↑
            </button>
            <button
              type="button"
              className="link"
              disabled={last}
              onClick={() => onMove(1)}
              aria-label="Aşağı"
            >
              ↓
            </button>
            <ConfirmButton label="Sil" onConfirm={async () => onDelete()} />
          </span>
        )}
      </div>
      {kind === 'scale' && item.type === 'number' && (
        <div className="row tight">
          <label>
            En az
            <input
              type="number"
              value={item.min}
              disabled={!editable}
              onChange={(e) => onChange({ ...item, min: Number(e.target.value) })}
            />
          </label>
          <label>
            En çok
            <input
              type="number"
              value={item.max}
              disabled={!editable}
              onChange={(e) => onChange({ ...item, max: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
      {kind === 'choice' && 'options' in item && (
        <div className="stack tight options">
          {item.options.map((o, oi) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: seçenekler yalnız sırayla değişir
            <div key={oi} className="row tight">
              <input
                className="grow"
                aria-label={`Seçenek ${oi + 1}`}
                value={o.label}
                disabled={!editable}
                maxLength={200}
                onChange={(e) =>
                  onChange({
                    ...item,
                    options: item.options.map((x, j) =>
                      j === oi ? { ...x, label: e.target.value } : x,
                    ),
                  })
                }
              />
              {editable && item.options.length > 2 && (
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    onChange({
                      ...item,
                      options: renumber(item.options.filter((_, j) => j !== oi)),
                    })
                  }
                >
                  Kaldır
                </button>
              )}
            </div>
          ))}
          {editable && item.options.length < 20 && (
            <button
              type="button"
              className="link"
              onClick={() =>
                onChange({
                  ...item,
                  options: renumber([
                    ...item.options,
                    { label: `Seçenek ${item.options.length + 1}` },
                  ]),
                })
              }
            >
              + Seçenek ekle
            </button>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={item.type === 'multi_choice'}
              disabled={!editable}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? {
                        id: item.id,
                        text: item.text,
                        type: 'multi_choice',
                        options: item.options,
                        ...(item.required === false ? { required: false } : {}),
                      }
                    : {
                        id: item.id,
                        text: item.text,
                        type: 'single_choice',
                        options: item.options,
                        ...(item.required === false ? { required: false } : {}),
                      },
                )
              }
            />
            Birden çok seçilebilir
          </label>
        </div>
      )}
    </div>
  );
}

/** Danışanın telefonunda görünüşü (kaydedilmemiş değişiklikler dahil, anlık). */
function FormPreview({
  name,
  form,
  settings,
}: {
  name: string;
  form: Form;
  settings: FullSettings;
}) {
  return (
    <figure className="phone preview" aria-label="Telefon önizlemesi">
      <div className="phone-top">
        <small>Egzersiz</small>
        <strong>{name}</strong>
      </div>
      <div className="phone-body">
        {form.instructions?.trim() && <p className="pre-line">{form.instructions}</p>}
        {form.items.map((item) => {
          const kind = fieldKind(item);
          const label = (
            <span className="small">
              <strong>{item.text || 'Başlıksız alan'}</strong>
              {item.required === false && <span className="muted"> (isteğe bağlı)</span>}
            </span>
          );
          return (
            <div key={item.id} className="phone-card">
              {kind === 'check' ? (
                <span className="small">☐ {item.text || 'Başlıksız alan'}</span>
              ) : (
                label
              )}
              {kind === 'short' && <div className="fake-input">…</div>}
              {kind === 'long' && (
                <div className="fake-input tall">Aklınızdan geçenleri yazın…</div>
              )}
              {kind === 'scale' && item.type === 'number' && (
                <div className="fake-slider">
                  <span>{item.min}</span>
                  <span className="track" />
                  <span>{item.max}</span>
                </div>
              )}
              {kind === 'choice' && 'options' in item && (
                <div className="small">
                  {item.options.map((o) => (
                    <div key={o.value}>
                      {item.type === 'multi_choice' ? '☐' : '○'} {o.label}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <div className="phone-btn">Kaydet</div>
        <small className="muted">
          Hesabınıza kaydedilir
          {settings.shareWithExpert
            ? ' ve uzmanınızla paylaşılır.'
            : '; uzmanınız yalnız doldurduğunuzu görür.'}{' '}
          {reminderText(settings.reminder)}
          {settings.reminder.mode !== 'none' &&
            settings.reminder.clientCanChange !== false &&
            ' Değiştir'}
        </small>
        <small className="muted">Önceki kayıtlarım ›</small>
      </div>
      <figcaption>Önizleme (anlık)</figcaption>
    </figure>
  );
}
