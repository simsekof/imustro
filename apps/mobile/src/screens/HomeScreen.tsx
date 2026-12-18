import Ionicons from '@expo/vector-icons/Ionicons';
import { moodOptions } from '@imustro/shared';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { G } from '../components/Agenda';
import { JoinButton } from '../components/CallCard';
import { MoodSheet } from '../components/MoodSheet';
import {
  type Appt,
  fmtShort,
  fmtTime,
  fmtWhen,
  loadAppointments,
  nextScheduled,
  untilText,
} from '../lib/appointments';
import { refreshApptReminders } from '../lib/apptReminders';
import { loadOpenRequests } from '../lib/booking';
import { callSoon } from '../lib/call';
import {
  loadMe,
  loadSettings,
  loadTasks,
  loadWeek,
  maybeRefreshReminders,
  syncWeeks,
} from '../lib/clientData';
import type { Task } from '../lib/forms';
import {
  greeting,
  type HomeCounts,
  homeCounts,
  moodCardVisible,
  type TileKind,
  tileSubtitle,
  widgetSnapshot,
} from '../lib/home';
import { useMode } from '../lib/mode';
import { getPrefs } from '../lib/prefs';
import { pushWidget, rememberAppt, rememberCounts } from '../lib/widget';
import { type Theme, useTheme } from '../theme';

interface HomeState {
  name: string;
  brand: { name: string; color: string } | null;
  counts: HomeCounts;
  moodEnabled: boolean;
  moods: ReturnType<typeof moodOptions>;
  prompt: string;
  shareDefault: boolean;
  next: Appt | null;
  /** Uzmanın görüşme öncesi gönderdiği, henüz doldurulmamış formlar. */
  before: Task[];
  /** Uzmanın önerdiği, danışanın yanıtını bekleyen saatler. */
  offers: number;
}

const TILES: {
  kind: TileKind;
  title: string;
  icon: 'play-outline' | 'heart-outline' | 'create-outline' | 'bar-chart-outline';
  tint: string;
  ink: string;
}[] = [
  { kind: 'program', title: 'Program', icon: 'play-outline', tint: '#e3eee8', ink: '#3d6b5a' },
  { kind: 'exercise', title: 'Egzersiz', icon: 'heart-outline', tint: '#fdecdf', ink: '#b5653a' },
  { kind: 'homework', title: 'Ödev', icon: 'create-outline', tint: '#f3ead0', ink: '#8a6d1c' },
  { kind: 'scale', title: 'Ölçek', icon: 'bar-chart-outline', tint: '#e2eaf5', ink: '#3f6290' },
];

const TILE_ROUTE = {
  program: '/program',
  exercise: '/liste/egzersiz',
  homework: '/liste/odev',
  scale: '/liste/olcek',
} as const;

export function HomeScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ duygu?: string }>();
  const [s, setS] = useState<HomeState | null>(null);
  const [lastCall, setLastCall] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { me } = useMode();

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await syncWeeks();
      const [who, w, tk, prefs, appts, reqs] = await Promise.all([
        loadMe(),
        loadWeek(),
        loadTasks(),
        getPrefs(),
        me
          ? loadAppointments({
              as: 'client',
              me,
              from: new Date(Date.now() - 3 * 3_600_000),
              limit: 20,
            })
          : Promise.resolve([] as Appt[]),
        me ? loadOpenRequests('client', me).catch(() => []) : Promise.resolve([]),
      ]);
      const get = await loadSettings(who.workspaceId);
      const next = nextScheduled(appts);
      const apptText = next ? fmtShort(next.starts_at) : null;
      const counts = homeCounts(w, tk.tasks, tk.last, new Date());
      const moods = moodOptions(get('client_app.moods'));
      const moodEnabled = get('client_app.mood_enabled');
      setS({
        name: who.name,
        brand: w?.brand ?? null,
        counts,
        moodEnabled,
        moods,
        prompt: get('client_app.mood_prompt'),
        shareDefault: get('client_app.mood_share_default'),
        next,
        before: tk.tasks.filter((k) => k.appointmentId && k.done === 0),
        offers: reqs.filter((r) => r.requested_by === 'expert').length,
      });
      // Tarayıcıdaki görüşmeden "Uygulamaya dön"e basmadan döndüyse bitiş ekranına yol.
      const lc = prefs.lastCall;
      setLastCall(
        lc &&
          Date.now() - Date.parse(lc.at) > 5 * 60_000 &&
          Date.now() - Date.parse(lc.at) < 86_400_000
          ? lc.id
          : null,
      );
      setError(null);
      rememberCounts(counts);
      rememberAppt(apptText);
      void pushWidget(widgetSnapshot(prefs.widget, moods, counts, moodEnabled, apptText));
      // Görüşme hatırlatmaları (danışan + uzman rolü birlikte) ayrı modülde yenilenir.
      void refreshApptReminders();
      void maybeRefreshReminders(tk, w);
    } catch {
      setError('Şu an yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, [me]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // Widget'taki bir yüze dokununca: imustro://?duygu=sad
  useEffect(() => {
    if (params.duygu && s?.moods.some((m) => m.key === params.duygu)) {
      setOpen(params.duygu);
      router.setParams({ duygu: undefined });
    }
  }, [params.duygu, s?.moods]);

  function emergency() {
    Alert.alert(
      'Acil durum',
      'Kendine ya da bir başkasına zarar verme tehlikesi varsa hemen 112 Acil Çağrı Merkezi’ni ara.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: '112’yi ara',
          style: 'destructive',
          onPress: () => void Linking.openURL('tel:112'),
        },
      ],
    );
  }

  const showMood = !!s && moodCardVisible(s.moodEnabled, s.moods.length);
  return (
    <>
      <ScrollView
        style={{ backgroundColor: t.bg }}
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 16 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        <View style={styles.top}>
          <View style={{ flex: 1 }}>
            {s?.brand && (
              <Text style={[styles.brand, { color: s.brand.color }]}>{s.brand.name}</Text>
            )}
            <Text style={{ color: t.muted, fontSize: 14 }}>{greeting(new Date())}</Text>
            <Text style={[styles.hello, { color: t.text }]}>
              {s?.name ? `Merhaba ${s.name}` : 'Merhaba'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Acil durum"
            onPress={emergency}
            style={styles.sos}
            hitSlop={8}
          >
            <Text style={styles.sosText}>Acil</Text>
          </Pressable>
        </View>

        {error && <Text style={{ color: t.error }}>{error}</Text>}

        {lastCall && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/gorusme-bitti', params: { r: lastCall } })}
            style={[styles.card, { backgroundColor: t.surface, borderColor: t.accent }]}
          >
            <Text style={[styles.cardTitle, { color: t.text }]}>Görüşmen nasıl geçti?</Text>
            <Text style={{ color: t.accent }}>Nasıl hissettiğini yazabilirsin ›</Text>
          </Pressable>
        )}
        {s?.next && callSoon(s.next) && (
          <View style={[styles.card, { backgroundColor: G, borderColor: G }]}>
            <View style={styles.cardHead}>
              <Text style={{ color: '#dbe9e1', fontSize: 14 }}>
                {untilText(s.next.starts_at) === 'şimdi'
                  ? 'Görüşmen başladı'
                  : `Görüşmen ${untilText(s.next.starts_at)}`}
              </Text>
              <Text style={{ color: '#dbe9e1', fontSize: 14 }}>{s.next.duration_min} dk</Text>
            </View>
            <Text style={{ color: '#fff', fontSize: 21, fontWeight: '700' }}>
              {fmtTime(s.next.starts_at)}
              {s.next.expert?.display_name ? ` · ${s.next.expert.display_name}` : ''}
            </Text>
            <JoinButton appt={s.next} />
            {s.moodEnabled && (
              // Görüşmeden önce kendi notlarına göz atması seansı daha verimli kılar.
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/duygular')}
                style={styles.moodLink}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>
                  Duygu Kartlarına Göz At ›
                </Text>
              </Pressable>
            )}
          </View>
        )}
        {s?.next && !callSoon(s.next) && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/randevu')}
            style={[styles.card, { backgroundColor: t.accentSoft, borderColor: t.accent }]}
          >
            <Text style={{ color: t.muted, fontSize: 13 }}>Sıradaki görüşmen</Text>
            <Text style={[styles.cardTitle, { color: t.text }]}>
              {fmtWhen(s.next.starts_at)} · {s.next.duration_min} dk
            </Text>
            <Text style={{ color: t.accent }}>
              {s.next.expert?.display_name ? `${s.next.expert.display_name} · ` : ''}Ertele ya da
              iptal et ›
            </Text>
          </Pressable>
        )}

        {s && s.offers > 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/randevu')}
            style={[styles.card, { backgroundColor: t.accentSoft, borderColor: t.accent }]}
          >
            <Text style={[styles.cardTitle, { color: t.text }]}>
              Uzmanın sana yeni bir saat önerdi
            </Text>
            <Text style={{ color: t.accent }}>Kabul et ya da başka saat seç ›</Text>
          </Pressable>
        )}

        {s && s.before.length > 0 && (
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.accent }]}>
            <Text style={[styles.cardTitle, { color: t.text }]}>Görüşmenden önce doldur</Text>
            <Text style={{ color: t.muted, fontSize: 14 }}>
              Uzmanın seni daha iyi tanımak için {s.before.length > 1 ? 'bu formları' : 'bu formu'}{' '}
              gönderdi. Yanıtlarını yalnız uzmanın görür.
            </Text>
            {s.before.map((k) => (
              <Pressable
                key={k.assignmentId}
                accessibilityRole="button"
                onPress={() =>
                  router.push({ pathname: '/form/[id]', params: { id: k.assignmentId } })
                }
                style={[styles.beforeRow, { borderColor: t.line }]}
              >
                <Text style={{ color: t.text, fontWeight: '600', flex: 1 }}>{k.name}</Text>
                <Text style={{ color: t.accent, fontWeight: '700' }}>Başla ›</Text>
              </Pressable>
            ))}
          </View>
        )}

        {showMood && s && (
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
            <Text style={[styles.cardTitle, { color: t.text }]}>Duygu Kartları</Text>
            <View style={styles.moods}>
              {s.moods.map((m) => (
                <Pressable
                  key={m.key}
                  accessibilityRole="button"
                  accessibilityLabel={m.label}
                  onPress={() => setOpen(m.key)}
                  style={[styles.mood, { borderColor: t.line, backgroundColor: t.surface }]}
                >
                  <Text style={{ fontSize: 28 }}>{m.emoji}</Text>
                  <Text style={{ color: t.muted, fontSize: 12 }}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
            {saved && (
              <Text style={{ color: t.accent, fontWeight: '600' }}>
                Kaydedildi. Notlarına Menü › Duygu Kartları’ndan ulaşabilirsin.
              </Text>
            )}
          </View>
        )}

        <View style={styles.grid}>
          {TILES.map((tile) => (
            <Tile
              key={tile.kind}
              tile={tile}
              counts={s?.counts ?? null}
              next={s?.counts.next === tile.kind}
              t={t}
            />
          ))}
        </View>
      </ScrollView>
      {s && (
        <MoodSheet
          mood={open}
          moods={s.moods}
          prompt={s.prompt}
          shareDefault={s.shareDefault}
          t={t}
          onClose={(ok) => {
            setOpen(null);
            setSaved(ok);
          }}
        />
      )}
    </>
  );
}

function Tile({
  tile,
  counts,
  next,
  t,
}: {
  tile: (typeof TILES)[number];
  counts: HomeCounts | null;
  next: boolean;
  t: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(TILE_ROUTE[tile.kind])}
      style={[
        styles.tile,
        {
          backgroundColor: t.surface,
          borderColor: next ? t.accent : t.line,
          borderWidth: next ? 2 : 1,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: tile.tint }]}>
        <Ionicons name={tile.icon} color={tile.ink} size={17} />
      </View>
      <Text style={[styles.tileTitle, { color: t.text }]}>{tile.title}</Text>
      <Text style={{ color: next ? t.accent : t.muted, fontSize: 13 }}>
        {counts ? tileSubtitle(tile.kind, counts) : ' '}
        {next ? ' · Sıradaki' : ''}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  brand: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  hello: { fontSize: 28, fontWeight: '800', marginTop: 2 },
  sos: {
    backgroundColor: '#fde8e8',
    borderColor: '#f3c4c4',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginTop: 4,
  },
  sosText: { color: '#b3261e', fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  moods: { flexDirection: 'row', gap: 8 },
  mood: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 10,
    gap: 2,
  },
  moodLink: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#ffffff33',
    alignItems: 'center',
  },
  beforeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 8,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { width: '47.5%', borderRadius: 16, padding: 14, minHeight: 118, gap: 4 },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  tileTitle: { fontSize: 17, fontWeight: '700' },
});
