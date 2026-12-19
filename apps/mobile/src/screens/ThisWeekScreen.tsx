import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  loadTasks,
  loadWeek,
  maybeRefreshReminders,
  syncWeeks,
  type WeekState,
} from '../lib/clientData';
import { relativeDay, type Task } from '../lib/forms';
import { KIND_LABEL } from '../lib/week';
import { useTheme } from '../theme';

export function ThisWeekScreen({ weekId }: { weekId?: string } = {}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<WeekState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tasks, setTasks] = useState<{ tasks: Task[]; last: Record<string, string> }>({
    tasks: [],
    last: {},
  });

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (weekId) {
        setState(await loadWeek(weekId));
      } else {
        // Takvimle açılan programlarda süresi gelen hafta burada açılır (sunucuda zamanlayıcı yok).
        await syncWeeks();
        const [w, tk] = await Promise.all([loadWeek(), loadTasks()]);
        setState(w);
        setTasks(tk);
        void maybeRefreshReminders(tk, w);
      }
      setError(null);
    } catch {
      setError('Şu an yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, [weekId]);

  // Form doldurup geri dönünce "bugün dolduruldu" bilgisi tazelensin.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const open = (state?.items ?? []).filter((i) => i.opensIn === 0);
  const order = open.map((i) => i.pageId);
  const done = (state?.items ?? []).filter((i) => state?.done.has(i.pageId)).length;
  const nextId = state?.open ? open.find((i) => !state.done.has(i.pageId))?.pageId : undefined;

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.list,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
      ]}
      data={state?.items ?? []}
      keyExtractor={(i) => i.pageId}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      ListHeaderComponent={
        <View style={styles.header}>
          {weekId && (
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
              <Text style={{ color: t.accent, fontSize: 16 }}>‹ Bu hafta</Text>
            </Pressable>
          )}
          {state?.brand && (
            <Text style={[styles.brand, { color: state.brand.color }]}>{state.brand.name}</Text>
          )}
          <Text style={[styles.kicker, { color: t.muted }]}>
            {state ? `${state.seq}. hafta` : 'Bu hafta'}
          </Text>
          <Text style={[styles.title, { color: t.text }]}>{state?.title ?? ' '}</Text>
          {state && state.items.length > 0 && (
            <View style={styles.progressRow}>
              <View style={[styles.progress, { backgroundColor: t.line }]}>
                <View
                  style={{
                    width: `${Math.round((100 * done) / state.items.length)}%`,
                    height: '100%',
                    backgroundColor: t.accent,
                  }}
                />
              </View>
              <Text style={{ color: t.muted }}>
                {done} / {state.items.length}
              </Text>
            </View>
          )}
          {error && <Text style={{ color: t.error }}>{error}</Text>}
          {!state && !refreshing && !error && tasks.tasks.length === 0 && (
            <Text style={{ color: t.muted }}>
              Henüz açık bir haftan yok. Programın başlayınca burada görünecek.
            </Text>
          )}
          {!weekId && tasks.tasks.length > 0 && (
            <View style={styles.tasks}>
              <SectionHeader icon="create-outline" label="Egzersizlerim ve formlarım" />
              {tasks.tasks.map((k) => {
                const last = tasks.last[k.assignmentId];
                return (
                  <Pressable
                    key={k.assignmentId}
                    accessibilityRole="button"
                    onPress={() => router.push(`/form/${k.assignmentId}`)}
                    style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
                  >
                    <Text style={[styles.cardTitle, { color: t.text }]}>{k.name}</Text>
                    <Text style={{ color: t.muted }}>
                      {k.purpose === 'exercise' ? 'Egzersiz' : 'Kısa test'}
                      {last ? ` · son kayıt ${relativeDay(last)}` : ' · henüz doldurulmadı'}
                    </Text>
                  </Pressable>
                );
              })}
              {state && <SectionHeader icon="book-outline" label="Bu haftanın içeriği" />}
            </View>
          )}
        </View>
      }
      renderItem={({ item }) => {
        const locked = item.opensIn > 0;
        const isNext = item.pageId === nextId;
        return (
          <Pressable
            accessibilityRole="button"
            disabled={locked}
            style={[
              styles.card,
              {
                backgroundColor: t.surface,
                borderColor: isNext ? t.accent : t.line,
                opacity: locked ? 0.55 : 1,
              },
            ]}
            onPress={() =>
              router.push(
                `/sayfa/${item.pageId}?sira=${order.join(',')}${state?.open ? '' : '&salt=1'}`,
              )
            }
          >
            {isNext && <Text style={{ color: t.accent, fontWeight: '600' }}>Sıradaki</Text>}
            <Text style={[styles.cardTitle, { color: t.text }]}>
              {state?.done.has(item.pageId) ? '✓ ' : ''}
              {item.title}
            </Text>
            <Text style={{ color: t.muted }}>
              {item.dayLabel} · {KIND_LABEL[item.kind]}
              {item.minutes ? ` · ${item.minutes} dk` : ''}
              {locked
                ? ` · ${item.opensIn === 1 ? 'yarın' : `${item.opensIn} gün sonra`} açılır`
                : ''}
            </Text>
          </Pressable>
        );
      }}
      ListFooterComponent={
        state ? (
          <View style={styles.tasks}>
            {state.open && (
              <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
                <Text style={[styles.cardTitle, { color: t.text }]}>Haftanın görüşmesi</Text>
                <Text style={{ color: t.muted }}>
                  Randevu ve görüntülü görüşme sonraki aşamalarda eklenecek.
                </Text>
              </View>
            )}
            {!weekId && state.past.length > 0 && (
              <>
                <SectionHeader icon="time-outline" label="Geçmiş haftalar" />
                {state.past.map((w) => (
                  <Pressable
                    key={w.id}
                    accessibilityRole="button"
                    onPress={() => router.push(`/hafta/${w.id}`)}
                    style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
                  >
                    <Text style={[styles.cardTitle, { color: t.text }]}>
                      {w.seq}. hafta · {w.title}
                    </Text>
                  </Pressable>
                ))}
              </>
            )}
          </View>
        ) : undefined
      }
    />
  );
}

/** Bölüm başlığı: tam genişlikte yumuşak şerit, altındaki kartlardan kolayca ayrılır. */
function SectionHeader({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="header" style={[styles.section, { backgroundColor: t.accentSoft }]}>
      <Ionicons name={icon} size={18} color={t.accentDeep} />
      <Text style={[styles.sectionText, { color: t.accentDeep }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 16, gap: 10 },
  header: { gap: 4, marginBottom: 8 },
  brand: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  kicker: { fontSize: 14 },
  title: { fontSize: 24, fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 4 },
  tasks: { gap: 10, marginTop: 12 },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 14,
    marginBottom: -2,
  },
  sectionText: { fontSize: 17, fontWeight: '700' },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  progress: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
});
