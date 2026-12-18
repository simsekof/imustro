import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ArchivedList } from '../components/ArchivedList';
import { AssignDialog } from '../components/AssignDialog';
import { ConfirmButton } from '../components/ConfirmButton';
import { createProgram, ProgramWizard } from '../components/ProgramWizard';
import { deleteLibraryItem, deleteMessage } from '../lib/deleteItem';
import { DEFAULT_REMINDER, emptyForm } from '../lib/exerciseForm';
import { createInstrument } from '../lib/instrumentApi';
import {
  type Approach,
  countsByFilter,
  editPath,
  FILTER_LABEL,
  filterItems,
  filterKey,
  groupByApproach,
  type LibraryFilter,
  type LibraryItem,
  type LibraryTab,
  summaryLine,
} from '../lib/library';
import type { ProgramReminders, Unlock } from '../lib/programView';
import { supabase } from '../lib/supabase';
import { ImportInstrument } from './InstrumentImport';

export interface ProgramRow {
  id: string;
  workspace_id: string;
  code: string;
  name: string;
  description: string;
  kind: 'course' | 'exercise';
  visibility: 'private' | 'library';
  source_version_id: string | null;
  program_versions: {
    id: string;
    version: number;
    status: string;
    published_at: string | null;
    unlock?: Unlock;
    reminders?: ProgramReminders;
  }[];
}

export const KIND_LABEL = { course: 'Haftalık program', exercise: 'Egzersiz' } as const;
export const PROGRAM_COLUMNS =
  'id, workspace_id, code, name, description, kind, visibility, source_version_id, program_versions!program_versions_program_id_fkey(id, version, status, published_at, unlock, reminders)';

export const publishedOf = (p: ProgramRow) =>
  p.program_versions.find((v) => v.status === 'published');
export const latestOf = (p: ProgramRow) =>
  [...p.program_versions].sort((a, b) => b.version - a.version)[0];

type CreateKind = 'course' | 'exercise' | 'form' | 'import';

const CREATE_MENU: { kind: CreateKind; label: string; hint: string }[] = [
  { kind: 'course', label: 'Haftalık program', hint: 'haftalar seansla ya da takvimle açılır' },
  { kind: 'exercise', label: 'Egzersiz', hint: 'sayfalardan oluşur, danışana doğrudan atanır' },
  { kind: 'form', label: 'Form / ödev', hint: 'not, günlük, değerlendirme; hatırlatmalı' },
  { kind: 'import', label: 'Dosyadan çevir', hint: 'Word ya da PDF → yapay zekâ taslağı' },
];

/**
 * İçerik kütüphanesi: kliniğin programları, tek egzersizleri ve ödev formları +
 * Imustro kütüphanesi. Tek sorgu (library_overview) kartları, sayıları ve
 * danışan sayılarını getirir; arama ve süzme tarayıcıda yapılır.
 */
export function LibraryPage() {
  const { current, roles } = useAuth();
  const wsId = current?.id ?? null;
  const isPlatform = current?.kind === 'platform';
  const isStaff = roles.some((r) => r !== 'client');
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [tab, setTab] = useState<LibraryTab>('own');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState(false);
  const [creating, setCreating] = useState<CreateKind | null>(null);
  const [assigning, setAssigning] = useState<LibraryItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const [approaches, setApproaches] = useState<Approach[]>([]);
  const [approach, setApproach] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!wsId) return;
    const [l, a] = await Promise.all([
      supabase.rpc('library_overview', { p_workspace_id: wsId }),
      supabase.from('therapy_approaches').select('id, name, position, active').order('position'),
    ]);
    if (l.error) return setMsg(l.error.message);
    setItems((l.data ?? []) as LibraryItem[]);
    setApproaches((a.data ?? []) as Approach[]);
  }, [wsId]);

  // Yaklaşımlar yalnız Imustro kütüphanesinde: klinikte "Imustro kütüphanesi" sekmesi,
  // platformda kendi içerikleri (kütüphanenin kendisi).
  const byApproach = isPlatform ? tab === 'own' : tab === 'library';
  const activeApproaches = approaches.filter((a) => a.active);

  useEffect(() => {
    void load();
  }, [load]);

  const ap = byApproach ? approach : null;
  const shown = useMemo(
    () => filterItems(items ?? [], { workspaceId: wsId ?? '', tab, query, filter, approach: ap }),
    [items, wsId, tab, query, filter, ap],
  );
  const counts = useMemo(
    () => countsByFilter(items ?? [], { workspaceId: wsId ?? '', tab, query, approach: ap }),
    [items, wsId, tab, query, ap],
  );
  // Klinik, kütüphanede yaklaşım seçmediyse içerikleri yaklaşım başlıkları altında görür.
  const groups = useMemo(
    () => (byApproach && !isPlatform && !ap ? groupByApproach(shown, approaches) : null),
    [byApproach, isPlatform, ap, shown, approaches],
  );

  async function toggleApproach(i: LibraryItem, approachId: string, on: boolean) {
    const table = i.item_type === 'form' ? 'instrument_approaches' : 'program_approaches';
    const key = i.item_type === 'form' ? 'instrument_id' : 'program_id';
    const { error } = on
      ? await supabase.from(table).insert({ [key]: i.id, approach_id: approachId })
      : await supabase.from(table).delete().eq(key, i.id).eq('approach_id', approachId);
    if (error) return setMsg(error.message);
    setItems(
      (items ?? []).map((x) =>
        x.id === i.id && x.item_type === i.item_type
          ? {
              ...x,
              approaches: on
                ? [...x.approaches, approachId]
                : x.approaches.filter((y) => y !== approachId),
            }
          : x,
      ),
    );
  }

  async function copy(i: LibraryItem) {
    if (!i.published_version_id || !wsId) return;
    setMsg(null);
    if (i.item_type === 'form') {
      const { data, error } = await supabase.rpc('copy_instrument_to_workspace', {
        p_source_version_id: i.published_version_id,
        p_target_workspace_id: wsId,
      });
      if (error) return setMsg(error.message);
      const { data: v } = await supabase
        .from('instrument_versions')
        .select('instrument_id')
        .eq('id', data as string)
        .single();
      if (v) navigate(`/kutuphane/form/${v.instrument_id}`);
      return;
    }
    const { data, error } = await supabase.rpc('copy_program_to_workspace', {
      p_source_version_id: i.published_version_id,
      p_target_workspace_id: wsId,
    });
    if (error) return setMsg(error.message);
    const { data: nv } = await supabase
      .from('program_versions')
      .select('program_id')
      .eq('id', data as string)
      .single();
    if (nv) navigate(`/kutuphane/${nv.program_id}`);
  }

  async function remove(i: LibraryItem) {
    setMsg(null);
    setNotice(null);
    try {
      const outcome = await deleteLibraryItem(i.item_type, i.id);
      setNotice(deleteMessage(i.name, outcome));
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  function pick(kind: CreateKind) {
    setMenu(false);
    setCreating(kind);
  }

  return (
    <section className="stack wide">
      <div className="lib-head">
        <div className="stack tight">
          <h1>İçerik kütüphanesi</h1>
          <p className="muted">
            Programlarınızı, egzersizlerinizi ve ödev formlarınızı tek yerden hazırlayın,
            danışanlarınıza atayın.
          </p>
        </div>
        {isStaff && (
          <div className="menu-wrap">
            <button type="button" aria-expanded={menu} onClick={() => setMenu(!menu)}>
              + Yeni oluştur ▾
            </button>
            {menu && (
              <div className="menu" role="menu">
                {CREATE_MENU.map((c) => (
                  <button key={c.kind} type="button" role="menuitem" onClick={() => pick(c.kind)}>
                    {c.label}
                    <small>{c.hint}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {msg && <p className="error">{msg}</p>}
      {notice && <p className="ok">{notice}</p>}
      {wsId &&
        (creating === 'course' || creating === 'exercise') &&
        (creating === 'course' ? (
          <ProgramWizard workspaceId={wsId} onCancel={() => setCreating(null)} />
        ) : (
          <NewProgram workspaceId={wsId} kind={creating} onCancel={() => setCreating(null)} />
        ))}
      {wsId && creating === 'form' && (
        <NewForm workspaceId={wsId} onCancel={() => setCreating(null)} />
      )}
      {wsId && creating === 'import' && (
        <ImportInstrument
          workspaceId={wsId}
          startOpen
          defaultKind="exercise"
          onClose={() => setCreating(null)}
        />
      )}

      <div className="row wrap">
        <input
          className="search"
          aria-label="Kütüphanede ara"
          placeholder="Program, egzersiz ya da form ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {(Object.keys(FILTER_LABEL) as LibraryFilter[]).map((f) => (
          <button
            key={f}
            type="button"
            className={filter === f ? 'chip on' : 'chip'}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {FILTER_LABEL[f]} <span className="count">{counts[f]}</span>
          </button>
        ))}
      </div>

      {isPlatform && managing && (
        <ApproachManager
          approaches={approaches}
          onChanged={load}
          onClose={() => setManaging(false)}
        />
      )}

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'own'}
          className={tab === 'own' ? 'tab on' : 'tab'}
          onClick={() => setTab('own')}
        >
          {isPlatform ? 'Platform içerikleri' : 'Kliniğimin içerikleri'}
        </button>
        {!isPlatform && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'library'}
            className={tab === 'library' ? 'tab on' : 'tab'}
            onClick={() => setTab('library')}
          >
            Imustro kütüphanesi
          </button>
        )}
      </div>

      {byApproach && (activeApproaches.length > 0 || isPlatform) && (
        <div className="row wrap tight">
          <small className="muted">Yaklaşım:</small>
          <button
            type="button"
            className={!approach ? 'chip on' : 'chip'}
            aria-pressed={!approach}
            onClick={() => setApproach(null)}
          >
            Tümü
          </button>
          {activeApproaches.map((a) => (
            <button
              key={a.id}
              type="button"
              className={approach === a.id ? 'chip on' : 'chip'}
              aria-pressed={approach === a.id}
              onClick={() => setApproach(approach === a.id ? null : a.id)}
            >
              {a.name}
            </button>
          ))}
          {isPlatform && (
            <button type="button" className="link" onClick={() => setManaging(!managing)}>
              Yaklaşımları düzenle
            </button>
          )}
        </div>
      )}

      {items === null ? (
        <p className="muted">Yükleniyor…</p>
      ) : shown.length === 0 ? (
        <div className="card empty">
          {query || filter !== 'all' || ap ? (
            <p className="muted">Aramanıza uyan içerik yok.</p>
          ) : tab === 'own' ? (
            <p className="muted">
              Henüz içerik yok. "+ Yeni oluştur" ile başlayın ya da Imustro kütüphanesinden
              kopyalayın.
            </p>
          ) : (
            <p className="muted">Kütüphanede henüz içerik yok.</p>
          )}
        </div>
      ) : (
        (groups ?? [{ id: 'all', name: '', items: shown }]).map((g) => (
          <section key={g.id ?? 'diger'} className="stack tight">
            {g.name && <h2 className="group-title">{g.name}</h2>}
            <div className="lib-grid">
              {g.items.map((i) => (
                <LibraryCard
                  key={`${i.item_type}-${i.id}`}
                  item={i}
                  own={tab === 'own'}
                  canAssign={isStaff && !isPlatform}
                  approaches={byApproach ? approaches : []}
                  editApproaches={isPlatform && tab === 'own'}
                  onToggleApproach={(id, on) => void toggleApproach(i, id, on)}
                  onCopy={() => void copy(i)}
                  onAssign={() => setAssigning(i)}
                  onDelete={isStaff && tab === 'own' ? () => remove(i) : null}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {isStaff && tab === 'own' && wsId && (
        <div className="stack tight">
          <button
            type="button"
            className="link small"
            aria-expanded={showArchive}
            onClick={() => setShowArchive(!showArchive)}
          >
            {showArchive ? 'Arşivi gizle' : 'Arşivi göster'}
          </button>
          {showArchive && <ArchivedList workspaceId={wsId} what="library" onRestored={load} />}
        </div>
      )}

      {assigning?.published_version_id && wsId && (
        <AssignDialog
          workspaceId={wsId}
          title={assigning.name}
          target={
            assigning.item_type === 'form'
              ? { instrumentVersionId: assigning.published_version_id }
              : filterKey(assigning) === 'course'
                ? { enrollVersionId: assigning.published_version_id }
                : { programVersionId: assigning.published_version_id }
          }
          note={
            assigning.item_type === 'form'
              ? 'Hatırlatma ve paylaşım ayarı formdan gelir. Danışan izin verdiyseniz saatini kendisi değiştirebilir.'
              : filterKey(assigning) === 'course'
                ? 'Danışan programa başlar ve ilk hafta hemen açılır. Bir danışanın aynı anda tek bir programı olabilir.'
                : undefined
          }
          onClose={() => {
            setAssigning(null);
            void load();
          }}
        />
      )}
    </section>
  );
}

const TYPE_LABEL = { course: 'Haftalık program', exercise: 'Tek egzersiz', form: 'Form / ödev' };

function LibraryCard({
  item: i,
  own,
  canAssign,
  approaches,
  editApproaches,
  onToggleApproach,
  onCopy,
  onAssign,
  onDelete,
}: {
  item: LibraryItem;
  own: boolean;
  canAssign: boolean;
  approaches: Approach[];
  editApproaches: boolean;
  onToggleApproach: (approachId: string, on: boolean) => void;
  onCopy: () => void;
  onAssign: () => void;
  onDelete: (() => Promise<void>) | null;
}) {
  const [tagging, setTagging] = useState(false);
  const tags = approaches.filter((a) => (i.approaches ?? []).includes(a.id));
  // Haftalık programa kayıt açılır; egzersiz ve form atanır. Kütüphanedekiler de doğrudan kullanılabilir.
  const assignable = canAssign && !!i.published_version;
  return (
    <article className="lib-card">
      <div className="row wrap tight">
        <span className="tag">{TYPE_LABEL[filterKey(i)]}</span>
        {i.published_version && (
          <span className="pill ok-pill">Yayında · sürüm {i.published_version}</span>
        )}
        {own && i.draft_version && (
          <span className="pill draft-pill">Taslak · sürüm {i.draft_version}</span>
        )}
        {i.copied && <span className="pill">Kütüphaneden kopya</span>}
      </div>
      <h2>{i.name}</h2>
      {i.description && <p className="muted clamp">{i.description}</p>}
      <p className="muted small">{summaryLine(i, own)}</p>
      {(tags.length > 0 || editApproaches) && (
        <div className="row wrap tight">
          {tags.map((a) => (
            <span key={a.id} className="pill approach-pill">
              {a.name}
            </span>
          ))}
          {editApproaches && (
            <button
              type="button"
              className="link small"
              aria-expanded={tagging}
              onClick={() => setTagging(!tagging)}
            >
              {tags.length ? 'Yaklaşımları değiştir' : '+ Yaklaşım ekle'}
            </button>
          )}
        </div>
      )}
      {tagging && (
        <fieldset className="plain stack tight" aria-label="Terapi yaklaşımları">
          {approaches.map((a) => (
            <label key={a.id} className="check small">
              <input
                type="checkbox"
                checked={(i.approaches ?? []).includes(a.id)}
                onChange={(e) => onToggleApproach(a.id, e.target.checked)}
              />
              {a.name}
              {!a.active && <span className="muted"> (gizli)</span>}
            </label>
          ))}
        </fieldset>
      )}
      <div className="row tight">
        {own ? (
          <Link className="btn" to={editPath(i)}>
            Düzenle
          </Link>
        ) : (
          <>
            <Link className="btn secondary" to={editPath(i)}>
              İncele
            </Link>
            <button type="button" className="secondary" onClick={onCopy}>
              Kliniğime kopyala
            </button>
          </>
        )}
        {assignable && (
          <button type="button" className="secondary" onClick={onAssign}>
            {filterKey(i) === 'course' ? 'Programa kaydet' : 'Danışana ata'}
          </button>
        )}
        {onDelete && <ConfirmButton label="Sil" onConfirm={onDelete} />}
      </div>
    </article>
  );
}

function NewForm({ workspaceId, onCancel }: { workspaceId: string; onCancel: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    const n = name.trim();
    if (!n) return setError('Forma bir ad verin.');
    setBusy(true);
    try {
      const { id, versionId } = await createInstrument(workspaceId, {
        name: n,
        description: '',
        purpose: 'exercise',
        exercise_settings: { reminder: DEFAULT_REMINDER, shareWithExpert: true },
      });
      await supabase
        .from('instrument_versions')
        .update({ definition: emptyForm() })
        .eq('id', versionId);
      navigate(`/kutuphane/form/${id}`);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Oluşturulamadı');
    }
  }

  return (
    <fieldset className="card stack">
      <legend>Yeni form / ödev</legend>
      <label>
        Ad (danışan bu adı görür)
        <input
          value={name}
          maxLength={200}
          placeholder="Örn. Duygu günlüğü"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void create()}>
          Oluştur ve alanları düzenle
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Vazgeç
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </fieldset>
  );
}

function NewProgram({
  workspaceId,
  kind,
  onCancel,
}: {
  workspaceId: string;
  kind: ProgramRow['kind'];
  onCancel: () => void;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    const n = name.trim();
    if (!n) return setError('Programa bir ad verin.');
    setBusy(true);
    try {
      const { programId, versionId } = await createProgram(
        workspaceId,
        n,
        kind,
        description.trim(),
      );
      // Tek egzersiz: tek bölüm, tek hafta; kullanıcı yalnız ekranları görür.
      const { error: e } = await supabase.rpc('build_program_skeleton', {
        p_version_id: versionId,
        p_modules: [{ title: 'Ekranlar', weeks: 1 }],
        p_day_offsets: [],
      });
      if (e) throw new Error(e.message);
      navigate(`/kutuphane/${programId}`);
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }

  return (
    <fieldset className="card stack">
      <legend>Yeni {KIND_LABEL[kind].toLocaleLowerCase('tr')}</legend>
      <label>
        Ad
        <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Kısa açıklama (isteğe bağlı)
        <input
          value={description}
          maxLength={2000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void create()}>
          Oluştur ve içerik ekle
        </button>
        <button type="button" className="link" onClick={onCancel}>
          Vazgeç
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </fieldset>
  );
}

/** Platform: terapi yaklaşımı listesini yönetir (ekle, adlandır, sırala, gizle). */
function ApproachManager({
  approaches,
  onChanged,
  onClose,
}: {
  approaches: Approach[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = [...approaches].sort((a, b) => a.position - b.position);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error: e } = await p;
    setError(
      e ? (e.message.includes('duplicate') ? 'Bu adla bir yaklaşım zaten var.' : e.message) : null,
    );
    await onChanged();
  }

  async function swap(i: number, d: -1 | 1) {
    const a = list[i];
    const b = list[i + d];
    if (!a || !b) return;
    await run(
      Promise.all([
        supabase.from('therapy_approaches').update({ position: b.position }).eq('id', a.id),
        supabase
          .from('therapy_approaches')
          .update({ position: a.position === b.position ? a.position + d : a.position })
          .eq('id', b.id),
      ]).then((r) => r.find((x) => x.error) ?? { error: null }),
    );
  }

  return (
    <fieldset className="card stack">
      <legend>Terapi yaklaşımları (Imustro kütüphanesi)</legend>
      <p className="muted small">
        Klinikler kütüphanede bu yaklaşımlara göre süzer ve içerikleri bu başlıklar altında görür.
        Gizlenen yaklaşım kliniklere gösterilmez; etiketleri silinmez.
      </p>
      {list.map((a, i) => (
        <div key={a.id} className="row wrap tight">
          <input
            className="grow"
            aria-label="Yaklaşım adı"
            defaultValue={a.name}
            maxLength={80}
            onBlur={(e) =>
              e.target.value.trim() &&
              e.target.value.trim() !== a.name &&
              void run(
                supabase
                  .from('therapy_approaches')
                  .update({ name: e.target.value.trim() })
                  .eq('id', a.id),
              )
            }
          />
          <button
            type="button"
            className="link"
            disabled={i === 0}
            onClick={() => void swap(i, -1)}
            aria-label="Yukarı"
          >
            ↑
          </button>
          <button
            type="button"
            className="link"
            disabled={i === list.length - 1}
            onClick={() => void swap(i, 1)}
            aria-label="Aşağı"
          >
            ↓
          </button>
          <label className="check small">
            <input
              type="checkbox"
              checked={a.active}
              onChange={(e) =>
                void run(
                  supabase
                    .from('therapy_approaches')
                    .update({ active: e.target.checked })
                    .eq('id', a.id),
                )
              }
            />
            Görünür
          </label>
        </div>
      ))}
      <div className="row wrap tight">
        <input
          className="grow"
          placeholder="Yeni yaklaşım, ör. EMDR"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="button"
          disabled={!name.trim()}
          onClick={() => {
            const n = name.trim();
            setName('');
            void run(
              supabase.from('therapy_approaches').insert({
                name: n,
                position: (list[list.length - 1]?.position ?? 0) + 1,
              }),
            );
          }}
        >
          Ekle
        </button>
        <button type="button" className="link" onClick={onClose}>
          Kapat
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}
