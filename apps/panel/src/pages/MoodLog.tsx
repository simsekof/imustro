import { isMoodKey, MOOD_CATALOG } from '@imustro/shared';
import { useEffect, useState } from 'react';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface MoodRow {
  id: string;
  mood: string;
  note: string;
  created_at: string;
}

/**
 * Danışanın uzmanıyla paylaştığı duygu notları. Paylaşılmayanlar RLS
 * gereği hiç dönmez; panelde varlıkları da gösterilmez.
 */
export function MoodLog({ workspaceId, clientId }: { workspaceId: string; clientId: string }) {
  const [rows, setRows] = useState<MoodRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase
        .from('mood_entries')
        .select('id, mood, note, created_at')
        .eq('workspace_id', workspaceId)
        .eq('client_id', clientId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) setError(error.message);
      else setRows((data ?? []) as MoodRow[]);
    })();
  }, [workspaceId, clientId]);

  return (
    <fieldset className="card stack">
      <legend>Paylaşılan duygu notları</legend>
      {error && <p className="error">{error}</p>}
      {rows.length === 0 ? (
        <p className="muted">Danışan henüz bir duygu notu paylaşmadı.</p>
      ) : (
        rows.map((r) => {
          const m = isMoodKey(r.mood) ? MOOD_CATALOG[r.mood] : null;
          return (
            <div key={r.id} className="stack" style={{ gap: 2 }}>
              <strong>
                {m ? `${m.emoji} ${m.label}` : r.mood}{' '}
                <span className="muted">· {fmtDate(r.created_at)}</span>
              </strong>
              {r.note ? <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{r.note}</p> : null}
            </div>
          );
        })
      )}
    </fieldset>
  );
}
