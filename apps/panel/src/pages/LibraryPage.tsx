import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface ProgramRow {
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

const KIND_LABEL = { course: 'Haftalık program', exercise: 'Tek egzersiz' } as const;
const COLUMNS =
  'id, workspace_id, code, name, description, kind, visibility, source_version_id, program_versions!program_versions_program_id_fkey(id, version, status, published_at)';

const publishedOf = (p: ProgramRow) => p.program_versions.find((v) => v.status === 'published');
const latestOf = (p: ProgramRow) =>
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
      .select(COLUMNS)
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
        düzenlenebilir bir taslak gelir. Sayfa düzenleyicisi bir sonraki adımda eklenecek.
      </p>
      {msg && <p className="error">{msg}</p>}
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

interface Tree {
  modules: {
    id: string;
    position: number;
    title: string;
    weeks: {
      id: string;
      position: number;
      title: string;
      pages: { id: string; position: number; title: string; required: boolean }[];
    }[];
  }[];
}

const byPos = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

/** Program ayrıntısı: modül → hafta → sayfa ağacı (salt okunur özet). */
export function ProgramDetailPage() {
  const { id } = useParams();
  const [program, setProgram] = useState<ProgramRow | null>(null);
  const [tree, setTree] = useState<Tree | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const { data, error: e } = await supabase
        .from('programs')
        .select(COLUMNS)
        .eq('id', id)
        .single();
      if (e) return setError(e.message);
      const p = data as ProgramRow;
      setProgram(p);
      const v = publishedOf(p) ?? latestOf(p);
      if (!v) return;
      // Tek sorguda bütün ağaç: modüller, haftalar, sayfa başlıkları (blok içerikleri gelmez).
      const { data: mods, error: e2 } = await supabase
        .from('modules')
        .select(
          'id, position, title, weeks(id, position, title, pages(id, position, title, required))',
        )
        .eq('program_version_id', v.id);
      if (e2) return setError(e2.message);
      setTree({ modules: (mods ?? []) as Tree['modules'] });
    })();
  }, [id]);

  if (!program) return <p className="muted">{error ?? 'Yükleniyor…'}</p>;
  const shownVersion = publishedOf(program) ?? latestOf(program);
  const weekCount = tree?.modules.reduce((n, m) => n + m.weeks.length, 0) ?? 0;
  const pageCount =
    tree?.modules.reduce((n, m) => n + m.weeks.reduce((k, w) => k + w.pages.length, 0), 0) ?? 0;

  return (
    <section className="stack">
      <p>
        <Link to="/kutuphane">← İçerik kütüphanesi</Link>
      </p>
      <h1>{program.name}</h1>
      <p className="muted">
        {KIND_LABEL[program.kind]} · sürüm {shownVersion?.version ?? '—'} (
        {shownVersion?.status === 'published'
          ? `yayında, ${fmtDate(shownVersion.published_at)}`
          : 'taslak'}
        ) · {tree?.modules.length ?? 0} modül, {weekCount} hafta, {pageCount} sayfa
      </p>
      {program.description && <p>{program.description}</p>}
      {error && <p className="error">{error}</p>}
      {[...(tree?.modules ?? [])].sort(byPos).map((m) => (
        <fieldset className="card stack" key={m.id}>
          <legend>
            Modül {m.position}: {m.title}
          </legend>
          {[...m.weeks].sort(byPos).map((w) => (
            <details key={w.id}>
              <summary>
                <strong>
                  Hafta {w.position}: {w.title}
                </strong>{' '}
                <small className="muted">({w.pages.length} sayfa)</small>
              </summary>
              <ol className="stack">
                {[...w.pages].sort(byPos).map((pg) => (
                  <li key={pg.id}>
                    {pg.title}
                    {!pg.required && <small className="muted"> · isteğe bağlı</small>}
                  </li>
                ))}
              </ol>
            </details>
          ))}
        </fieldset>
      ))}
    </section>
  );
}
