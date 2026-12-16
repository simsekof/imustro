import { compareAnswers, type InstrumentDefinition, type Scores } from '@imustro/shared';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface Row {
  id: string;
  client_id: string;
  instrument_id: string;
  submitted_at: string;
  answers: Record<string, unknown>;
  scores: Scores;
  version: { definition: InstrumentDefinition } | null;
  instrument: { name: string; purpose: string } | null;
}

const COLS =
  'id, client_id, instrument_id, submitted_at, answers, scores, version:instrument_versions(definition), instrument:instruments(name, purpose)';

/**
 * Bir doldurmanın madde madde yanıtları; önceki doldurmayla yan yana.
 * Yanıtlar yalnız açılınca okunur (liste ekranları puanla yetinir).
 */
export function ResponsePage() {
  const { id: clientId, responseId } = useParams();
  const [cur, setCur] = useState<Row | null>(null);
  const [prev, setPrev] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!responseId) return;
    void (async () => {
      const { data, error } = await supabase
        .from('assessment_responses')
        .select(COLS)
        .eq('id', responseId)
        .maybeSingle();
      if (error || !data)
        return setError(error?.message ?? 'Yanıt bulunamadı ya da paylaşılmamış.');
      const r = data as unknown as Row;
      setCur(r);
      const p = await supabase
        .from('assessment_responses')
        .select(COLS)
        .eq('client_id', r.client_id)
        .eq('instrument_id', r.instrument_id)
        .eq('shared', true)
        .lt('submitted_at', r.submitted_at)
        .order('submitted_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      setPrev((p.data as unknown as Row | null) ?? null);
    })();
  }, [responseId]);

  const def = cur?.version?.definition;
  const rows =
    cur && def
      ? compareAnswers(
          def,
          cur.answers,
          prev?.version ? { def: prev.version.definition, answers: prev.answers } : null,
        )
      : [];
  return (
    <section className="stack">
      <p>
        <Link to={`/danisanlar/${clientId}`}>← Danışan</Link>
      </p>
      <h1>{cur?.instrument?.name ?? 'Yanıtlar'}</h1>
      {error && <p className="error">{error}</p>}
      {cur && (
        <p className="muted">
          {fmtDate(cur.submitted_at)}
          {typeof cur.scores.total === 'number' && ` · toplam ${cur.scores.total}`}
          {prev &&
            typeof prev.scores.total === 'number' &&
            ` (önceki ${fmtDate(prev.submitted_at)}: ${prev.scores.total})`}
        </p>
      )}
      {rows.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Madde</th>
              <th>Bu doldurma</th>
              {prev && <th>Önceki ({fmtDate(prev.submitted_at)})</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.changed ? 'changed' : undefined}>
                <td>{r.text}</td>
                <td className="pre-line">
                  <strong>{r.now}</strong>
                </td>
                {prev && <td className="pre-line muted">{r.before ?? '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {cur && !prev && <p className="muted">Karşılaştırılacak önceki bir doldurma yok.</p>}
    </section>
  );
}
