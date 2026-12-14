import type { Reminder } from '@imustro/shared';
import { useEffect, useMemo, useState } from 'react';
import { loadRefs, REF_LABEL, REMINDER_KIND, type RefItem, type RefKind } from '../lib/contentRefs';
import { DEFAULT_REMINDER, emptyForm } from '../lib/exerciseForm';
import { createInstrument } from '../lib/instrumentApi';
import { supabase } from '../lib/supabase';
import { useReminderDefaults } from '../lib/useSetting';
import { createProgram } from './ProgramWizard';
import { ReminderOverride } from './ReminderOverride';

export interface PickedRef {
  kind: RefKind;
  props: Record<string, unknown>;
}

/**
 * Ekrana egzersiz, form/ödev ya da ölçek ekleme: kütüphaneden ara ve seç;
 * unutulduysa burada yeni oluştur (taslak olarak açılır, düzenleyici yeni
 * sekmede açılır, ekrana hemen eklenir). Seçilen içeriğin kendi hatırlatması
 * gösterilir; istenirse yalnız bu programa özel değiştirilir.
 */
export function ContentPicker({
  kind,
  workspaceId,
  programName,
  onClose,
  onPick,
}: {
  kind: RefKind;
  workspaceId: string;
  programName: string;
  onClose: () => void;
  onPick: (p: PickedRef) => void;
}) {
  const [items, setItems] = useState<RefItem[] | null>(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<RefItem | null>(null);
  const [reminder, setReminder] = useState<Reminder | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const defaults = useReminderDefaults(workspaceId);
  const label = REF_LABEL[kind];

  useEffect(() => {
    void loadRefs(workspaceId).then((all) => setItems(all.filter((i) => i.kind === kind)));
  }, [workspaceId, kind]);

  // Aynı içeriğin birden fazla sürümü varsa en yenisi gösterilir (yayındaki önce).
  const list = useMemo(() => {
    const best = new Map<string, RefItem>();
    for (const i of items ?? []) {
      const cur = best.get(i.itemId);
      if (
        !cur ||
        (cur.status === 'draft' && i.status === 'published') ||
        (cur.status === i.status && i.version > cur.version)
      )
        best.set(i.itemId, i);
    }
    const needle = q.trim().toLocaleLowerCase('tr');
    return [...best.values()]
      .filter((i) => !needle || i.name.toLocaleLowerCase('tr').includes(needle))
      .sort((a, b) => Number(a.library) - Number(b.library) || a.name.localeCompare(b.name, 'tr'));
  }, [items, q]);

  const propsFor = (versionId: string, r: Reminder | undefined): Record<string, unknown> => {
    const key = kind === 'practice' ? 'programVersionId' : 'instrumentVersionId';
    return {
      [key]: versionId,
      ...(kind === 'assessment' ? {} : { prompt: '' }),
      ...(r ? { reminder: r } : {}),
    };
  };

  async function create() {
    const n = newName.trim();
    if (!n) return setError('Bir ad verin.');
    setBusy(true);
    setError(null);
    try {
      let versionId: string;
      let href: string;
      if (kind === 'practice') {
        const p = await createProgram(workspaceId, n, 'exercise');
        const { error: e } = await supabase.rpc('build_program_skeleton', {
          p_version_id: p.versionId,
          p_modules: [{ title: 'Ekranlar', weeks: 1 }],
          p_day_offsets: [],
        });
        if (e) throw new Error(e.message);
        versionId = p.versionId;
        href = `/kutuphane/${p.programId}`;
      } else {
        const r = await createInstrument(workspaceId, {
          name: n,
          description: '',
          purpose: 'exercise',
          exercise_settings: { reminder: DEFAULT_REMINDER, shareWithExpert: true },
        });
        await supabase
          .from('instrument_versions')
          .update({ definition: emptyForm() })
          .eq('id', r.versionId);
        versionId = r.versionId;
        href = `/kutuphane/form/${r.id}`;
      }
      // Düzenleyici yeni sekmede açılır; ekran düzenlemesi yarıda kalmaz.
      window.open(href, '_blank', 'noopener');
      onPick({ kind, props: propsFor(versionId, undefined) });
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Oluşturulamadı');
    }
  }

  return (
    <div className="dialog-backdrop">
      <dialog open className="dialog stack media-dialog" aria-label={`${label} ekle`}>
        <div className="row between">
          <h2>{label} ekle</h2>
          <button type="button" className="link" onClick={onClose}>
            Kapat
          </button>
        </div>

        {!sel && (
          <>
            {kind !== 'assessment' &&
              (creating ? (
                <div className="card stack tight">
                  <label>
                    Yeni {label.toLocaleLowerCase('tr')} adı (danışan bu adı görür)
                    <input
                      value={newName}
                      maxLength={200}
                      placeholder={
                        kind === 'practice' ? 'Örn. Nefes egzersizi' : 'Örn. Duygu günlüğü'
                      }
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </label>
                  <small className="muted">
                    Oluşturunca bu ekrana eklenir ve düzenleyicisi yeni sekmede açılır. İçini
                    doldurup yayınlayın; danışan yalnız yayındaki halini görür.
                  </small>
                  <div className="row">
                    <button type="button" disabled={busy} onClick={() => void create()}>
                      Oluştur ve ekle
                    </button>
                    <button type="button" className="secondary" onClick={() => setCreating(false)}>
                      Vazgeç
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="add-dashed" onClick={() => setCreating(true)}>
                  + Yeni {label.toLocaleLowerCase('tr')} oluştur
                </button>
              ))}
            <input
              type="search"
              placeholder="Kütüphanemde ara…"
              aria-label="Ara"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {items === null ? (
              <p className="muted">Yükleniyor…</p>
            ) : list.length === 0 ? (
              <p className="muted">
                {q ? 'Eşleşen yok.' : `Henüz ${label.toLocaleLowerCase('tr')} yok.`}
                {kind === 'assessment' && ' Yeni ölçek Ölçme araçları sayfasından eklenir.'}
              </p>
            ) : (
              <ul className="pick-list">
                {list.map((i) => (
                  <li key={i.versionId}>
                    <button
                      type="button"
                      onClick={() => {
                        setSel(i);
                        setReminder(undefined);
                      }}
                    >
                      <strong>{i.name}</strong>
                      <small className="muted">
                        {i.library ? 'Imustro kütüphanesi' : 'Kliniğimin'}
                        {i.status === 'draft' ? ' · taslak (henüz yayında değil)' : ''}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {sel && (
          <div className="stack">
            <button type="button" className="link" onClick={() => setSel(null)}>
              ← Listeye dön
            </button>
            <h3>{sel.name}</h3>
            <strong>Hatırlatma</strong>
            <ReminderOverride
              own={sel.own}
              typeDefault={defaults[REMINDER_KIND[kind]]}
              value={reminder}
              onChange={setReminder}
              programName={programName}
            />
            <div className="row">
              <button
                type="button"
                onClick={() => onPick({ kind, props: propsFor(sel.versionId, reminder) })}
              >
                Ekrana ekle
              </button>
            </div>
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </dialog>
    </div>
  );
}
