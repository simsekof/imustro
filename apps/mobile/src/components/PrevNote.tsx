/**
 * Uzman: "Geçen görüşmeden" (yalnız okuma ve dinleme). Kapalı başlar; kapalıyken
 * not gövdesi indirilmez. Metin yalnız bellekte durur, telefona yazılmaz.
 * Sunucu notu yalnız yazan uzmana açar.
 */
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';

interface Ref {
  id: string;
  appointment: { starts_at: string };
}
interface Body {
  body: string;
  audios: { id: string; path: string; seconds: number; created_at: string }[];
}

const opened = new Map<string, Body>();
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PrevNote({
  clientId,
  before,
  inCall,
}: {
  clientId: string;
  before: string;
  /** Görüşme saatiyse sesli notta "danışan duyabilir" uyarısı. */
  inCall?: boolean;
}) {
  const [ref, setRef] = useState<Ref | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<Body | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let alive = true;
    setRef(null);
    setOpen(false);
    setNote(null);
    void supabase
      .from('session_notes')
      .select('id, appointment:appointments!inner(starts_at)')
      .eq('client_id', clientId)
      .eq('has_content', true)
      .lt('appointment.starts_at', before)
      .order('appointment(starts_at)', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setRef((data as unknown as Ref | null) ?? null);
      });
    return () => {
      alive = false;
    };
  }, [clientId, before]);

  useEffect(() => {
    if (!open || !ref || note) return;
    const hit = opened.get(ref.id);
    if (hit) return setNote(hit);
    let alive = true;
    void supabase
      .from('session_notes')
      .select('body, audios:session_note_audio(id, path, seconds, created_at)')
      .eq('id', ref.id)
      .maybeSingle()
      .then(({ data }) => {
        const n = data as Body | null;
        if (!n) return;
        opened.set(ref.id, n);
        if (alive) setNote(n);
      });
    return () => {
      alive = false;
    };
  }, [open, ref, note]);

  if (!ref) return null;
  const day = new Date(ref.appointment.starts_at).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
  });
  const body = note?.body.trim() ?? '';
  const long = body.length > 220 || body.split('\n').length > 4;
  const audios = [...(note?.audios ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <View
      style={{
        marginTop: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#ffffff38',
        backgroundColor: '#ffffff1a',
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', padding: 11 }}
      >
        <Text style={{ color: '#fff', fontWeight: '700', flex: 1 }}>Geçen görüşmeden · {day}</Text>
        <Text style={{ color: '#dbe9e1', fontSize: 16 }}>{open ? '▾' : '›'}</Text>
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 11, paddingBottom: 11, gap: 8 }}>
          {!note ? (
            <Text style={{ color: '#dbe9e1' }}>Yükleniyor…</Text>
          ) : (
            <>
              {!!body && (
                <Text style={{ color: '#fff', lineHeight: 20 }} numberOfLines={more ? 0 : 4}>
                  {body}
                </Text>
              )}
              {long && (
                <Pressable accessibilityRole="button" onPress={() => setMore((m) => !m)}>
                  <Text style={{ color: '#fff', textDecorationLine: 'underline' }}>
                    {more ? 'Daha az göster' : 'Devamını oku'}
                  </Text>
                </Pressable>
              )}
              {audios.length > 0 && inCall && (
                <Text style={{ color: '#dbe9e1', fontSize: 13 }}>
                  Görüşmedeysen danışan duyabilir, kulaklık kullan.
                </Text>
              )}
              {audios.map((a) => (
                <Listen key={a.id} path={a.path} seconds={a.seconds} />
              ))}
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** Ses yalnız "Dinle"ye basınca, kısa ömürlü imzalı adresle iner. */
function Listen({ path, seconds }: { path: string; seconds: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  if (url) return <Player url={url} />;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        void supabase.storage
          .from('session-notes')
          .createSignedUrl(path, 300)
          .then(({ data, error }) => {
            if (error || !data) return setErr(true);
            setUrl(data.signedUrl);
          })
      }
      style={btn}
    >
      <Text style={{ color: '#2f5a48', fontWeight: '700' }}>
        {err ? 'Açılamadı, yeniden dene' : `▶ Dinle · ${mmss(seconds)}`}
      </Text>
    </Pressable>
  );
}

function Player({ url }: { url: string }) {
  const player = useAudioPlayer(url);
  const st = useAudioPlayerStatus(player);
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnız ilk yüklemede kendiliğinden çal
  useEffect(() => {
    player.play();
  }, []);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={st.playing ? 'Duraklat' : 'Dinle'}
      onPress={() => {
        if (st.playing) player.pause();
        else {
          if (st.duration && st.currentTime >= st.duration - 0.5) void player.seekTo(0);
          player.play();
        }
      }}
      style={btn}
    >
      <Text style={{ color: '#2f5a48', fontWeight: '700' }}>
        {st.playing ? 'II Duraklat' : '▶ Dinle'} · {mmss(st.currentTime)} / {mmss(st.duration || 0)}
      </Text>
    </Pressable>
  );
}

const btn = {
  backgroundColor: '#fff',
  borderRadius: 10,
  paddingVertical: 8,
  paddingHorizontal: 12,
  alignSelf: 'flex-start' as const,
};
