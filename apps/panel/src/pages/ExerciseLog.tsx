import { type InstrumentDefinition, type Reminder, reminderText } from '@imustro/shared';
import { useEffect, useState } from 'react';
import { ConfirmButton } from '../components/ConfirmButton';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface LogRow {
  id: string;
  instrument_id: string;
  instrument_version_id: string;
  assignment_id: string | null;
  submitted_at: string;
  shared: boolean;
}

interface ExerciseAssignment {
  id: string;
  status: 'active' | 'completed' | 'cancelled';
  instrument_version: { id: string; instrument: { id: string; name: string } | null } | null;
}

/**
 * Danışanın egzersiz / ödev formları: atamalar ve kayıtlar. Paylaşılmayan
 * kayıtlarda yalnız doldurulma zamanı görünür (response_log); paylaşılanların
 * içeriği yanıt tablosundan okunur (RLS paylaşılmayanı zaten döndürmez).
 */
export function ExerciseLog({
  workspaceId,
  clientId,
  assignments,
  onChanged,
}: {
  workspaceId: string;
  clientId: string;
  assignments: ExerciseAssignment[];
  onChanged: () => void;
}) {
  const [log, setLog] = useState<LogRow[]>([]);
  const [answers, setAnswers] = useState<Map<string, Record<string, unknown>>>(new Map());
  const [defs, setDefs] = useState<Map<string, InstrumentDefinition>>(new Map());
  const [reminders, setReminders] = useState<Map<string, Reminder | null>>(new Map());
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ids = assignments.map((a) => a.id).join(',');
  const formIds = new Set(
    assignments.map((a) => a.instrument_version?.instrument?.id).filter(Boolean) as string[],
  );

  useEffect(() => {
    if (!ids) return;
    void (async () => {
      const [l, r] = await Promise.all([
        supabase.rpc('response_log', { p_workspace_id: workspaceId, p_client_id: clientId }),
        supabase.from('assignments').select('id, reminder').in('id', ids.split(',')),
      ]);
      if (l.error) return setError(l.error.message);
      const rows = ((l.data ?? []) as LogRow[]).filter((x) =>
        ids.split(',').includes(x.assignment_id ?? ''),
      );
      setLog(rows);
      setReminders(
        new Map(
          ((r.data ?? []) as { id: string; reminder: Reminder | null }[]).map((x) => [
            x.id,
            x.reminder,
          ]),
        ),
      );
      const shared = rows.filter((x) => x.shared).map((x) => x.id);
      const versions = [...new Set(rows.map((x) => x.instrument_version_id))];
      const [a, v] = await Promise.all([
        shared.length
          ? supabase
              .from('assessment_responses')
              .select('id, answers')
              .in('id', shared.slice(0, 200))
          : Promise.resolve({ data: [] }),
        versions.length
          ? supabase.from('instrument_versions').select('id, definition').in('id', versions)
          : Promise.resolve({ data: [] }),
      ]);
      setAnswers(
        new Map(
          ((a.data ?? []) as { id: string; answers: Record<string, unknown> }[]).map((x) => [
            x.id,
            x.answers,
          ]),
        ),
      );
      setDefs(
        new Map(
          ((v.data ?? []) as { id: string; definition: InstrumentDefinition }[]).map((x) => [
            x.id,
            x.definition,
          ]),
        ),
      );
    })();
  }, [ids, workspaceId, clientId]);

  if (assignments.length === 0 && formIds.size === 0) return null;

  async function cancel(id: string) {
    const { error: e } = await supabase
      .from('assignments')
      .update({ status: 'cancelled' })
      .eq('id', id);
    if (e) return setError(e.message);
    onChanged();
  }

  return (
    <fieldset className="card stack">
      <legend>Egzersizler ve formlar</legend>
      {error && <p className="error">{error}</p>}
      {assignments.map((a) => {
        const rows = log.filter((x) => x.assignment_id === a.id);
        const rem = reminders.get(a.id);
        return (
          <div key={a.id} className="field-edit">
            <div className="row wrap tight">
              <strong className="grow">{a.instrument_version?.instrument?.name ?? 'Form'}</strong>
              <small className="muted">
                {rows.length} kayıt
                {rows[0] ? ` · son: ${fmtDate(rows[0].submitted_at)}` : ''}
                {a.status !== 'active' ? ' · kapalı' : ''}
              </small>
              {a.status === 'active' && (
                <ConfirmButton label="Atamayı kapat" onConfirm={() => cancel(a.id)} />
              )}
            </div>
            {rem && <small className="muted">{reminderText(rem)}</small>}
            {rows.length > 0 && (
              <ul className="entry-list">
                {rows.slice(0, 30).map((x) => {
                  const ans = answers.get(x.id);
                  const def = defs.get(x.instrument_version_id);
                  return (
                    <li key={x.id}>
                      {x.shared && ans && def ? (
                        <>
                          <button
                            type="button"
                            className="link"
                            aria-expanded={open === x.id}
                            onClick={() => setOpen(open === x.id ? null : x.id)}
                          >
                            {fmtDate(x.submitted_at)}
                          </button>
                          {open === x.id && (
                            <dl className="answers">
                              {def.items.map((i) => (
                                <div key={i.id}>
                                  <dt>{i.text}</dt>
                                  <dd className="pre-line">{show(i, ans[i.id])}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </>
                      ) : (
                        <span>
                          {fmtDate(x.submitted_at)}{' '}
                          <small className="muted">
                            {x.shared ? '' : '· dolduruldu (içerik danışanla kaldı)'}
                          </small>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

function show(item: InstrumentDefinition['items'][number], a: unknown): string {
  if (a === undefined || a === null || a === '') return '—';
  if (item.type === 'single_choice') {
    if (item.display === 'checkbox') return a === 1 ? 'Evet' : 'Hayır';
    return item.options.find((o) => o.value === a)?.label ?? String(a);
  }
  if (item.type === 'multi_choice' && Array.isArray(a))
    return a.map((v) => item.options.find((o) => o.value === v)?.label ?? String(v)).join(', ');
  return String(a);
}
