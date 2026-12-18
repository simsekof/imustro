import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmButton } from '../components/ConfirmButton';
import { ProgramSettings } from '../components/ProgramSettings';
import {
  blockProblem,
  byPos,
  type ModuleRow,
  nextPosition,
  TREE_SELECT,
  uniqueCode,
} from '../lib/contentTree';
import { fmtDate } from '../lib/labels';
import { flattenWeeks, progress, weekState, weekSummary } from '../lib/programView';
import { supabase } from '../lib/supabase';
import { KIND_LABEL, latestOf, PROGRAM_COLUMNS, type ProgramRow, publishedOf } from './LibraryPage';

type Msg = { kind: 'ok' | 'error'; text: string } | null;

/** Program ve gösterilen sürümün yapısı: yol haritası ve hafta ekranı ortak kullanır. */
export function useProgramTree(programId: string | undefined) {
  const { current, roles } = useAuth();
  const [program, setProgram] = useState<ProgramRow | null>(null);
  const [mods, setMods] = useState<ModuleRow[]>([]);
  const [blockTypes, setBlockTypes] = useState<Map<string, string[]>>(new Map());
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  const canEdit =
    !!program && program.workspace_id === current?.id && roles.some((r) => r !== 'client');
  const draft = program?.program_versions.find((v) => v.status === 'draft' && canEdit);
  const shown = program ? (draft ?? publishedOf(program) ?? latestOf(program)) : undefined;
  const shownId = shown?.id;

  const load = useCallback(async () => {
    if (!programId) return;
    const { data, error } = await supabase
      .from('programs')
      .select(PROGRAM_COLUMNS)
      .eq('id', programId)
      .single();
    if (error) return setMsg({ kind: 'error', text: error.message });
    setProgram(data as ProgramRow);
  }, [programId]);

  const loadTree = useCallback(async () => {
    if (!shownId) return;
    // Yapı tek sorguda; bloklardan yalnız sayfa ve tür (içerik taşınmaz).
    const [t, b] = await Promise.all([
      supabase.from('modules').select(TREE_SELECT).eq('program_version_id', shownId),
      supabase.from('blocks').select('page_id, type').eq('program_version_id', shownId),
    ]);
    if (t.error) return setMsg({ kind: 'error', text: t.error.message });
    setMods(((t.data ?? []) as ModuleRow[]).sort(byPos));
    const m = new Map<string, string[]>();
    for (const r of (b.data ?? []) as { page_id: string; type: string }[])
      m.set(r.page_id, [...(m.get(r.page_id) ?? []), r.type]);
    setBlockTypes(m);
  }, [shownId]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: 'error', text: error.message });
    else if (ok) setMsg({ kind: 'ok', text: ok });
    await loadTree();
    return !error;
  };

  const counts = new Map([...blockTypes].map(([k, v]) => [k, v.length]));
  return {
    program,
    mods,
    blockTypes,
    counts,
    msg,
    setMsg,
    busy,
    setBusy,
    canEdit,
    draft,
    shown,
    editing: !!draft,
    load,
    loadTree,
    run,
  };
}

/**
 * Programın yol haritası: bölümler ve haftalar soldan sağa, danışanın açacağı
 * sırayla. Bir haftaya tıklamak o haftanın günlerini ve ekranlarını açar.
 * Düzenleme yalnız TASLAK sürümde; yayındaki sürüm değişmez.
 */
export function ProgramDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const t = useProgramTree(id);
  const { program, mods, counts, msg, setMsg, busy, setBusy, draft, editing, run } = t;
  const [problems, setProblems] = useState<string[]>([]);

  // Tek egzersiz: hafta kavramı gösterilmez, doğrudan ekranlara gidilir.
  const firstWeek = flattenWeeks(mods)[0]?.week.id;
  useEffect(() => {
    if (program?.kind === 'exercise' && firstWeek)
      navigate(`/kutuphane/${program.id}/hafta/${firstWeek}`, { replace: true });
  }, [program, firstWeek, navigate]);

  async function openDraft() {
    if (!program) return;
    setBusy(true);
    const { error } = await supabase.rpc('new_program_draft', { p_program_id: program.id });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: error.message });
    await t.load();
  }

  if (!program) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;
  const flat = flattenWeeks(mods);
  const pr = progress(mods, counts);

  return (
    <section className="stack roadmap wide">
      <div className="lib-head">
        <div className="stack tight">
          <Link to="/kutuphane">← İçerik kütüphanesi</Link>
          <h1>{program.name}</h1>
          <p className="muted">
            {KIND_LABEL[program.kind]} · sürüm {t.shown?.version ?? '—'} (
            {t.shown?.status === 'published'
              ? `yayında, ${fmtDate(t.shown.published_at)}`
              : 'taslak; değişiklikler otomatik kaydediliyor'}
            )
          </p>
        </div>
        {editing && draft && (
          <div className="row wrap">
            {flat[0] && (
              <Link
                className="btn secondary"
                to={`/kutuphane/${program.id}/hafta/${flat[0].week.id}`}
              >
                Danışan gözüyle önizle
              </Link>
            )}
            <button type="button" disabled={busy} onClick={() => void publish()}>
              Yayınla
            </button>
          </div>
        )}
      </div>
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}

      {t.canEdit && !draft && (
        <div className="card row wrap">
          <button type="button" disabled={busy} onClick={() => void openDraft()}>
            Düzenlemek için yeni sürüm aç
          </button>
          <span className="muted">
            Yayındaki sürüm değişmez. Danışanlar kendi sürümünde kalır, yeni kayıtlar yeni sürümle
            başlar.
          </span>
        </div>
      )}

      {editing && (
        <ol className="steps" aria-label="Adımlar">
          <li className="step done">
            <span className="step-dot">✓</span>
            <span>
              <strong>1. Yapıyı kur</strong>
              <small>
                {pr.weeks} hafta{mods.length > 1 ? `, ${mods.length} bölüm` : ''} hazır
              </small>
            </span>
          </li>
          <li className={pr.empty ? 'step now' : 'step done'}>
            <span className="step-dot">{pr.empty ? '2' : '✓'}</span>
            <span>
              <strong>2. Haftaları doldur</strong>
              <small>
                {pr.weeks} haftanın {pr.done}'i tamam{pr.empty ? ` · ${pr.empty} hafta eksik` : ''}
              </small>
            </span>
          </li>
          <li className={pr.empty ? 'step' : 'step now'}>
            <span className="step-dot">3</span>
            <span>
              <strong>3. Kontrol et ve yayınla</strong>
              <small>Eksikler burada listelenir</small>
            </span>
          </li>
        </ol>
      )}

      {problems.length > 0 && (
        <div className="card stack">
          <strong>Yayınlamadan önce tamamlanması gerekenler:</strong>
          <ul className="issues">
            {problems.slice(0, 20).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {t.shown && (
        <ProgramSettings
          key={t.shown.id}
          version={t.shown}
          kind="course"
          editing={editing}
          workspaceId={program.workspace_id}
          onSaved={t.load}
        />
      )}

      <div className="card stack">
        <div className="row wrap between">
          <h2>Danışanın yolu</h2>
          <small className="muted">
            Soldan sağa: danışan haftaları bu sırayla açar. Bir haftaya tıklayıp içini doldurun.
          </small>
        </div>
        <div className="path">
          {mods.map((m, mi) => (
            <ModuleLane
              key={m.id}
              mod={m}
              index={mi}
              total={mods.length}
              flat={flat}
              counts={counts}
              programId={program.id}
              editing={editing}
              versionId={draft?.id}
              run={run}
            />
          ))}
        </div>
        {editing && draft && (
          <div className="row wrap">
            <button
              type="button"
              className="dashed"
              onClick={() =>
                void run(() =>
                  supabase.from('modules').insert({
                    program_version_id: draft.id,
                    position: nextPosition(mods),
                    code: uniqueCode(
                      `Bölüm ${mods.length + 1}`,
                      mods.map((x) => x.code),
                    ),
                    title: `Bölüm ${mods.length + 1}`,
                  }),
                )
              }
            >
              + Yeni bölüm
            </button>
          </div>
        )}
      </div>

      <div className="card stack branch-teaser">
        <div className="row wrap">
          <h2>Yol ayrımı ve kollar</h2>
          <span className="pill soon-pill">SONRAKİ AŞAMA</span>
        </div>
        <p className="muted">
          Bir haftanın sonuna “yol ayrımı” konacak: danışanın ölçek puanı ya da uzmanın kararı hangi
          kolun açılacağını seçecek. Kollar kendi haftalarını taşıyıp ana yola dönecek.
        </p>
      </div>

      <div className="glossary">
        <div>
          <strong>Bölüm</strong>
          <small>Birkaç haftayı toplayan başlık. İsteğe bağlı.</small>
        </div>
        <div>
          <strong>Hafta</strong>
          <small>Uzmanla seans yapılınca açılır.</small>
        </div>
        <div>
          <strong>Gün</strong>
          <small>Seanstan kaç gün sonra açılacağı. İsteğe bağlı.</small>
        </div>
        <div>
          <strong>Ekran</strong>
          <small>Danışanın telefonda gördüğü tek sayfa.</small>
        </div>
      </div>
    </section>
  );

  async function publish() {
    if (!draft || !program) return;
    setBusy(true);
    setMsg(null);
    // Blok içerikleri yalnız yayın anında, denetim için okunur.
    const { data } = await supabase
      .from('blocks')
      .select('page_id, type, props')
      .eq('program_version_id', draft.id);
    const rows = (data ?? []) as { page_id: string; type: string; props: unknown }[];
    const where = new Map<string, string>();
    for (const f of flat)
      for (const p of f.week.pages) where.set(p.id, `Hafta ${f.number} › “${p.title}”`);
    const list: string[] = [];
    if (flat.every((f) => f.week.pages.length === 0)) list.push('Programda hiç ekran yok.');
    for (const f of flat) {
      if (f.week.pages.length === 0) list.push(`Hafta ${f.number} boş: en az bir ekran ekleyin.`);
      for (const p of f.week.pages)
        if ((counts.get(p.id) ?? 0) === 0)
          list.push(`Hafta ${f.number} › “${p.title}” ekranı boş: içerik ekleyin.`);
    }
    for (const r of rows) {
      const e = blockProblem(r.type, r.props);
      if (e) list.push(`${where.get(r.page_id) ?? '?'}: ${e}`);
    }
    // Bağlanan form/ölçek/egzersiz taslaktaysa danışan göremez: önce yayınlanmalı.
    const insIds = rows
      .filter((r) => r.type === 'assessment' || r.type === 'exercise')
      .map((r) => String((r.props as { instrumentVersionId?: string }).instrumentVersionId ?? ''))
      .filter(Boolean);
    const prgIds = rows
      .filter((r) => r.type === 'practice')
      .map((r) => String((r.props as { programVersionId?: string }).programVersionId ?? ''))
      .filter(Boolean);
    const [iv, pv] = await Promise.all([
      insIds.length
        ? supabase
            .from('instrument_versions')
            .select('id, status, instruments!instrument_versions_instrument_id_fkey(name)')
            .in('id', insIds)
        : Promise.resolve({ data: [] }),
      prgIds.length
        ? supabase
            .from('program_versions')
            .select('id, status, programs!program_versions_program_id_fkey(name)')
            .in('id', prgIds)
        : Promise.resolve({ data: [] }),
    ]);
    for (const v of [...(iv.data ?? []), ...(pv.data ?? [])] as unknown as {
      status: string;
      instruments?: { name: string };
      programs?: { name: string };
    }[])
      if (v.status === 'draft')
        list.push(
          `“${v.instruments?.name ?? v.programs?.name}” henüz taslak: önce onu yayınlayın.`,
        );
    setProblems(list);
    if (list.length) {
      setBusy(false);
      return setMsg({ kind: 'error', text: `Yayınlamak için ${list.length} eksik var (aşağıda).` });
    }
    const { error } = await supabase.rpc('publish_program_version', { p_version_id: draft.id });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Yayınlanamadı: ${error.message}` });
    setMsg({
      kind: 'ok',
      text: `Sürüm ${draft.version} yayınlandı. Yeni kayıtlar bu sürümle başlar; süren danışanlar kendi sürümünde kalır.`,
    });
    await t.load();
  }
}

function ModuleLane({
  mod,
  index,
  total,
  flat,
  counts,
  programId,
  editing,
  versionId,
  run,
}: {
  versionId: string | undefined;
  mod: ModuleRow;
  index: number;
  total: number;
  flat: ReturnType<typeof flattenWeeks>;
  counts: Map<string, number>;
  programId: string;
  editing: boolean;
  run: (fn: () => PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>;
}) {
  const weeks = flat.filter((f) => f.module.id === mod.id);
  const tone = `lane-${index % 4}`;
  return (
    <div className="lane">
      <div className={`lane-head ${tone}`}>
        {editing ? (
          <input
            className="lane-title"
            defaultValue={mod.title}
            maxLength={200}
            aria-label="Bölümün adı"
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== mod.title)
                void run(() => supabase.from('modules').update({ title: v }).eq('id', mod.id));
            }}
          />
        ) : (
          <strong>{mod.title}</strong>
        )}
        <span className="row tight">
          <small>{weeks.length} hafta</small>
          {editing && total > 1 && (
            <>
              <button
                type="button"
                className="link"
                aria-label="Bölümü öne al"
                disabled={index === 0}
                onClick={() =>
                  void run(() =>
                    supabase.rpc('move_content', { p_kind: 'module', p_id: mod.id, p_delta: -1 }),
                  )
                }
              >
                ←
              </button>
              <button
                type="button"
                className="link"
                aria-label="Bölümü sona al"
                disabled={index === total - 1}
                onClick={() =>
                  void run(() =>
                    supabase.rpc('move_content', { p_kind: 'module', p_id: mod.id, p_delta: 1 }),
                  )
                }
              >
                →
              </button>
              <ConfirmButton
                label="Bölümü sil"
                onConfirm={async () => {
                  await run(() => supabase.from('modules').delete().eq('id', mod.id));
                }}
              />
            </>
          )}
        </span>
      </div>
      <div className="week-grid">
        {weeks.map((f) => {
          const st = weekState(f.week, counts);
          return (
            <Link
              key={f.week.id}
              to={`/kutuphane/${programId}/hafta/${f.week.id}`}
              className={`week-card ${st}`}
            >
              <small className="strong muted">HAFTA {f.number}</small>
              <span className="week-title">{f.week.title || 'Başlık yok'}</span>
              <small className="week-state">{weekSummary(f.week, st)}</small>
            </Link>
          );
        })}
        {editing && (
          <button
            type="button"
            className="week-card add"
            onClick={() =>
              void run(() =>
                supabase.from('weeks').insert({
                  program_version_id: versionId,
                  module_id: mod.id,
                  position: nextPosition(mod.weeks),
                  title: '',
                }),
              )
            }
          >
            + Hafta ekle
          </button>
        )}
      </div>
    </div>
  );
}
