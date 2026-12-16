import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, type TextStyle, View } from 'react-native';
import { boldParts, mediaUrl } from '../lib/blockView';
import { mediaBase } from '../lib/media';
import { supabase } from '../lib/supabase';
import type { Theme } from '../theme';

/** Programdaki bir ekranın blokları: telefonda gösterim (ekran ve egzersiz ortak). */
type Props = Record<string, unknown>;
export interface BlockRow {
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

function VideoFile({ uri, poster, t }: { uri: string; poster: string | null; t: Theme }) {
  const player = useVideoPlayer(uri);
  const [started, setStarted] = useState(!poster);
  if (useMissing(uri)) return <Missing what="video" t={t} />;
  if (!started && poster)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Videoyu oynat"
        onPress={() => {
          setStarted(true);
          player.play();
        }}
      >
        <Image source={{ uri: poster }} style={styles.video} />
        <View style={styles.posterPlay}>
          <Text style={styles.posterIcon}>▶</Text>
        </View>
      </Pressable>
    );
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.video} />;
}

function VideoBlock({ props, base, t }: { props: Props; base: string | null; t: Theme }) {
  const uri = mediaUrl(base, props.assetKey);
  if (uri) return <VideoFile uri={uri} poster={mediaUrl(base, props.posterKey)} t={t} />;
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
  const practice = block.type === 'practice' ? String(block.props.programVersionId ?? '') : '';
  const canOpen = !!vid || !!practice;
  const [err, setErr] = useState(false);
  async function open() {
    if (practice) return router.push(`/egzersiz/${practice}`);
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
              : practice
                ? 'Aç →'
                : 'Doldur →'}
      </Text>
    </Pressable>
  );
}

/** Bir ekranın tek bloğu. */
export function BlockView({
  block,
  ctx,
  pageId,
  t,
}: {
  block: BlockRow;
  ctx: BlockContext;
  pageId: string;
  t: Theme;
}) {
  const { base, assigned } = ctx;
  if (block.type === 'text')
    return <Paragraphs md={String(block.props.md ?? '')} style={textStyle(block.props.style, t)} />;
  if (block.type === 'image') return <ImageBlock props={block.props} base={base} t={t} />;
  if (block.type === 'video') return <VideoBlock props={block.props} base={base} t={t} />;
  if (block.type === 'audio') {
    const uri = mediaUrl(base, block.props.assetKey);
    return uri ? <AudioFile uri={uri} title={String(block.props.title ?? '')} t={t} /> : null;
  }
  if (['assessment', 'exercise', 'practice'].includes(block.type))
    return <RefCard block={block} assigned={assigned} pageId={pageId} t={t} />;
  return null;
}

export interface BlockContext {
  base: string | null;
  assigned: Assigned[];
}

/** Bloklar için gereken tek seferlik bilgiler: medya kökü ve danışanın açık form kayıtları. */
export function useBlockContext(blocks: readonly BlockRow[] | null): BlockContext {
  const [ctx, setCtx] = useState<BlockContext>({ base: null, assigned: [] });
  useEffect(() => {
    if (!blocks) return;
    void (async () => {
      const base = blocks.some((b) => ['image', 'video', 'audio'].includes(b.type))
        ? await mediaBase()
        : null;
      const ids = blocks
        .map((b) => b.props.instrumentVersionId)
        .filter((x): x is string => typeof x === 'string');
      let assigned: Assigned[] = [];
      if (ids.length) {
        const { data } = await supabase
          .from('assignments')
          .select(
            'id, instrument_version_id, instrument_version:instrument_versions(instrument:instruments!instrument_versions_instrument_id_fkey(name))',
          )
          .eq('status', 'active')
          .in('instrument_version_id', ids);
        assigned = (
          (data ?? []) as unknown as {
            id: string;
            instrument_version_id: string;
            instrument_version: { instrument: { name: string } | null } | null;
          }[]
        ).map((r) => ({
          id: r.id,
          versionId: r.instrument_version_id,
          name: r.instrument_version?.instrument?.name ?? '',
        }));
      }
      setCtx({ base, assigned });
    })();
  }, [blocks]);
  return ctx;
}

export const styles = StyleSheet.create({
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
  posterPlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterIcon: { color: '#fff', fontSize: 40, textShadowColor: '#000', textShadowRadius: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  playText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
