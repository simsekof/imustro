import type { BlockType } from '@imustro/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ConfirmButton } from '../components/ConfirmButton';
import { ProgramSettings } from '../components/ProgramSettings';
import { BLOCK_LABEL, byPos, type DayRow, type PageRow } from '../lib/contentTree';
import {
  columns,
  DEFAULT_DAY_OFFSETS,
  dayLabel,
  dayWhen,
  flattenWeeks,
  isCalendar,
} from '../lib/programView';
import { supabase } from '../lib/supabase';
import { useProgramTree } from './ProgramRoadmapPage';

const DAY_CHOICES = [0, 1, 2, 3, 4, 5, 6];

/** Ekran kartının alt satırı: içerik türleri (ör. "Video · Yazı"). */
function partsLine(types: string[] | undefined): string {
  if (!types?.length) return 'Boş · içerik eklemek için açın';
  const uniq = [...new Set(types)].map((t) => BLOCK_LABEL[t as BlockType] ?? t);
  return uniq.join(' · ');
}

interface EmptyWeek {
  id: string;
  label: string;
  number: number;
}

/** "Bu haftayı kopyala" → nereye: hemen arkasına yeni hafta ya da boş bir haftanın içine. */
function CopyWeek({
  hasPages,
  number,
  empties,
  onCopy,
}: {
  hasPages: boolean;
  number: number;
  empties: EmptyWeek[];
  onCopy: (target: EmptyWeek | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  if (!hasPages)
    return (
      <span className="row tight">
        <button type="button" className="secondary" disabled>
          Bu haftayı kopyala
        </button>
        <small className="muted">Önce ekran ekleyin</small>
      </span>
    );
  if (!open)
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        Bu haftayı kopyala
      </button>
    );
  const go = async (target: EmptyWeek | null) => {
    setBusy(true);
    await onCopy(target);
    setBusy(false);
    setOpen(false);
  };
  return (
    <div className="card stack tight" style={{ flexBasis: '100%' }}>
      <strong>Nereye kopyalansın?</strong>
      <div className="row wrap">
        <button type="button" disabled={busy} onClick={() => void go(null)}>
          Hemen sonrasına, yeni hafta olarak (Hafta {number + 1})
        </button>
        <small className="muted">Sonraki haftalar bir sıra kayar.</small>
      </div>
      {empties.length > 0 && (
        <div className="row wrap">
          <select value={into} onChange={(e) => setInto(e.target.value)} aria-label="Boş hafta">
            <option value="">Boş bir hafta seçin…</option>
            {empties.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="secondary"
            disabled={busy || !into}
            onClick={() => void go(empties.find((w) => w.id === into) ?? null)}
          >
            Bu haftanın içine kopyala
          </button>
        </div>
      )}
      <small className="muted">
        Kopyanın adı "… kopyası" olur; sonra değiştirebilirsiniz. Dolu bir haftanın üstüne yazılmaz.
      </small>
      <div>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Vazgeç
        </button>
      </div>
    </div>
  );
}

/**
 * Bir haftanın içi: her gün bir sütun, her kart danışanın o gün göreceği bir
 * ekran. Sağda danışanın telefonda haftayı nasıl göreceği.
 */
export function WeekPage() {
  const { id, weekId } = useParams();
  const navigate = useNavigate();
  const t = useProgramTree(id);
  const { program, mods, blockTypes, msg, editing, run } = t;
  const flat = flattenWeeks(mods);
  const idx = flat.findIndex((f) => f.week.id === weekId);
  const cur = flat[idx];
  const isExercise = program?.kind === 'exercise';
  const unlock = t.shown?.unlock;
  const cal = isCalendar(unlock);

  if (!program || !cur) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;
  const week = cur.week;
  const cols = columns(week);
  const hasDays = week.days.length > 0;
  const offsets = [...week.days]
    .sort(byPos)
    .flatMap((d) => (d.offset_days === null ? [] : [d.offset_days]));
  const prev = flat[idx - 1];
  const next = flat[idx + 1];
  const base = `/kutuphane/${program.id}`;

  const setDays = (o: number[]) =>
    run(() => supabase.rpc('set_week_days', { p_week_id: week.id, p_offsets: o }));

  return (
    <section className="stack wide">
      <div className="week-layout">
        <div className="stack grow-main">
          <div className="stack tight">
            <Link to={isExercise ? '/kutuphane' : base}>
              {isExercise ? '← İçerik kütüphanesi' : '← Programın yol haritası'}
            </Link>
            <div className="row wrap">
              {!isExercise && <span className="pill approach-pill">{cur.module.title}</span>}
              <h1 className="row wrap tight">
                {isExercise ? program.name : `Hafta ${cur.number}`}
                {!isExercise &&
                  (editing ? (
                    <input
                      key={week.id}
                      className="title-input"
                      defaultValue={week.title}
                      placeholder="Haftanın konusu (ör. Düşünce tuzakları)"
                      maxLength={200}
                      aria-label="Haftanın konusu"
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v !== week.title)
                          void run(() =>
                            supabase.from('weeks').update({ title: v }).eq('id', week.id),
                          );
                      }}
                    />
                  ) : (
                    week.title && <span>· {week.title}</span>
                  ))}
              </h1>
            </div>
            <p className="muted">
              {isExercise
                ? 'Danışan bu ekranları sırayla görür.'
                : `${
                    unlock?.mode === 'calendar'
                      ? cur.number === 1
                        ? 'Bu hafta, danışan programa başlayınca açılır.'
                        : `Bu hafta, programın ${(cur.number - 1) * unlock.everyDays + 1}. gününde kendiliğinden açılır.`
                      : `Bu hafta, danışan ${cur.number}. seansı yapınca açılır.`
                  } ${hasDays ? 'Her sütun bir gün; kartlar o gün görülecek ekranlar.' : ''}`}
            </p>
          </div>
          {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}
          {!editing && (
            <p className="note">
              Bu sürüm yayında ve değişmez. Düzenlemek için <Link to={base}>yol haritasında</Link>{' '}
              yeni sürüm açın.
            </p>
          )}

          {isExercise && t.shown && (
            <ProgramSettings
              key={t.shown.id}
              version={t.shown}
              kind="exercise"
              editing={editing}
              workspaceId={program.workspace_id}
              onSaved={t.load}
            />
          )}

          {editing && !isExercise && (
            <div className="card stack tight">
              <label className="check big-check">
                <input
                  type="checkbox"
                  checked={hasDays}
                  onChange={(e) => void setDays(e.target.checked ? [...DEFAULT_DAY_OFFSETS] : [])}
                />
                Bu haftayı günlere böl
              </label>
              {hasDays && (
                <div className="row wrap tight">
                  <span className="muted">Günler:</span>
                  {DAY_CHOICES.map((d) => {
                    const on = offsets.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        className={on ? 'chip on' : 'chip'}
                        aria-pressed={on}
                        disabled={on && offsets.length === 1}
                        onClick={() =>
                          void setDays(on ? offsets.filter((x) => x !== d) : [...offsets, d])
                        }
                      >
                        {dayLabel({ offset_days: d, position: 0, title: '' }, cal)}
                      </button>
                    );
                  })}
                </div>
              )}
              {hasDays && (
                <small className="muted">
                  Bir günü kaldırırsanız o günün ekranları ilk güne taşınır; hiçbir şey silinmez.
                </small>
              )}
            </div>
          )}

          <div className="day-board">
            {cols.map((c) => (
              <DayColumn
                key={c.day?.id ?? 'free'}
                day={c.day}
                pages={c.pages}
                days={[...week.days].sort(byPos)}
                hasDays={hasDays}
                blockTypes={blockTypes}
                base={base}
                weekId={week.id}
                editing={editing}
                run={run}
                cal={cal}
              />
            ))}
          </div>

          <div className="row wrap">
            {editing && !isExercise && (
              <>
                <CopyWeek
                  hasPages={week.pages.length > 0}
                  number={cur.number}
                  empties={flat
                    .filter((f) => f.week.id !== week.id && f.week.pages.length === 0)
                    .map((f) => ({
                      id: f.week.id,
                      label: `Hafta ${f.number}${f.week.title ? ` · ${f.week.title}` : ''}`,
                      number: f.number,
                    }))}
                  onCopy={async (target) => {
                    const { data, error } = await supabase.rpc('copy_week', {
                      p_week_id: week.id,
                      p_target_week_id: target?.id ?? null,
                    });
                    if (error) return t.setMsg({ kind: 'error', text: error.message });
                    await t.loadTree();
                    navigate(`${base}/hafta/${data as string}`);
                    t.setMsg({
                      kind: 'ok',
                      text: `Hafta ${target?.number ?? cur.number + 1} olarak kopyalandı; adını ve içeriğini değiştirebilirsiniz.`,
                    });
                  }}
                />
                <ConfirmButton
                  label="Haftayı sil"
                  onConfirm={async () => {
                    const ok = await run(() => supabase.from('weeks').delete().eq('id', week.id));
                    if (ok) navigate(base);
                  }}
                />
              </>
            )}
            <span className="grow" />
            {!isExercise && prev && (
              <Link className="btn secondary" to={`${base}/hafta/${prev.week.id}`}>
                ← Hafta {prev.number}
              </Link>
            )}
            {!isExercise && next && (
              <Link className="btn secondary" to={`${base}/hafta/${next.week.id}`}>
                Hafta {next.number} →
              </Link>
            )}
          </div>
          {editing && hasDays && (
            <p className="note">
              İpucu: Bir ekranı başka güne taşımak için kartındaki “Gün” seçimini değiştirin.
            </p>
          )}
        </div>

        <figure className="phone preview" aria-label="Danışanın telefonunda bu hafta">
          <div className="phone-top">
            <small className="muted strong">
              {isExercise ? 'EGZERSİZ' : `BU HAFTA · ${cur.number}. HAFTA`}
            </small>
            <strong>{isExercise ? program.name : week.title || `Hafta ${cur.number}`}</strong>
          </div>
          <div className="phone-body stack">
            {cols.flatMap((c, ci) =>
              c.pages.map((p, pi) => (
                <div
                  key={p.id}
                  className={ci === 0 && pi === 0 ? 'phone-card today' : 'phone-card'}
                >
                  <small>
                    {c.day
                      ? ci === 0 || (cols[0]?.day === null && ci === 1)
                        ? `BUGÜN · ${dayLabel(c.day, cal).toLocaleUpperCase('tr')}`
                        : dayLabel(c.day, cal).toLocaleUpperCase('tr')
                      : 'BU HAFTA'}
                  </small>
                  <strong>{p.title}</strong>
                  <small>{partsLine(blockTypes.get(p.id))}</small>
                </div>
              )),
            )}
            {week.pages.length === 0 && <p className="muted">Bu hafta henüz ekran yok.</p>}
          </div>
          <figcaption>Önizleme</figcaption>
        </figure>
      </div>
    </section>
  );
}

function DayColumn({
  day,
  pages,
  days,
  hasDays,
  blockTypes,
  base,
  weekId,
  editing,
  run,
  cal,
}: {
  cal: boolean;
  day: DayRow | null;
  pages: PageRow[];
  days: DayRow[];
  hasDays: boolean;
  blockTypes: Map<string, string[]>;
  base: string;
  weekId: string;
  editing: boolean;
  run: (fn: () => PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  return (
    <div className="day-col">
      <div className="stack tight">
        <strong>
          {day ? dayLabel(day, cal) : hasDays ? 'Güne bağlı olmayan' : 'Haftanın ekranları'}
        </strong>
        <small className="muted">
          {day ? dayWhen(day.offset_days, cal) : cal ? 'Hafta açılınca' : 'Seanstan sonra açılır'}
        </small>
      </div>
      {pages.map((p, i) => (
        <div key={p.id} className="screen-card">
          <Link to={`${base}/sayfa/${p.id}`} className="screen-link">
            <strong>{p.title}</strong>
            <small className={blockTypes.get(p.id)?.length ? 'muted' : 'warn'}>
              {partsLine(blockTypes.get(p.id))}
            </small>
          </Link>
          {editing && (
            <div className="row wrap tight screen-tools">
              {hasDays && (
                <label className="row tight">
                  <small>Gün</small>
                  <select
                    value={p.day_id ?? ''}
                    onChange={(e) =>
                      void run(() =>
                        supabase.rpc('move_page_to', {
                          p_page_id: p.id,
                          p_day_id: e.target.value || null,
                        }),
                      )
                    }
                  >
                    {days.map((d) => (
                      <option key={d.id} value={d.id}>
                        {dayLabel(d, cal)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className="link"
                aria-label="Yukarı taşı"
                disabled={i === 0}
                onClick={() =>
                  void run(() =>
                    supabase.rpc('move_content', { p_kind: 'page', p_id: p.id, p_delta: -1 }),
                  )
                }
              >
                ↑
              </button>
              <button
                type="button"
                className="link"
                aria-label="Aşağı taşı"
                disabled={i === pages.length - 1}
                onClick={() =>
                  void run(() =>
                    supabase.rpc('move_content', { p_kind: 'page', p_id: p.id, p_delta: 1 }),
                  )
                }
              >
                ↓
              </button>
              <ConfirmButton
                label="Sil"
                onConfirm={async () => {
                  await run(() => supabase.from('pages').delete().eq('id', p.id));
                }}
              />
            </div>
          )}
        </div>
      ))}
      {editing &&
        (adding ? (
          <form
            className="stack tight"
            onSubmit={(e) => {
              e.preventDefault();
              const v = title.trim();
              if (!v) return;
              setTitle('');
              setAdding(false);
              void run(() =>
                supabase.rpc('add_content', {
                  p_kind: 'page',
                  p_parent_id: weekId,
                  p_title: v,
                  p_day_id: day?.id ?? null,
                }),
              );
            }}
          >
            <input
              value={title}
              maxLength={200}
              placeholder="Ekranın başlığı"
              onChange={(e) => setTitle(e.target.value)}
            />
            <div className="row tight">
              <button type="submit" disabled={!title.trim()}>
                Ekle
              </button>
              <button type="button" className="secondary" onClick={() => setAdding(false)}>
                Vazgeç
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="dashed" onClick={() => setAdding(true)}>
            + Ekran ekle
          </button>
        ))}
    </div>
  );
}
