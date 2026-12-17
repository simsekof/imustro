import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

interface Msg {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

const time = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Danışanla yazışma. Sürekli bağlantı yok (maliyet): açılınca, gönderince ve
 * "Yenile" ile okunur.
 */
export function MessageThread({
  workspaceId,
  clientId,
  me,
}: {
  workspaceId: string;
  clientId: string;
  me: string;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('messages')
      .select('id, sender_id, body, created_at, read_at')
      .eq('client_id', clientId)
      .eq('expert_id', me)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) return setError(error.message);
    setMsgs(((data ?? []) as Msg[]).reverse());
    if ((data ?? []).some((m) => (m as Msg).sender_id !== me && !(m as Msg).read_at))
      void supabase.rpc('mark_messages_read', { p_other_id: clientId });
  }, [clientId, me]);
  useEffect(() => {
    void load();
  }, [load]);
  // Süslü parantez şart: yeni tarayıcılarda scrollIntoView bir Promise döndürür; effect
  // onu döndürürse React temizlik fonksiyonu sanıp sayfayı çökertir.
  // biome-ignore lint/correctness/useExhaustiveDependencies: yeni mesaj gelince aşağı kaydır
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs]);

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    const { error } = await supabase.rpc('send_message', {
      p_workspace_id: workspaceId,
      p_other_id: clientId,
      p_body: text,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setText('');
    void load();
  }

  return (
    <div className="stack">
      <div className="thread">
        {msgs.length === 0 && <p className="muted">Henüz mesaj yok.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.sender_id === me ? 'mine' : 'theirs'}`}>
            <div className="pre-line">{m.body}</div>
            <small className="muted">{time.format(new Date(m.created_at))}</small>
          </div>
        ))}
        <div ref={end} />
      </div>
      <textarea
        rows={3}
        maxLength={4000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Mesaj yaz…"
      />
      <div className="row">
        <button type="button" disabled={busy || !text.trim()} onClick={() => void send()}>
          Gönder
        </button>
        <button type="button" className="secondary" onClick={() => void load()}>
          Yenile
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </div>
  );
}
