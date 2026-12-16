import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextStyle,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { boldParts, mediaUrl } from '../lib/blockView';
import { mediaBase } from '../lib/media';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';

type Props = Record<string, unknown>;
interface BlockRow {
  type: string;
  position: number;
  props: Props;
}
/** Atanmış form/ölçek: bloktaki sürüm kimliğiyle eşleşir. */
interface Assigned {
  id: string;
  versionId: string;
  name: string;
}

const SIZE = { s: 14, m: 16, l: 20, xl: 26 } as const;
const ALIGN = { start: 'left', center: 'center', end: 'right' } as const;

function textStyle(style: unknown, t: Theme): TextStyle {
  const s = (style ?? {}) as {
    align?: keyof typeof ALIGN;
    size?: keyof typeof SIZE;
    font?: string;
  };
  return {
    color: t.text,
    fontSize: SIZE[s.size ?? 'm'],
    lineHeight: SIZE[s.size ?? 'm'] * 1.45,
    textAlign: ALIGN[s.align ?? 'start'],
    fontWeight: s.size === 'xl' || s.font === 'display' ? '700' : '400',
    fontFamily: s.font === 'serif' ? 'serif' : undefined,
  };
}

function Paragraphs({ md, style }: { md: string; style: TextStyle }) {
  return (
    <View style={{ gap: 10 }}>
      {md
        .split(/\n\s*\n/)
        .filter((p) => p.trim())
        .map((para, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: paragraflar yalnız sırayla değişir
          <Text key={i} style={style}>
            {boldParts(para).map((p, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: parçalar sabit sırada
              <Text key={j} style={p.b ? { fontWeight: '700' } : undefined}>
                {p.t}
              </Text>
            ))}
          </Text>
        ))}
    </View>
  );
}

function ImageBlock({ props, base, t }: { props: Props; base: string | null; t: Theme }) {
  const uri = mediaUrl(base, props.assetKey);
  const [ratio, setRatio] = useState(4 / 3);
  if (!uri) return null;
  const overlay = props.overlay as { md?: string; style?: unknown } | undefined;
  return (
    <View style={[styles.media, { backgroundColor: t.line }]}>
      <Image
        source={{ uri }}
        accessibilityLabel={String(props.alt ?? '')}
        onLoad={(e) => {
          const { width, height } = e.nativeEvent.source;
          if (width && height) setRatio(width / height);
        }}
        style={{
          width: '100%',
          aspectRatio: ratio,
          opacity: (typeof props.opacity === 'number' ? props.opacity : 100) / 100,
        }}
      />
      {overlay?.md ? (
        <View style={styles.overlay}>
          <Paragraphs md={overlay.md} style={textStyle(overlay.style, t)} />
        </View>
      ) : null}
    </View>
  );
}

/** Dosya depoda yoksa oynatıcı sessizce boş kalır: önce kısa bir HEAD isteğiyle bakılır. */
function useMissing(uri: string): boolean {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    fetch(uri, { method: 'HEAD' })
      .then((r) => setMissing(!r.ok))
      .catch(() => setMissing(true));
  }, [uri]);
  return missing;
}

function Missing({ what, t }: { what: string; t: Theme }) {
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
      <Text style={{ color: t.muted }}>Bu {what} şu an açılamıyor.</Text>
    </View>
  );
}

function VideoFile({ uri, t }: { uri: string; t: Theme }) {
  const player = useVideoPlayer(uri);
  if (useMissing(uri)) return <Missing what="video" t={t} />;
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.video} />;
}

function VideoBlock({ props, base, t }: { props: Props; base: string | null; t: Theme }) {
  const uri = mediaUrl(base, props.assetKey);
  if (uri) return <VideoFile uri={uri} t={t} />;
  if (typeof props.embedUrl !== 'string') return null;
  const url = props.embedUrl;
  // YouTube/Vimeo kendi uygulamasında açılır: ek oynatıcı ve maliyet yok.
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => void Linking.openURL(url)}
      style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
    >
      <Text style={[styles.cardTitle, { color: t.text }]}>▶ Videoyu izle</Text>
      <Text style={{ color: t.muted }}>
        {url.includes('vimeo') ? 'Vimeo' : 'YouTube'}'da açılır
      </Text>
    </Pressable>
  );
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function AudioFile({ uri, title, t }: { uri: string; title: string; t: Theme }) {
  const player = useAudioPlayer(uri);
  const st = useAudioPlayerStatus(player);
  if (useMissing(uri)) return <Missing what="ses" t={t} />;
  return (
    <View style={[styles.card, styles.row, { backgroundColor: t.surface, borderColor: t.line }]}>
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
        style={[styles.play, { backgroundColor: t.accent }]}
      >
        <Text style={styles.playText}>{st.playing ? 'II' : '▶'}</Text>
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={[styles.cardTitle, { color: t.text }]}>{title || 'Ses'}</Text>
        <Text style={{ color: t.muted }}>
          {mmss(st.currentTime)} / {mmss(st.duration || 0)}
        </Text>
      </View>
    </View>
  );
}

function RefCard({
  block,
  assigned,
  pageId,
  t,
}: {
  block: BlockRow;
  assigned: Assigned[];
  pageId: string;
  t: Theme;
}) {
  const vid = String(block.props.instrumentVersionId ?? '');
  const a = assigned.find((x) => x.versionId === vid);
  const canOpen = !!vid && block.type !== 'practice';
  const [err, setErr] = useState(false);
  async function open() {
    // Kayıt yoksa sunucu açar (programdaki form uzman ataması beklemez).
    const id =
      a?.id ??
      (await supabase.rpc('open_page_form', { p_page_id: pageId, p_version_id: vid })).data;
    if (typeof id === 'string') router.push(`/form/${id}`);
    else setErr(true);
  }
  const label =
    block.type === 'assessment' ? 'Kısa test' : block.type === 'practice' ? 'Egzersiz' : 'Form';
  const prompt = typeof block.props.prompt === 'string' ? block.props.prompt : '';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={!canOpen}
      onPress={() => void open()}
      style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
    >
      <Text style={{ color: t.muted }}>{label}</Text>
      <Text style={[styles.cardTitle, { color: t.text }]}>{a?.name ?? label}</Text>
      {!!prompt && <Text style={{ color: t.text }}>{prompt}</Text>}
      <Text style={{ color: canOpen ? t.accent : t.muted, fontWeight: '600' }}>
        {err
          ? 'Şu an açılamadı, yeniden dene.'
          : !canOpen
            ? 'Yakında buradan açılacak.'
            : block.type === 'assessment'
              ? 'Başla →'
              : 'Doldur →'}
      </Text>
    </Pressable>
  );
}

/** Programın bir ekranı: bloklar sırayla, en altta "Tamamladım". */
export function PageScreen({ pageId }: { pageId: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<{ title: string; blocks: BlockRow[] } | null>(null);
  const [assigned, setAssigned] = useState<Assigned[]>([]);
  const [base, setBase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data, error: e } = await supabase
        .from('pages')
        .select('title, blocks(type, position, props)')
        .eq('id', pageId)
        .single();
      if (e || !data) return setError('Ekran yüklenemedi.');
      const blocks = ((data.blocks ?? []) as BlockRow[]).sort((a, b) => a.position - b.position);
      setPage({ title: data.title as string, blocks });
      if (blocks.some((b) => ['image', 'video', 'audio'].includes(b.type)))
        setBase(await mediaBase());
      const ids = blocks
        .map((b) => b.props.instrumentVersionId)
        .filter((x): x is string => typeof x === 'string');
      if (ids.length) {
        const { data: a } = await supabase
          .from('assignments')
          .select(
            'id, instrument_version_id, instrument_version:instrument_versions(instrument:instruments!instrument_versions_instrument_id_fkey(name))',
          )
          .eq('status', 'active')
          .in('instrument_version_id', ids);
        setAssigned(
          (
            (a ?? []) as unknown as {
              id: string;
              instrument_version_id: string;
              instrument_version: { instrument: { name: string } | null } | null;
            }[]
          ).map((r) => ({
            id: r.id,
            versionId: r.instrument_version_id,
            name: r.instrument_version?.instrument?.name ?? '',
          })),
        );
      }
    })();
  }, [pageId]);

  async function done() {
    setBusy(true);
    const { error: e } = await supabase.rpc('complete_page', { p_page_id: pageId });
    setBusy(false);
    if (e) return setError('Kaydedilemedi, yeniden dene.');
    router.back();
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.body,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
        <Text style={{ color: t.accent, fontSize: 16 }}>‹ Bu hafta</Text>
      </Pressable>
      {!page && !error && <ActivityIndicator />}
      {page && <Text style={[styles.title, { color: t.text }]}>{page.title}</Text>}
      {page?.blocks.map((b) => {
        const key = `${b.type}-${b.position}`;
        if (b.type === 'text')
          return (
            <Paragraphs
              key={key}
              md={String(b.props.md ?? '')}
              style={textStyle(b.props.style, t)}
            />
          );
        if (b.type === 'image') return <ImageBlock key={key} props={b.props} base={base} t={t} />;
        if (b.type === 'video') return <VideoBlock key={key} props={b.props} base={base} t={t} />;
        if (b.type === 'audio') {
          const uri = mediaUrl(base, b.props.assetKey);
          return uri ? (
            <AudioFile key={key} uri={uri} title={String(b.props.title ?? '')} t={t} />
          ) : null;
        }
        return <RefCard key={key} block={b} assigned={assigned} pageId={pageId} t={t} />;
      })}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {page && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void done()}
          style={[styles.done, { backgroundColor: t.accent, opacity: busy ? 0.6 : 1 }]}
        >
          <Text style={styles.doneText}>Tamamladım</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, gap: 14 },
  title: { fontSize: 24, fontWeight: '600' },
  media: { borderRadius: 12, overflow: 'hidden' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    padding: 16,
  },
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, backgroundColor: '#000' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  playText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  done: { borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
  doneText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
