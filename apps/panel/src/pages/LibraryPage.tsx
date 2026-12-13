import { slugCode } from '@imustro/shared';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';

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

/** İçerik kütüphanesi: kliniğin programları + Imustro kütüphanesinden kopyalama. */
export function LibraryPage() {
  const { current } = useAuth();
  const wsId = current?.id ?? null;
  const isPlatform = current?.kind === 'platform';
  const [own, setOwn] = useState<ProgramRow[]>([]);
  const [library, setLibrary] = useState<ProgramRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    if (!wsId) return;
    const { data, error } = await supabase
      .from('programs')
      .select(PROGRAM_COLUMNS)
      .or(`workspace_id.eq.${wsId},visibility.eq.library`)
      .order('name');
    if (error) return setMsg(error.message);
    const rows = (data ?? []) as ProgramRow[];
    setOwn(rows.filter((r) => r.workspace_id === wsId));
    setLibrary(rows.filter((r) => r.workspace_id !== wsId && publishedOf(r)));
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copy(p: ProgramRow) {
    const v = publishedOf(p);
    if (!v || !wsId) return;
    const { data, error } = await supabase.rpc('copy_program_to_workspace', {
      p_source_version_id: v.id,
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

  return (
    <section className="stack">
      <h1>İçerik kütüphanesi</h1>
      <p className="muted">
        Programlar haftalara, günlere ve sayfalara bölünür; sayfalar metin, görsel, video, ses ve
        ölçek bloklarından oluşur. Kütüphaneden bir programı kopyaladığınızda kliniğinize özel,
        düzenlenebilir bir taslak gelir; dilerseniz sıfırdan yeni program da oluşturabilirsiniz.
      </p>
      {msg && <p className="error">{msg}</p>}
      {wsId && <NewProgram workspaceId={wsId} />}
      <fieldset className="card stack">
        <legend>{isPlatform ? 'Platform programları' : 'Kliniğin programları'}</legend>
        {own.length === 0 ? (
          <p className="muted">Henüz program yok. Kütüphaneden kopyalayarak başlayabilirsiniz.</p>
        ) : (
          <ProgramTable
            rows={own}
            action={(p) => <Link to={`/kutuphane/${p.id}`}>Aç</Link>}
            showFlag={isPlatform}
          />
        )}
      </fieldset>
      {!isPlatform && (
        <fieldset className="card stack">
          <legend>Imustro kütüphanesi</legend>
          {library.length === 0 ? (
            <p className="muted">Kütüphanede henüz program yok.</p>
          ) : (
            <ProgramTable
              rows={library}
              showFlag={false}
              action={(p) => (
                <span className="row">
                  <Link to={`/kutuphane/${p.id}`}>İncele</Link>
                  <button type="button" className="link" onClick={() => void copy(p)}>
                    Kliniğime kopyala
                  </button>
                </span>
              )}
            />
          )}
        </fieldset>
      )}
    </section>
  );
}

function ProgramTable({
  rows,
  action,
  showFlag,
}: {
  rows: ProgramRow[];
  action: (p: ProgramRow) => ReactNode;
  showFlag: boolean;
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Program</th>
          <th>Tür</th>
          <th>Durum</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const pub = publishedOf(p);
          const last = latestOf(p);
          return (
            <tr key={p.id}>
              <td>
                <strong>{p.name}</strong>
                {showFlag && p.visibility === 'library' && <small> · kütüphanede</small>}
                {p.source_version_id && <small className="muted"> · kütüphaneden kopya</small>}
                <br />
                <small className="muted">{p.description}</small>
              </td>
              <td>{KIND_LABEL[p.kind]}</td>
              <td>
                {pub ? `Yayında: s${pub.version}` : 'Yayında değil'}
                {last && last.status === 'draft' && (
                  <small className="muted"> · taslak s{last.version}</small>
                )}
              </td>
              <td>{action(p)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function NewProgram({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<ProgramRow['kind']>('course');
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

  if (!open)
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Yeni program
        </button>
      </div>
    );
  return (
    <fieldset className="card stack">
      <legend>Yeni program</legend>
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
      <label>
        Tür
        <select value={kind} onChange={(e) => setKind(e.target.value as ProgramRow['kind'])}>
          <option value="course">{KIND_LABEL.course} (haftalar seansla açılır)</option>
          <option value="exercise">{KIND_LABEL.exercise} (danışana doğrudan atanır)</option>
        </select>
      </label>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void create()}>
          Oluştur ve içerik ekle
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Vazgeç
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </fieldset>
  );
}
