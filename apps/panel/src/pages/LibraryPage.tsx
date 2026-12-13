import { slugCode } from '@imustro/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AssignDialog } from '../components/AssignDialog';
import { DEFAULT_REMINDER, emptyForm } from '../lib/exerciseForm';
import { createInstrument } from '../lib/instrumentApi';
import {
  countsByFilter,
  editPath,
  FILTER_LABEL,
  filterItems,
  filterKey,
  type LibraryFilter,
  type LibraryItem,
  type LibraryTab,
  summaryLine,
} from '../lib/library';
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
  program_versions: { id: string; version: number; status: string; published_at: string | null }[];
}

export const KIND_LABEL = { course: 'Haftalık program', exercise: 'Tek egzersiz' } as const;
export const PROGRAM_COLUMNS =
  'id, workspace_id, code, name, description, kind, visibility, source_version_id, program_versions!program_versions_program_id_fkey(id, version, status, published_at)';

export const publishedOf = (p: ProgramRow) =>
  p.program_versions.find((v) => v.status === 'published');
export const latestOf = (p: ProgramRow) =>
  [...p.program_versions].sort((a, b) => b.version - a.version)[0];

type CreateKind = 'course' | 'exercise' | 'form' | 'import';

const CREATE_MENU: { kind: CreateKind; label: string; hint: string }[] = [
  { kind: 'course', label: 'Haftalık program', hint: 'haftalar seansla açılır' },
  { kind: 'exercise', label: 'Tek egzersiz', hint: 'sayfalardan oluşur, danışana doğrudan atanır' },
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
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!wsId) return;
    const { data, error } = await supabase.rpc('library_overview', { p_workspace_id: wsId });
    if (error) return setMsg(error.message);
    setItems((data ?? []) as LibraryItem[]);
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(
    () => filterItems(items ?? [], { workspaceId: wsId ?? '', tab, query, filter }),
    [items, wsId, tab, query, filter],
  );
  const counts = useMemo(
    () => countsByFilter(items ?? [], { workspaceId: wsId ?? '', tab, query }),
    [items, wsId, tab, query],
  );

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

  function pick(kind: CreateKind) {
    setMenu(false);
    setCreating(kind);
  }

  return (
    <section className="stack">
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
      {wsId && (creating === 'course' || creating === 'exercise') && (
        <NewProgram workspaceId={wsId} kind={creating} onCancel={() => setCreating(null)} />
      )}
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

      {items === null ? (
        <p className="muted">Yükleniyor…</p>
      ) : shown.length === 0 ? (
        <div className="card empty">
          {query || filter !== 'all' ? (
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
        <div className="lib-grid">
          {shown.map((i) => (
            <LibraryCard
              key={`${i.item_type}-${i.id}`}
              item={i}
              own={tab === 'own'}
              canAssign={isStaff && !isPlatform}
              onCopy={() => void copy(i)}
              onAssign={() => setAssigning(i)}
            />
          ))}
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
  onCopy,
  onAssign,
}: {
  item: LibraryItem;
  own: boolean;
  canAssign: boolean;
  onCopy: () => void;
  onAssign: () => void;
}) {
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
    let code = slugCode(n);
    for (let k = 2; k < 20; k++) {
      const { data, error: e } = await supabase
        .from('programs')
        .insert({ workspace_id: workspaceId, code, name: n, description: description.trim(), kind })
        .select('id')
        .single();
      if (data) {
        // İlk sürüm (taslak) açılır; düzenleyici doğrudan onu gösterir.
        const { error: e2 } = await supabase.rpc('new_program_draft', { p_program_id: data.id });
        setBusy(false);
        if (e2) return setError(e2.message);
        return navigate(`/kutuphane/${data.id}`);
      }
      if (e?.code !== '23505') {
        setBusy(false);
        return setError(e?.message ?? 'Oluşturulamadı');
      }
      code = `${slugCode(n).slice(0, 58)}_${k}`;
    }
    setBusy(false);
    setError('Oluşturulamadı');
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
