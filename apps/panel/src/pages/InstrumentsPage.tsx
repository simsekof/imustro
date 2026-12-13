import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ArchivedList } from '../components/ArchivedList';
import { ConfirmButton } from '../components/ConfirmButton';
import { deleteLibraryItem, deleteMessage } from '../lib/deleteItem';
import { createInstrument } from '../lib/instrumentApi';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';
import { ImportInstrument } from './InstrumentImport';

interface VersionRow {
  id: string;
  version: number;
  status: 'draft' | 'published' | 'archived';
  published_at: string | null;
}
export interface InstrumentRow {
  id: string;
  workspace_id: string;
  code: string;
  name: string;
  description: string;
  visibility: 'private' | 'library';
  copyable: boolean;
  license_note: string;
  instrument_versions: VersionRow[];
}

export const INSTRUMENT_COLUMNS =
  'id, workspace_id, code, name, description, visibility, copyable, license_note, instrument_versions!instrument_versions_instrument_id_fkey(id, version, status, published_at)';

export const publishedOf = (i: InstrumentRow) =>
  i.instrument_versions.find((v) => v.status === 'published');
export const draftOf = (i: InstrumentRow) =>
  i.instrument_versions
    .filter((v) => v.status === 'draft')
    .sort((a, b) => b.version - a.version)[0];

/** Ölçme araçları: kliniğin kendi ölçekleri + Imustro kütüphanesi. */
export function InstrumentsPage() {
  const { current } = useAuth();
  const wsId = current?.id ?? null;
  const isPlatform = current?.kind === 'platform';
  const [own, setOwn] = useState<InstrumentRow[]>([]);
  const [library, setLibrary] = useState<InstrumentRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showArchive, setShowArchive] = useState(false);

  const load = useCallback(async () => {
    if (!wsId) return;
    // Tek sorgu: bu kliniğin ölçekleri ve kütüphane (RLS zaten yalnız bunları döndürür).
    const { data, error: e } = await supabase
      .from('instruments')
      .select(INSTRUMENT_COLUMNS)
      .eq('purpose', 'assessment')
      .is('archived_at', null)
      .or(`workspace_id.eq.${wsId},visibility.eq.library`)
      .order('name');
    if (e) return setError(e.message);
    const rows = (data ?? []) as InstrumentRow[];
    setOwn(rows.filter((r) => r.workspace_id === wsId));
    setLibrary(rows.filter((r) => r.workspace_id !== wsId && publishedOf(r)));
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(r: InstrumentRow) {
    setError(null);
    setNotice(null);
    try {
      setNotice(deleteMessage(r.name, await deleteLibraryItem('instrument', r.id)));
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="stack">
      <h1>Ölçme araçları</h1>
      <p className="muted">
        Ölçekleri danışanlarınıza atayıp puanlarını ve gelişimlerini izleyebilirsiniz. Yayınlanan
        sürüm değişmez; düzenlemek yeni sürüm açar, eski yanıtlar kendi sürümüyle okunmaya devam
        eder.
      </p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="ok">{notice}</p>}
      {wsId && (
        <div className="row">
          <NewInstrument workspaceId={wsId} />
          <ImportInstrument workspaceId={wsId} />
        </div>
      )}
      <fieldset className="card stack">
        <legend>{isPlatform ? 'Platform ölçekleri' : 'Kliniğin ölçekleri'}</legend>
        {own.length === 0 ? (
          <p className="muted">Henüz ölçek yok. Yeni oluşturun ya da kütüphaneden kopyalayın.</p>
        ) : (
          <InstrumentTable rows={own} showLibraryFlag={isPlatform} onDelete={remove} />
        )}
        {wsId && (
          <>
            <button
              type="button"
              className="link small"
              aria-expanded={showArchive}
              onClick={() => setShowArchive(!showArchive)}
            >
              {showArchive ? 'Arşivi gizle' : 'Arşivi göster'}
            </button>
            {showArchive && <ArchivedList workspaceId={wsId} what="scales" onRestored={load} />}
          </>
        )}
      </fieldset>
      {!isPlatform && wsId && (
        <fieldset className="card stack">
          <legend>Imustro kütüphanesi</legend>
          {library.length === 0 ? (
            <p className="muted">Kütüphanede henüz ölçek yok.</p>
          ) : (
            <LibraryTable rows={library} workspaceId={wsId} />
          )}
        </fieldset>
      )}
    </section>
  );
}

function StatusCell({ row }: { row: InstrumentRow }) {
  const pub = publishedOf(row);
  const draft = draftOf(row);
  return (
    <>
      {pub ? `Yayında: s${pub.version}` : 'Yayında değil'}
      {draft && <small className="muted"> · taslak s{draft.version}</small>}
    </>
  );
}

function InstrumentTable({
  rows,
  showLibraryFlag,
  onDelete,
}: {
  rows: InstrumentRow[];
  showLibraryFlag: boolean;
  onDelete: (r: InstrumentRow) => Promise<void>;
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Ölçek</th>
          <th>Durum</th>
          <th>Son yayın</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <strong>{r.name}</strong>
              {showLibraryFlag && r.visibility === 'library' && <small> · kütüphanede</small>}
              <br />
              <small className="muted">{r.description}</small>
            </td>
            <td>
              <StatusCell row={r} />
            </td>
            <td>{fmtDate(publishedOf(r)?.published_at)}</td>
            <td className="row tight">
              <Link to={`/olcekler/${r.id}`}>Aç</Link>
              <ConfirmButton label="Sil" onConfirm={() => onDelete(r)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LibraryTable({ rows, workspaceId }: { rows: InstrumentRow[]; workspaceId: string }) {
  const navigate = useNavigate();
  const [msg, setMsg] = useState<string | null>(null);

  async function copy(r: InstrumentRow) {
    const pub = publishedOf(r);
    if (!pub) return;
    const { data, error } = await supabase.rpc('copy_instrument_to_workspace', {
      p_source_version_id: pub.id,
      p_target_workspace_id: workspaceId,
    });
    if (error) return setMsg(error.message);
    const { data: v } = await supabase
      .from('instrument_versions')
      .select('instrument_id')
      .eq('id', data as string)
      .single();
    if (v) navigate(`/olcekler/${v.instrument_id}`);
  }

  return (
    <>
      {msg && <p className="error">{msg}</p>}
      <table className="table">
        <thead>
          <tr>
            <th>Ölçek</th>
            <th>Kullanım</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <strong>{r.name}</strong>
                <br />
                <small className="muted">{r.description}</small>
                {r.license_note && (
                  <>
                    <br />
                    <small className="muted">Lisans: {r.license_note}</small>
                  </>
                )}
              </td>
              <td>
                {r.copyable
                  ? 'Olduğu gibi atanabilir ya da kopyalanıp uyarlanabilir'
                  : 'Lisanslı: olduğu gibi atanır'}
              </td>
              <td className="row">
                <Link to={`/olcekler/${r.id}`}>İncele</Link>
                {r.copyable && (
                  <button type="button" className="link" onClick={() => void copy(r)}>
                    Kopyala ve uyarla
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function NewInstrument({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    const n = name.trim();
    if (!n) return setError('Ölçeğe bir ad verin.');
    setBusy(true);
    try {
      const { id } = await createInstrument(workspaceId, {
        name: n,
        description: description.trim(),
      });
      navigate(`/olcekler/${id}`);
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }

  if (!open)
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Yeni ölçek
        </button>
      </div>
    );
  return (
    <fieldset className="card stack">
      <legend>Yeni ölçek</legend>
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
          Oluştur ve soruları ekle
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Vazgeç
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </fieldset>
  );
}
