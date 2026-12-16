import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { fmtDate } from '../lib/labels';
import { supabase } from '../lib/supabase';

interface Conv {
  clientId: string;
  name: string;
  last: string;
  at: string;
  unread: number;
}

/** Yazışmalar: danışan başına son mesaj ve okunmamış sayısı (tek sorgu). */
export function MessagesPage() {
  const { session } = useAuth();
  const me = session?.user.id ?? '';
  const [convs, setConvs] = useState<Conv[]>([]);

  useEffect(() => {
    if (!me) return;
    void supabase
      .from('messages')
      .select(
        'client_id, sender_id, body, created_at, read_at, client:profiles!messages_client_id_fkey(display_name)',
      )
      .eq('expert_id', me)
      .order('created_at', { ascending: false })
      .limit(500)
      .then(({ data }) => {
        const m = new Map<string, Conv>();
        for (const r of (data ?? []) as unknown as {
          client_id: string;
          sender_id: string;
          body: string;
          created_at: string;
          read_at: string | null;
          client: { display_name: string } | null;
        }[]) {
          const c = m.get(r.client_id) ?? {
            clientId: r.client_id,
            name: r.client?.display_name || 'Danışan',
            last: r.body,
            at: r.created_at,
            unread: 0,
          };
          if (r.sender_id !== me && !r.read_at) c.unread++;
          m.set(r.client_id, c);
        }
        setConvs([...m.values()]);
      });
  }, [me]);

  return (
    <section className="stack">
      <h1>Mesajlar</h1>
      <p className="muted">
        Yazışmayı açmak için danışana tıklayın. Yeni yazışma danışanın sayfasından başlar. Mesajlar
        yalnız siz ve danışan arasındadır; kurum yöneticisi içeriği göremez.
      </p>
      {convs.length === 0 && <p className="muted">Henüz yazışma yok.</p>}
      {convs.map((c) => (
        <Link
          key={c.clientId}
          to={`/danisanlar/${c.clientId}#mesajlar`}
          className="card stack conv"
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{c.name}</strong>
            <span className="muted">
              {fmtDate(c.at)}
              {c.unread > 0 && <span className="pill pill-alert"> {c.unread} yeni</span>}
            </span>
          </div>
          <span className="muted">{c.last.length > 120 ? `${c.last.slice(0, 120)}…` : c.last}</span>
        </Link>
      ))}
    </section>
  );
}
