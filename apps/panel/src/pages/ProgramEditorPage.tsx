import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmButton } from '../components/ConfirmButton';
import {
  blockProblem,
  byPos,
  countTree,
  type DayRow,
  groupPages,
  type ModuleRow,
  nextPosition,
  type PageRow,
  publishBlockers,
  TREE_SELECT,
  uniqueCode,
  type WeekRow,
} from '../lib/contentTree';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';
import { KIND_LABEL, latestOf, PROGRAM_COLUMNS, type ProgramRow, publishedOf } from './LibraryPage';

type Kind = 'module' | 'week' | 'day' | 'page';
const TABLE: Record<Kind, string> = {
  module: 'modules',
  week: 'weeks',
  day: 'days',
  page: 'pages',
};

interface Ctx {
  editing: boolean;
  programId: string;
  run: (fn: () => PromiseLike<{ error: { message: string } | null }>) => Promise<void>;
  blockCount: (pageId: string) => number;
}

/**
 * Program ayrıntısı ve yapı düzenleyicisi: modül → hafta → gün → sayfa.
 * Düzenleme yalnız TASLAK sürümde olur; yayındaki sürüm salt okunurdur.
 * Taslak yoksa "yeni sürüm aç" yayındakini kopyalar; süren danışanlar eski
 * sürümde kalır.
 */
export function ProgramDetailPage() {
  const { id } = useParams();
  const { current, roles } = useAuth();
  const [program, setProgram] = useState<ProgramRow | null>(null);
  const [mods, setMods] = useState<ModuleRow[]>([]);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const canEdit =
    !!program && program.workspace_id === current?.id && roles.some((r) => r !== 'client');
  const draft = program
    ? program.program_versions.find((v) => v.status === 'draft' && canEdit)
    : undefined;
  const shown = program ? (draft ?? publishedOf(program) ?? latestOf(program)) : undefined;
  const editing = !!draft;

  const load = useCallback(async () => {
    if (!id) return;
    const { data, error } = await supabase
      .from('programs')
      .select(PROGRAM_COLUMNS)
      .eq('id', id)
      .single();
    if (error) return setMsg({ kind: 'error', text: error.message });
    setProgram(data as ProgramRow);
  }, [id]);

  const loadTree = useCallback(async () => {
    if (!shown) return;
    // Yapı tek sorguda; bloklardan yalnız sayfa kimliği (içerik taşınmaz).
    const [t, b] = await Promise.all([
      supabase.from('modules').select(TREE_SELECT).eq('program_version_id', shown.id),
      supabase.from('blocks').select('page_id').eq('program_version_id', shown.id),
    ]);
    if (t.error) return setMsg({ kind: 'error', text: t.error.message });
    setMods(((t.data ?? []) as ModuleRow[]).sort(byPos));
    const c = new Map<string, number>();
    for (const r of (b.data ?? []) as { page_id: string }[])
      c.set(r.page_id, (c.get(r.page_id) ?? 0) + 1);
    setCounts(c);
  }, [shown]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  const run: Ctx['run'] = async (fn) => {
    setBusy(true);
    setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setMsg({ kind: 'error', text: error.message });
    await loadTree();
  };

  async function openDraft() {
    if (!program) return;
    setBusy(true);
    const { error } = await supabase.rpc('new_program_draft', { p_program_id: program.id });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: error.message });
    await load();
  }

  async function publish() {
    if (!draft) return;
    setBusy(true);
    setMsg(null);
    // Blok içerikleri yalnız yayın anında, denetim için okunur.
    const { data } = await supabase
      .from('blocks')
      .select('page_id, type, props')
      .eq('program_version_id', draft.id);
    const rows = (data ?? []) as { page_id: string; type: string; props: unknown }[];
    const titles = new Map<string, string>();
    for (const m of mods)
      for (const w of m.weeks) for (const p of w.pages) titles.set(p.id, p.title);
    const list = [
      ...publishBlockers(mods, counts),
      ...rows.flatMap((r) => {
        const pr = blockProblem(r.type, r.props);
        return pr ? [`"${titles.get(r.page_id) ?? '?'}" sayfasında: ${pr}`] : [];
      }),
    ];
    setProblems(list);
    if (list.length) return setBusy(false);
    const { error } = await supabase.rpc('publish_program_version', { p_version_id: draft.id });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: `Yayınlanamadı: ${error.message}` });
    setMsg({
      kind: 'ok',
      text: `Sürüm ${draft.version} yayınlandı. Yeni kayıtlar bu sürümle başlar; süren danışanlar kendi sürümünde kalır.`,
    });
    await load();
  }

  if (!program) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;
  const n = countTree(mods);
  const ctx: Ctx = {
    editing,
    programId: program.id,
    run,
    blockCount: (p) => counts.get(p) ?? 0,
  };

  return (
    <section className="stack">
      <p>
        <Link to="/kutuphane">← İçerik kütüphanesi</Link>
      </p>
      <h1>{program.name}</h1>
      <p className="muted">
        {KIND_LABEL[program.kind]} · sürüm {shown?.version ?? '—'} (
        {shown?.status === 'published' ? `yayında, ${fmtDate(shown.published_at)}` : 'taslak'}) ·{' '}
        {n.modules} modül, {n.weeks} hafta, {n.pages} sayfa
      </p>
      {program.description && <p>{program.description}</p>}
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}

      {canEdit && !draft && (
        <div className="row">
          <button type="button" disabled={busy} onClick={() => void openDraft()}>
            Düzenlemek için yeni sürüm aç
          </button>
          <span className="muted">
            Yayındaki sürüm değişmez; düzenlemeler yeni sürümde yapılır.
          </span>
        </div>
      )}

      {mods.map((m, i) => (
        <ModuleCard key={m.id} ctx={ctx} mod={m} first={i === 0} last={i === mods.length - 1} />
      ))}

      {editing && draft && (
        <>
          <AddRow
            label="Modül ekle"
            placeholder="Modül adı (ör. Başlangıç)"
            onAdd={(title) =>
              run(() =>
                supabase.from('modules').insert({
                  program_version_id: draft.id,
                  position: nextPosition(mods),
                  code: uniqueCode(
                    title,
                    mods.map((x) => x.code),
                  ),
                  title,
                }),
              )
            }
          />
          <fieldset className="card stack sticky-actions">
            {problems.length > 0 && (
              <div className="stack">
                <strong>Yayınlamadan önce düzeltilmesi gerekenler:</strong>
                <ul className="issues">
                  {problems.slice(0, 20).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="row">
              <button type="button" disabled={busy} onClick={() => void publish()}>
                Sürüm {draft.version}'i yayınla
              </button>
              <span className="muted">
                Değişiklikler anında taslağa kaydedilir; danışanlar yayınlanana kadar görmez.
              </span>
            </div>
          </fieldset>
        </>
      )}
    </section>
  );
}

/** Yerinde başlık: düzenlemede kutu (odaktan çıkınca kaydeder), değilse metin. */
function Title({
  ctx,
  kind,
  row,
  prefix,
}: {
  ctx: Ctx;
  kind: Kind;
  row: { id: string; title: string };
  prefix: string;
}) {
  if (!ctx.editing)
    return (
      <span>
        {prefix}
        {row.title}
      </span>
    );
  return (
    <span className="row title-edit">
      {prefix && <span>{prefix}</span>}
      <input
        className="grow"
        defaultValue={row.title}
        maxLength={200}
        aria-label="Başlık"
        onBlur={(e) => {
          const t = e.target.value.trim();
          if (t && t !== row.title)
            void ctx.run(() => supabase.from(TABLE[kind]).update({ title: t }).eq('id', row.id));
        }}
      />
    </span>
  );
}

function Tools({
  ctx,
  kind,
  id,
  first,
  last,
  what,
}: {
  ctx: Ctx;
  kind: Kind;
  id: string;
  first: boolean;
  last: boolean;
  what: string;
}) {
  if (!ctx.editing) return null;
  const move = (d: number) =>
    ctx.run(() => supabase.rpc('move_content', { p_kind: kind, p_id: id, p_delta: d }));
  return (
    <span className="row tools">
      <button type="button" className="link" disabled={first} onClick={() => void move(-1)}>
        ↑
      </button>
      <button type="button" className="link" disabled={last} onClick={() => void move(1)}>
        ↓
      </button>
      <ConfirmButton
        label={`Sil`}
        onConfirm={() => ctx.run(() => supabase.from(TABLE[kind]).delete().eq('id', id))}
      />
      <span className="sr-only">{what}</span>
    </span>
  );
}

function AddRow({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (title: string) => Promise<void>;
}) {
  const [v, setV] = useState('');
  return (
    <form
      className="row add-row"
      onSubmit={(e) => {
        e.preventDefault();
        const t = v.trim();
        if (!t) return;
        setV('');
        void onAdd(t);
      }}
    >
      <input
        value={v}
        maxLength={200}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
      />
      <button type="submit" className="secondary" disabled={!v.trim()}>
        + {label}
      </button>
    </form>
  );
}

function ModuleCard({
  ctx,
  mod,
  first,
  last,
}: {
  ctx: Ctx;
  mod: ModuleRow;
  first: boolean;
  last: boolean;
}) {
  const weeks = [...mod.weeks].sort(byPos);
  return (
    <fieldset className="card stack">
      <legend className="row">
        <Title ctx={ctx} kind="module" row={mod} prefix={`Modül ${mod.position}: `} />
        <Tools ctx={ctx} kind="module" id={mod.id} first={first} last={last} what="modül" />
      </legend>
      {weeks.length === 0 && <p className="muted">Bu modülde hafta yok.</p>}
      {weeks.map((w, i) => (
        <WeekBlock key={w.id} ctx={ctx} week={w} first={i === 0} last={i === weeks.length - 1} />
      ))}
      {ctx.editing && (
        <AddRow
          label="Hafta ekle"
          placeholder={`Hafta adı (ör. Hafta ${weeks.length + 1})`}
          onAdd={(title) =>
            ctx.run(() =>
              supabase.rpc('add_content', { p_kind: 'week', p_parent_id: mod.id, p_title: title }),
            )
          }
        />
      )}
    </fieldset>
  );
}

function WeekBlock({
  ctx,
  week,
  first,
  last,
}: {
  ctx: Ctx;
  week: WeekRow;
  first: boolean;
  last: boolean;
}) {
  const { free, byDay } = groupPages(week);
  const [target, setTarget] = useState<string>('');
  return (
    <details open={ctx.editing}>
      <summary className="row">
        <strong>
          <Title ctx={ctx} kind="week" row={week} prefix={`Hafta ${week.position}: `} />
        </strong>
        <small className="muted">({week.pages.length} sayfa)</small>
        <Tools ctx={ctx} kind="week" id={week.id} first={first} last={last} what="hafta" />
      </summary>
      <div className="stack week-body">
        {(free.length > 0 || byDay.length === 0) && (
          <PageList ctx={ctx} pages={free} heading={byDay.length ? 'Haftanın sayfaları' : ''} />
        )}
        {byDay.map(({ day, pages }, i) => (
          <DayBlock
            key={day.id}
            ctx={ctx}
            day={day}
            pages={pages}
            first={i === 0}
            last={i === byDay.length - 1}
          />
        ))}
        {ctx.editing && (
          <div className="stack">
            <div className="row">
              <label className="row">
                Yeni sayfa nereye:
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">Haftaya</option>
                  {byDay.map(({ day }) => (
                    <option key={day.id} value={day.id}>
                      {day.title || `Gün ${day.position}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <AddRow
              label="Sayfa ekle"
              placeholder="Sayfa başlığı"
              onAdd={(title) =>
                ctx.run(() =>
                  supabase.rpc('add_content', {
                    p_kind: 'page',
                    p_parent_id: week.id,
                    p_title: title,
                    p_day_id: target || null,
                  }),
                )
              }
            />
            <AddRow
              label="Gün ekle"
              placeholder={`Gün adı (ör. ${week.days.length + 1}. gün)`}
              onAdd={(title) =>
                ctx.run(() =>
                  supabase.rpc('add_content', {
                    p_kind: 'day',
                    p_parent_id: week.id,
                    p_title: title,
                  }),
                )
              }
            />
          </div>
        )}
      </div>
    </details>
  );
}

function DayBlock({
  ctx,
  day,
  pages,
  first,
  last,
}: {
  ctx: Ctx;
  day: DayRow;
  pages: PageRow[];
  first: boolean;
  last: boolean;
}) {
  return (
    <div className="stack day-block">
      <div className="row">
        <Title ctx={ctx} kind="day" row={day} prefix="" />
        {day.offset_days !== null && (
          <small className="muted">seanstan {day.offset_days} gün sonra açılır</small>
        )}
        <Tools ctx={ctx} kind="day" id={day.id} first={first} last={last} what="gün" />
      </div>
      <PageList ctx={ctx} pages={pages} heading="" />
    </div>
  );
}

function PageList({ ctx, pages, heading }: { ctx: Ctx; pages: PageRow[]; heading: string }) {
  return (
    <div className="stack">
      {heading && <small className="muted">{heading}</small>}
      {pages.length === 0 && <small className="muted">Sayfa yok.</small>}
      <ol className="page-list">
        {pages.map((p, i) => {
          const blocks = ctx.blockCount(p.id);
          return (
            <li key={p.id} className="row">
              <Link to={`/kutuphane/${ctx.programId}/sayfa/${p.id}`}>{p.title}</Link>
              <small className={blocks ? 'muted' : 'error'}>{blocks} blok</small>
              {!p.required && <small className="muted">isteğe bağlı</small>}
              {p.hidden_by_default && <small className="muted">kuralla açılır</small>}
              <Tools
                ctx={ctx}
                kind="page"
                id={p.id}
                first={i === 0}
                last={i === pages.length - 1}
                what="sayfa"
              />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
