import {
  ALERT_OP_LABEL,
  type AlertOp,
  type AlertRules,
  AnswerError,
  type Answers,
  InstrumentDefinition,
  type InstrumentItem,
  scaleRange,
  scoredScales,
  scoreResponse,
  validateAlertRules,
} from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import {
  changeType,
  type Draft,
  ITEM_TYPE_LABEL,
  type ItemType,
  issueLines,
  moveItem,
  newItem,
  removeItem,
} from '../lib/instrumentDraft';
import { supabase } from '../lib/supabase';
import { importWarningsKey } from './InstrumentImport';
import { draftOf, INSTRUMENT_COLUMNS, type InstrumentRow, publishedOf } from './InstrumentsPage';

type Scoring = NonNullable<Draft['scoring']>;
type Subscale = NonNullable<Scoring['subscales']>[number];
type BandDef = NonNullable<Scoring['bands']>[number];

const asDraft = (d: unknown): Draft => {
  const o = (d ?? {}) as Partial<Draft>;
  return { items: o.items ?? [], ...(o.scoring ? { scoring: o.scoring } : {}) };
};

/** Ölçek görüntüleme ve oluşturucu (taslak düzenleme, deneme, yayınlama). */
export function InstrumentEditorPage() {
  const { id } = useParams();
  const { current, roles } = useAuth();
  const [row, setRow] = useState<InstrumentRow | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [viewDef, setViewDef] = useState<Draft | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const canEdit = !!row && row.workspace_id === current?.id && roles.some((r) => r !== 'client');
  const draftVersion = row ? draftOf(row) : undefined;
  const published = row ? publishedOf(row) : undefined;

  const load = useCallback(async () => {
    if (!id) return;
    const { data, error } = await supabase
      .from('instruments')
      .select(INSTRUMENT_COLUMNS)
      .eq('id', id)
      .single();
    if (error) return setMsg({ kind: 'error', text: error.message });
    const r = data as InstrumentRow;
    setRow(r);
    const d = draftOf(r);
    const p = publishedOf(r);
    const ids = [d?.id, p?.id].filter(Boolean) as string[];
    const { data: defs } = await supabase
      .from('instrument_versions')
      .select('id, definition')
      .in('id', ids);
    const byId = new Map((defs ?? []).map((x) => [x.id as string, asDraft(x.definition)]));
    const dd = d ? (byId.get(d.id) ?? null) : null;
    setDraft(dd);
    setSaved(JSON.stringify(dd));
    setViewDef(p ? (byId.get(p.id) ?? null) : null);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const check = useMemo(() => (draft ? InstrumentDefinition.safeParse(draft) : null), [draft]);
  const dirty = draft !== null && JSON.stringify(draft) !== saved;

  if (!row) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;

  async function saveDraft(): Promise<boolean> {
    if (!draft || !draftVersion) return false;
    setBusy(true);
    const { error } = await supabase
      .from('instrument_versions')
      .update({ definition: draft })
      .eq('id', draftVersion.id);
    setBusy(false);
    if (error) {
      setMsg({ kind: 'error', text: `Kaydedilemedi: ${error.message}` });
      return false;
    }
    setSaved(JSON.stringify(draft));
    setMsg({ kind: 'ok', text: 'Taslak kaydedildi' });
    return true;
  }

  async function publish() {
    if (!draftVersion || !check?.success) return;
    if (dirty && !(await saveDraft())) return;
    setBusy(true);
    const { error } = await supabase.rpc('publish_instrument_version', {
      p_version_id: draftVersion.id,
    });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Yayınlanamadı: ${error.message}` });
    setMsg({
      kind: 'ok',
      text: `Sürüm ${draftVersion.version} yayınlandı. Yeni atamalar bu sürümle yapılır.`,
    });
    await load();
  }

  async function openDraft() {
    if (!row) return;
    setBusy(true);
    const { error } = await supabase.rpc('new_instrument_draft', { p_instrument_id: row.id });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: error.message });
    await load();
  }

  async function saveMeta(patch: Partial<InstrumentRow>) {
    if (!row) return;
    const { error } = await supabase.from('instruments').update(patch).eq('id', row.id);
    if (error) return setMsg({ kind: 'error', text: error.message });
    setRow({ ...row, ...patch });
  }

  const editing = canEdit && draft && draftVersion;
  const shown = editing ? draft : viewDef;
  // Uyarı puanı: bu kliniğin personeli, kütüphane ölçeğinde de kendi sınırını girer.
  // Yayındaki tanıma göre (yoksa taslağa göre) alt ölçekler ve olası aralık.
  const isStaff = roles.some((r) => r !== 'client');
  const alertSource = viewDef ?? draft;
  const parsedAlertDef = alertSource ? InstrumentDefinition.safeParse(alertSource) : null;
  const alertDef =
    isStaff && parsedAlertDef?.success && scoredScales(parsedAlertDef.data).length > 0
      ? parsedAlertDef.data
      : null;

  return (
    <section className="stack">
      <p>
        <Link to="/olcekler">← Ölçme araçları</Link>
      </p>
      <h1>{row.name}</h1>
      <p className="muted">
        {published ? `Yayındaki sürüm: ${published.version}` : 'Henüz yayınlanmadı'}
        {draftVersion && ` · Taslak: sürüm ${draftVersion.version}`}
        {row.license_note && ` · Lisans: ${row.license_note}`}
      </p>
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}

      {id && canEdit && <ImportWarnings instrumentId={id} />}

      {canEdit && (
        <MetaEditor row={row} isPlatform={current?.kind === 'platform'} onSave={saveMeta} />
      )}

      {canEdit && !draftVersion && (
        <div className="row">
          <button type="button" disabled={busy} onClick={() => void openDraft()}>
            Düzenlemek için yeni sürüm aç
          </button>
          <span className="muted">
            Yayındaki sürüm değişmez; yeni sürüm yayınlanınca yeni atamalarda kullanılır.
          </span>
        </div>
      )}

      {editing && (
        <>
          <ItemsEditor draft={draft} onChange={setDraft} />
          <ScoringEditor draft={draft} onChange={setDraft} />
          <fieldset className="card stack sticky-actions">
            {check && !check.success ? (
              <div className="stack">
                <strong>Yayınlamadan önce düzeltilmesi gerekenler:</strong>
                <ul className="issues">
                  {issueLines(check.error.issues, draft).map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="ok">Ölçek tanımı geçerli.</p>
            )}
            <div className="row">
              <button type="button" disabled={busy || !dirty} onClick={() => void saveDraft()}>
                Taslağı kaydet
              </button>
              <button
                type="button"
                disabled={busy || !check?.success}
                onClick={() => void publish()}
              >
                Yayınla
              </button>
              {dirty && <span className="muted">Kaydedilmemiş değişiklik var</span>}
            </div>
          </fieldset>
        </>
      )}

      {alertDef && current && id && (
        <AlertEditor workspaceId={current.id} instrumentId={id} def={alertDef} />
      )}

      {!editing && shown && <ReadOnlyItems def={shown} />}
      {shown && shown.items.length > 0 && <TryOut def={shown} />}
    </section>
  );
}

function MetaEditor({
  row,
  isPlatform,
  onSave,
}: {
  row: InstrumentRow;
  isPlatform: boolean;
  onSave: (p: Partial<InstrumentRow>) => Promise<void>;
}) {
  const [name, setName] = useState(row.name);
  const [description, setDescription] = useState(row.description);
  const [license, setLicense] = useState(row.license_note);
  const dirty =
    name !== row.name || description !== row.description || license !== row.license_note;
  return (
    <fieldset className="card stack">
      <legend>Genel bilgiler</legend>
      <label>
        Ad
        <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Açıklama
        <input
          value={description}
          maxLength={2000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        Kaynak / lisans notu
        <input
          value={license}
          maxLength={1000}
          placeholder="ör. Yazardan kullanım izni alındı (2026)"
          onChange={(e) => setLicense(e.target.value)}
        />
      </label>
      {isPlatform && (
        <div className="row">
          <label className="check">
            <input
              type="checkbox"
              checked={row.visibility === 'library'}
              onChange={(e) =>
                void onSave({ visibility: e.target.checked ? 'library' : 'private' })
              }
            />
            Kütüphanede tüm kliniklerle paylaş
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={row.copyable}
              onChange={(e) => void onSave({ copyable: e.target.checked })}
            />
            Klinikler kopyalayıp uyarlayabilir (lisans izin veriyorsa)
          </label>
        </div>
      )}
      <div>
        <button
          type="button"
          disabled={!dirty || !name.trim()}
          onClick={() => void onSave({ name: name.trim(), description, license_note: license })}
        >
          Bilgileri kaydet
        </button>
      </div>
    </fieldset>
  );
}

function ItemsEditor({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const setItem = (idx: number, item: InstrumentItem) =>
    onChange({ ...draft, items: draft.items.map((x, i) => (i === idx ? item : x)) });
  return (
    <fieldset className="card stack">
      <legend>Sorular ({draft.items.length})</legend>
      {draft.items.map((item, idx) => (
        <ItemEditor
          key={item.id}
          index={idx}
          item={item}
          count={draft.items.length}
          onChange={(it) => setItem(idx, it)}
          onMove={(delta) => onChange({ ...draft, items: moveItem(draft.items, idx, delta) })}
          onRemove={() => onChange(removeItem(draft, item.id))}
        />
      ))}
      <div className="row">
        <button
          type="button"
          onClick={() => onChange({ ...draft, items: [...draft.items, newItem(draft.items)] })}
        >
          Soru ekle
        </button>
      </div>
    </fieldset>
  );
}

function ItemEditor({
  index,
  item,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  item: InstrumentItem;
  count: number;
  onChange: (i: InstrumentItem) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const required = item.required ?? true;
  return (
    <div className="item-edit stack">
      <div className="row">
        <strong>
          {index + 1}. <small className="muted">({item.id})</small>
        </strong>
        <select
          value={item.type}
          onChange={(e) => onChange(changeType(item, e.target.value as ItemType))}
        >
          {(Object.keys(ITEM_TYPE_LABEL) as ItemType[]).map((t) => (
            <option key={t} value={t}>
              {ITEM_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={required}
            onChange={(e) => {
              const { required: _r, ...rest } = item;
              onChange((e.target.checked ? rest : { ...rest, required: false }) as InstrumentItem);
            }}
          />
          Zorunlu
        </label>
        {item.type === 'single_choice' && (
          <label className="check">
            <input
              type="checkbox"
              checked={item.reverse ?? false}
              onChange={(e) => {
                const { reverse: _r, ...rest } = item;
                onChange(e.target.checked ? { ...rest, reverse: true } : rest);
              }}
            />
            Ters puanlanır
          </label>
        )}
        <span className="spacer" />
        <button type="button" className="link" disabled={index === 0} onClick={() => onMove(-1)}>
          ↑
        </button>
        <button
          type="button"
          className="link"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          ↓
        </button>
        <button type="button" className="link danger" onClick={onRemove}>
          Sil
        </button>
      </div>
      <textarea
        rows={2}
        value={item.text}
        maxLength={1000}
        placeholder="Soru metni"
        onChange={(e) => onChange({ ...item, text: e.target.value })}
      />
      {(item.type === 'single_choice' || item.type === 'multi_choice') && (
        <div className="stack options">
          {item.options.map((o, oi) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: satırların kalıcı kimliği yok; alanlar denetimli olduğundan sıra kayması durum kaybettirmez
              key={`${item.id}-${oi}`}
              className="row"
            >
              <input
                className="narrow"
                inputMode="decimal"
                value={String(o.value)}
                aria-label="Puan değeri"
                onChange={(e) => {
                  const v = Number(e.target.value.replace(',', '.'));
                  onChange({
                    ...item,
                    options: item.options.map((x, j) =>
                      j === oi ? { ...x, value: Number.isFinite(v) ? v : 0 } : x,
                    ),
                  });
                }}
              />
              <input
                value={o.label}
                placeholder="Seçenek"
                aria-label="Seçenek metni"
                onChange={(e) =>
                  onChange({
                    ...item,
                    options: item.options.map((x, j) =>
                      j === oi ? { ...x, label: e.target.value } : x,
                    ),
                  })
                }
              />
              <button
                type="button"
                className="link danger"
                disabled={item.options.length <= 2}
                onClick={() =>
                  onChange({ ...item, options: item.options.filter((_, j) => j !== oi) })
                }
              >
                Kaldır
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="link"
              disabled={item.options.length >= 20}
              onClick={() =>
                onChange({
                  ...item,
                  options: [
                    ...item.options,
                    { value: Math.max(...item.options.map((x) => x.value), -1) + 1, label: '' },
                  ],
                })
              }
            >
              + Seçenek ekle
            </button>
          </div>
        </div>
      )}
      {item.type === 'number' && (
        <div className="row">
          <label>
            En az
            <input
              className="narrow"
              inputMode="decimal"
              value={String(item.min)}
              onChange={(e) => onChange({ ...item, min: Number(e.target.value) || 0 })}
            />
          </label>
          <label>
            En çok
            <input
              className="narrow"
              inputMode="decimal"
              value={String(item.max)}
              onChange={(e) => onChange({ ...item, max: Number(e.target.value) || 0 })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

function ScoringEditor({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const scoring: Scoring = draft.scoring ?? {};
  const set = (s: Scoring) => onChange({ ...draft, scoring: s });
  const scorable = draft.items.filter((i) => i.type !== 'text');
  const subs = scoring.subscales ?? [];
  const bands = scoring.bands ?? [];
  const scaleOptions = [
    { code: 'total', name: 'Toplam' },
    ...subs.map((s) => ({ code: s.code, name: s.name })),
  ];

  const setSub = (i: number, s: Subscale) =>
    set({ ...scoring, subscales: subs.map((x, j) => (j === i ? s : x)) });
  const setBand = (i: number, b: BandDef) =>
    set({ ...scoring, bands: bands.map((x, j) => (j === i ? b : x)) });

  return (
    <fieldset className="card stack">
      <legend>Puanlama</legend>
      <label>
        Toplam puan
        <select
          value={scoring.total?.method ?? 'sum'}
          onChange={(e) => set({ ...scoring, total: { method: e.target.value as 'sum' | 'mean' } })}
        >
          <option value="sum">Puanlanan soruların toplamı</option>
          <option value="mean">Puanlanan soruların ortalaması</option>
        </select>
      </label>

      <strong>Alt ölçekler</strong>
      {subs.length === 0 && (
        <p className="muted">İsteğe bağlı: soruları gruplayıp ayrı puan alın.</p>
      )}
      {subs.map((s, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: satırların kalıcı kimliği yok; alanlar denetimli olduğundan sıra kayması durum kaybettirmez
          key={`sub-${i}`}
          className="item-edit stack"
        >
          <div className="row">
            <input
              value={s.name}
              placeholder="Alt ölçek adı (ör. Kaygı)"
              onChange={(e) => setSub(i, { ...s, name: e.target.value })}
            />
            <input
              className="narrow-wide"
              value={s.code}
              placeholder="kod"
              aria-label="Alt ölçek kodu"
              onChange={(e) => setSub(i, { ...s, code: e.target.value.toLowerCase() })}
            />
            <select
              value={s.method}
              onChange={(e) => setSub(i, { ...s, method: e.target.value as 'sum' | 'mean' })}
            >
              <option value="sum">Toplam</option>
              <option value="mean">Ortalama</option>
            </select>
            <span className="spacer" />
            <button
              type="button"
              className="link danger"
              onClick={() =>
                set({
                  ...scoring,
                  subscales: subs.filter((_, j) => j !== i),
                  bands: bands.filter((b) => b.scale !== s.code),
                })
              }
            >
              Sil
            </button>
          </div>
          <div className="row">
            {scorable.map((it) => (
              <label className="check" key={it.id}>
                <input
                  type="checkbox"
                  checked={s.items.includes(it.id)}
                  onChange={(e) =>
                    setSub(i, {
                      ...s,
                      items: e.target.checked
                        ? [...s.items, it.id]
                        : s.items.filter((x) => x !== it.id),
                    })
                  }
                />
                {it.id}
              </label>
            ))}
          </div>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="link"
          onClick={() =>
            set({
              ...scoring,
              subscales: [
                ...subs,
                { code: `alt${subs.length + 1}`, name: '', method: 'sum', items: [] },
              ],
            })
          }
        >
          + Alt ölçek ekle
        </button>
      </div>

      <strong>Yorum aralıkları</strong>
      <p className="muted">
        Puan bir aralığa düşerse etiketi gösterilir (ör. 0–9 Hafif). Uzmanın ne zaman uyarılacağı
        aşağıdaki “Uyarı puanı” bölümünden ayrıca girilir.
      </p>
      {bands.map((b, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: satırların kalıcı kimliği yok; alanlar denetimli olduğundan sıra kayması durum kaybettirmez
          key={`band-${i}`}
          className="row"
        >
          <select value={b.scale} onChange={(e) => setBand(i, { ...b, scale: e.target.value })}>
            {scaleOptions.map((o) => (
              <option key={o.code} value={o.code}>
                {o.name || o.code}
              </option>
            ))}
          </select>
          <input
            className="narrow"
            inputMode="decimal"
            value={String(b.min)}
            aria-label="En az"
            onChange={(e) => setBand(i, { ...b, min: Number(e.target.value) || 0 })}
          />
          –
          <input
            className="narrow"
            inputMode="decimal"
            value={String(b.max)}
            aria-label="En çok"
            onChange={(e) => setBand(i, { ...b, max: Number(e.target.value) || 0 })}
          />
          <input
            value={b.label}
            placeholder="Etiket"
            onChange={(e) => setBand(i, { ...b, label: e.target.value })}
          />
          <button
            type="button"
            className="link danger"
            onClick={() => set({ ...scoring, bands: bands.filter((_, j) => j !== i) })}
          >
            Sil
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="link"
          onClick={() =>
            set({
              ...scoring,
              bands: [...bands, { scale: 'total', min: 0, max: 0, label: '', level: 0 }],
            })
          }
        >
          + Aralık ekle
        </button>
      </div>
    </fieldset>
  );
}

function ReadOnlyItems({ def }: { def: Draft }) {
  return (
    <fieldset className="card stack">
      <legend>Sorular</legend>
      <ol className="stack">
        {def.items.map((i) => (
          <li key={i.id}>
            {i.text} <small className="muted">· {ITEM_TYPE_LABEL[i.type]}</small>
            {'options' in i && (
              <small className="muted">
                {' '}
                ({i.options.map((o) => `${o.value}=${o.label}`).join(', ')})
              </small>
            )}
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

/** Deneme: yanıtları seçip puanın nasıl hesaplanacağını anında görmek (hiçbir şey kaydedilmez). */
function TryOut({ def }: { def: Draft }) {
  const [answers, setAnswers] = useState<Record<string, number | number[] | string | undefined>>(
    {},
  );
  const parsed = InstrumentDefinition.safeParse(def);
  let result: string;
  if (!parsed.success) result = 'Tanım tamamlanınca deneme yapılabilir.';
  else {
    try {
      const s = scoreResponse(parsed.data, answers as Answers);
      const bandText = Object.entries(s.bands)
        .map(([k, b]) => `${k === 'total' ? 'Toplam' : k}: ${b.label}`)
        .join(' · ');
      const subText = Object.entries(s.subscales)
        .map(([k, v]) => `${k} ${v ?? '—'}`)
        .join(' · ');
      result = `Toplam: ${s.total ?? '—'}${subText ? ` · ${subText}` : ''}${bandText ? ` · ${bandText}` : ''}`;
    } catch (e) {
      result =
        e instanceof AnswerError
          ? e.message.startsWith('Zorunlu')
            ? 'Zorunlu soruları yanıtlayınca puan burada görünür.'
            : e.message
          : 'Hesaplanamadı';
    }
  }
  return (
    <fieldset className="card stack">
      <legend>Dene (kaydedilmez)</legend>
      {def.items.map((i) => (
        <div key={i.id} className="stack tryout-item">
          <span>
            {i.text || <em className="muted">(metin yok)</em>}
            {(i.required ?? true) ? '' : <small className="muted"> · isteğe bağlı</small>}
          </span>
          {i.type === 'single_choice' && (
            <div className="row">
              {i.options.map((o) => (
                <label className="check" key={`${i.id}-${o.value}`}>
                  <input
                    type="radio"
                    name={`try-${i.id}`}
                    checked={answers[i.id] === o.value}
                    onChange={() => setAnswers({ ...answers, [i.id]: o.value })}
                  />
                  {o.label}
                </label>
              ))}
            </div>
          )}
          {i.type === 'multi_choice' && (
            <div className="row">
              {i.options.map((o) => {
                const cur = (answers[i.id] as number[] | undefined) ?? [];
                return (
                  <label className="check" key={`${i.id}-${o.value}`}>
                    <input
                      type="checkbox"
                      checked={cur.includes(o.value)}
                      onChange={(e) =>
                        setAnswers({
                          ...answers,
                          [i.id]: e.target.checked
                            ? [...cur, o.value]
                            : cur.filter((x) => x !== o.value),
                        })
                      }
                    />
                    {o.label}
                  </label>
                );
              })}
            </div>
          )}
          {i.type === 'number' && (
            <input
              className="narrow"
              inputMode="decimal"
              placeholder={`${i.min}–${i.max}`}
              onChange={(e) =>
                setAnswers({
                  ...answers,
                  [i.id]: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
            />
          )}
          {i.type === 'text' && (
            <input
              onChange={(e) => setAnswers({ ...answers, [i.id]: e.target.value || undefined })}
            />
          )}
        </div>
      ))}
      <p>
        <strong>{result}</strong>
      </p>
    </fieldset>
  );
}

/** Word'den içe aktarmanın ardından elle kontrol edilmesi gerekenler. */
function ImportWarnings({ instrumentId }: { instrumentId: string }) {
  const key = importWarningsKey(instrumentId);
  const [list, setList] = useState<string[] | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null') as string[] | null;
    } catch {
      return null;
    }
  });
  if (!list) return null;
  return (
    <fieldset className="card stack import-warnings">
      <legend>Yapay zekâ taslağı: kontrol edin</legend>
      <p>
        Bu ölçek Word belgesinden otomatik hazırlandı. Yayınlamadan önce maddeleri, seçenek
        puanlarını, ters maddeleri ve kesme aralıklarını belgeyle karşılaştırın; aşağıdaki "Dene"
        bölümünde birkaç yanıtla puanı sınayın.
      </p>
      {list.length > 0 ? (
        <>
          <strong>Elle kontrol edilmesi gerekenler:</strong>
          <ul>
            {list.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">Dönüştürmede sorun bildirilmedi.</p>
      )}
      <div>
        <button
          type="button"
          className="link"
          onClick={() => {
            sessionStorage.removeItem(key);
            setList(null);
          }}
        >
          Kontrol ettim, gizle
        </button>
      </div>
    </fieldset>
  );
}

type AlertForm = Record<string, { op: AlertOp; value: string }>;

/**
 * Ölçeğe özel uyarı puanı: toplam ve her alt ölçek için "… ve üstü / ve altı".
 * Uygulama değer önermez; boş = uyarı yok. Yayındaki sürümü değiştirmez.
 */
function AlertEditor({
  workspaceId,
  instrumentId,
  def,
}: {
  workspaceId: string;
  instrumentId: string;
  def: InstrumentDefinition;
}) {
  const scales = scoredScales(def);
  const [form, setForm] = useState<AlertForm>({});
  const [saved, setSaved] = useState('{}');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase
      .from('instrument_alerts')
      .select('rules')
      .eq('workspace_id', workspaceId)
      .eq('instrument_id', instrumentId)
      .maybeSingle()
      .then(({ data }) => {
        const r = ((data as { rules?: AlertRules } | null)?.rules ?? {}) as AlertRules;
        const f: AlertForm = {};
        for (const [k, v] of Object.entries(r)) f[k] = { op: v.op, value: String(v.value) };
        setForm(f);
        setSaved(JSON.stringify(f));
      });
  }, [workspaceId, instrumentId]);

  const rulesOf = (f: AlertForm): AlertRules | string => {
    const out: AlertRules = {};
    for (const [k, v] of Object.entries(f)) {
      const t = v.value.trim().replace(',', '.');
      if (t === '') continue;
      const n = Number(t);
      if (!Number.isFinite(n)) return 'Uyarı puanı bir sayı olmalı';
      out[k] = { op: v.op, value: n };
    }
    return out;
  };

  async function save() {
    const rules = rulesOf(form);
    if (typeof rules === 'string') return setMsg({ kind: 'error', text: rules });
    const problems = validateAlertRules(def, rules);
    if (problems.length) return setMsg({ kind: 'error', text: problems.join(' ') });
    setBusy(true);
    const { error } = await supabase.rpc('set_instrument_alerts', {
      p_workspace_id: workspaceId,
      p_instrument_id: instrumentId,
      p_rules: rules,
    });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: error.message });
    setSaved(JSON.stringify(form));
    setMsg({ kind: 'ok', text: 'Kaydedildi. Bundan sonraki doldurmalarda geçerli.' });
  }

  return (
    <fieldset className="card stack">
      <legend>Uyarı puanı</legend>
      <p className="muted">
        Danışanın puanı bu sınıra ulaşırsa uzmanın “İlgilenmen gerekenler” listesinde kırmızı uyarı
        görünür. Ölçeğin kılavuzundaki kesme puanına göre girin; boş bırakılırsa uyarı çıkmaz.
        Danışan bunu görmez. Yeni sürüm gerekmez; yalnız sonraki doldurmaları etkiler.
      </p>
      {scales.map((sc) => {
        const range = scaleRange(def, sc.code);
        const v = form[sc.code] ?? { op: 'gte' as AlertOp, value: '' };
        const set = (next: { op: AlertOp; value: string }) => setForm({ ...form, [sc.code]: next });
        return (
          <div key={sc.code} className="row">
            <span style={{ minWidth: 160 }}>{sc.name}</span>
            <input
              className="narrow"
              inputMode="decimal"
              aria-label={`${sc.name} uyarı puanı`}
              placeholder="boş"
              value={v.value}
              onChange={(e) => set({ ...v, value: e.target.value })}
            />
            <select
              aria-label="Yön"
              value={v.op}
              onChange={(e) => set({ ...v, op: e.target.value as AlertOp })}
            >
              {(['gte', 'lte'] as const).map((op) => (
                <option key={op} value={op}>
                  {ALERT_OP_LABEL[op]}
                </option>
              ))}
            </select>
            <small className="muted">
              olası puan: {range.min}–{range.max}
            </small>
          </div>
        );
      })}
      <div className="row">
        <button
          type="button"
          disabled={busy || JSON.stringify(form) === saved}
          onClick={() => void save()}
        >
          Kaydet
        </button>
        {msg && <span className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</span>}
      </div>
    </fieldset>
  );
}
