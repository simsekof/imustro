import {
  compareAnswers,
  diffText,
  type InstrumentDefinition,
  isMeanScale,
  type ScoreLine,
  type Scores,
  scoreSummary,
} from '@imustro/shared';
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
  const lines = cur && def ? scoreSummary(def, cur.scores, prev ? prev.scores : null) : [];
  const isMean = (code: string) => (def ? isMeanScale(def, code) : false);
  const hasPoints = rows.some((r) => r.scored);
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
          {prev && ` · önceki doldurma ${fmtDate(prev.submitted_at)}`}
        </p>
      )}
      {lines.length > 0 && (
        <div className="score-box">
          {lines.map((l) => (
            <ScoreCard key={l.code} l={l} mean={isMean(l.code)} main={l.code === 'total'} />
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Madde</th>
              <th>Yanıt</th>
              {hasPoints && <th className="num">Puan</th>}
              {prev && <th>Önceki ({fmtDate(prev.submitted_at)})</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.changed ? 'changed' : undefined}>
                <td>{r.text}</td>
                <td className="pre-line">{r.now}</td>
                {hasPoints && (
                  <td className="num">
                    <strong>{r.nowPoints ?? '—'}</strong>
                    {r.reverse && <small className="muted"> (ters madde)</small>}
                  </td>
                )}
                {prev && (
                  <td className="pre-line muted">
                    {r.before ?? '—'}
                    {typeof r.beforePoints === 'number' && ` · ${r.beforePoints} puan`}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {lines[0]?.code === 'total' && typeof lines[0].value === 'number' && (
            <tfoot>
              <tr>
                <td>
                  <strong>{isMean('total') ? 'Ortalama' : 'Toplam'}</strong>
                </td>
                <td />
                <td className="num">
                  <strong>
                    {lines[0].value} / {lines[0].max}
                  </strong>
                </td>
                {prev && (
                  <td className="muted">
                    {typeof lines[0].before === 'number' ? lines[0].before : '—'}
                  </td>
                )}
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {cur && !prev && <p className="muted">Karşılaştırılacak önceki bir doldurma yok.</p>}
    </section>
  );
}

function ScoreCard({ l, mean, main }: { l: ScoreLine; mean: boolean; main: boolean }) {
  const d = diffText(l);
  return (
    <div className={main ? 'score-card main' : 'score-card'}>
      <span className="muted small">{mean ? `${l.name} (ortalama)` : l.name}</span>
      <span className="score-value">
        {l.value ?? '—'}
        <small className="muted"> / {l.max}</small>
        {l.band && <span className="pill ok-pill">{l.band}</span>}
      </span>
      {l.min !== 0 && (
        <span className="muted small">
          {l.min}–{l.max} arası
        </span>
      )}
      {d && <span className="muted small">{d}</span>}
    </div>
  );
}
