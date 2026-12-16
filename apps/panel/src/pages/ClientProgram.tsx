import { useCallback, useEffect, useState } from 'react';
import { ConfirmButton } from '../components/ConfirmButton';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface Enrollment {
  id: string;
  status: string;
  repeats_used: number;
  program_version: {
    unlock: { mode: 'session' | 'calendar'; everyDays?: number };
    program: { name: string } | null;
  } | null;
}
interface OpenWeek {
  id: string;
  seq: number;
  opened_at: string | null;
  week: {
    title: string;
    pages: { id: string; title: string; position: number; hidden_by_default: boolean }[];
  } | null;
}
interface Event {
  type: string;
  payload: { pageId?: string; ewId?: string; severity?: string };
  at: string;
}

/** Danışanın programı: açık hafta, ekran ilerlemesi, kural uyarıları; seansa bağlıysa hafta açma/tekrar. */
export function ClientProgram({
  workspaceId,
  clientId,
}: {
  workspaceId: string;
  clientId: string;
}) {
  const [e, setE] = useState<Enrollment | null>(null);
  const [week, setWeek] = useState<OpenWeek | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('enrollments')
      .select(
        'id, status, repeats_used, program_version:program_versions(unlock, program:programs(name))',
      )
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .in('status', ['active', 'completed'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const en = data as unknown as Enrollment | null;
    setE(en);
    if (!en) return;
    if (en.status === 'active') await supabase.rpc('sync_weeks', { p_enrollment_id: en.id });
    const [w, ev] = await Promise.all([
      supabase
        .from('enrollment_weeks')
        .select(
          'id, seq, opened_at, week:weeks(title, pages(id, title, position, hidden_by_default))',
        )
        .eq('enrollment_id', en.id)
        .eq('state', 'open')
        .order('seq', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('journey_events')
        .select('type, payload, at')
        .eq('enrollment_id', en.id)
        .in('type', ['page.completed', 'page.shown', 'expert.alert'])
        .order('at', { ascending: false })
        .limit(500),
    ]);
    setWeek(w.data as unknown as OpenWeek | null);
    setEvents((ev.data ?? []) as Event[]);
  }, [workspaceId, clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!e) return null;
  const calendar = e.program_version?.unlock.mode === 'calendar';
  const shown = new Set(events.filter((x) => x.type === 'page.shown').map((x) => x.payload.pageId));
  const done = new Set(
    events
      .filter((x) => x.type === 'page.completed' && x.payload.ewId === week?.id)
      .map((x) => x.payload.pageId),
  );
  const pages = (week?.week?.pages ?? [])
    .filter((p) => !p.hidden_by_default || shown.has(p.id))
    .sort((a, b) => a.position - b.position);
  const alerts = events.filter((x) => x.type === 'expert.alert');
  const nextAt =
    calendar && week?.opened_at
      ? new Date(
          new Date(week.opened_at).getTime() +
            (e.program_version?.unlock.everyDays ?? 7) * 86_400_000,
        )
      : null;

  async function advance(repeat: boolean) {
    const { error: err } = await supabase.rpc('advance_week', {
      p_enrollment_id: e?.id,
      p_repeat: repeat,
    });
    setError(err?.message ?? null);
    void load();
  }

  return (
    <fieldset className="card stack">
      <legend>Program: {e.program_version?.program?.name ?? ''}</legend>
      {e.status === 'completed' && <p className="ok">Program tamamlandı.</p>}
      {week && (
        <>
          <p>
            <strong>
              {week.seq}. hafta · {week.week?.title}
            </strong>{' '}
            <span className="muted">
              · {done.size} / {pages.length} ekran tamamlandı · açılış {fmtDate(week.opened_at)}
            </span>
          </p>
          <ul className="plain-list">
            {pages.map((p) => (
              <li key={p.id} className={done.has(p.id) ? '' : 'muted'}>
                {done.has(p.id) ? '✓' : '○'} {p.title}
              </li>
            ))}
          </ul>
          {calendar ? (
            <p className="muted">
              Haftalar takvimle açılıyor. Sonraki hafta:{' '}
              {nextAt ? fmtDate(nextAt.toISOString()) : '—'}
            </p>
          ) : (
            <div className="row">
              <ConfirmButton
                label="Seans yapıldı, sonraki haftayı aç"
                onConfirm={() => advance(false)}
              />
              <ConfirmButton label="Bu haftayı tekrarla" onConfirm={() => advance(true)} />
              {e.repeats_used > 0 && (
                <small className="muted">{e.repeats_used} tekrar yapıldı</small>
              )}
            </div>
          )}
        </>
      )}
      {alerts.length > 0 && (
        <div className="stack">
          <strong>Uyarılar</strong>
          {alerts.slice(0, 5).map((a) => (
            <p key={a.at} className={a.payload.severity === 'high' ? 'error' : 'muted'}>
              {fmtDate(a.at)}: ölçek sonucu bir kuralı tetikledi.
            </p>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}
