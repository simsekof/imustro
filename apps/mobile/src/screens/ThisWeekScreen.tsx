import { resolveSetting, type SettingRecord } from '@imustro/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type AssignmentRow, relativeDay, type Task, toTasks } from '../lib/forms';
import { syncReminders } from '../lib/notifications';
import { planReminders } from '../lib/reminderPlan';
import { supabase } from '../lib/supabase';
import { buildWeekItems, KIND_LABEL, type PageRow, type WeekItem } from '../lib/week';
import { useTheme } from '../theme';

interface WeekState {
  id: string;
  title: string;
  seq: number;
  /** Açık hafta mı (değilse geçmiş hafta: yalnız okunur). */
  open: boolean;
  items: WeekItem[];
  /** Bu hafta denemesinde tamamlanan ekranlar. */
  done: Set<string>;
  past: { id: string; seq: number; title: string }[];
  /** Danışanın kliniği: uygulama içi markalama (tek uygulama, klinik adı ve rengi). */
  brand: { name: string; color: string } | null;
}

interface Brand {
  display_name: string;
  primary_color: string;
}

/**
 * Az ağ turu: hafta + sayfaları + bloklar tek gömülü sorguda; olaylar ve
 * geçmiş haftalar iki küçük sorguda (paralel). Yalnız gereken sütunlar.
 * `weekId` verilirse o hafta (geçmiş) gösterilir; yoksa açık hafta.
 */
async function loadWeek(weekId?: string): Promise<WeekState | null> {
  let q = supabase
    .from('enrollment_weeks')
    .select(
      'id, enrollment_id, seq, state, opened_at, enrollment:enrollments(workspace:workspaces(workspace_branding(display_name, primary_color))), week:weeks(title, pages(id, title, position, required, hidden_by_default, day:days(position, offset_days), blocks(type, position, props)))',
    );
  q = weekId
    ? q.eq('id', weekId)
    : q.eq('state', 'open').order('seq', { ascending: false }).limit(1);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  if (!data?.week) return null;
  const week = data.week as unknown as { title: string; pages: PageRow[] };
  const [ev, past] = await Promise.all([
    supabase
      .from('journey_events')
      .select('type, payload')
      .eq('enrollment_id', data.enrollment_id as string)
      .in('type', ['page.completed', 'page.shown', 'page.skipped']),
    supabase
      .from('enrollment_weeks')
      .select('id, seq, week:weeks(title)')
      .eq('enrollment_id', data.enrollment_id as string)
      .in('state', ['goals_met', 'repeat', 'session_done'])
      .order('seq'),
  ]);
  const ids = (type: string, ewOnly = false) =>
    new Set(
      ((ev.data ?? []) as { type: string; payload: { pageId?: string; ewId?: string } }[])
        .filter((r) => r.type === type && (!ewOnly || r.payload.ewId === data.id))
        .map((r) => String(r.payload.pageId)),
    );
  const b = (
    data.enrollment as unknown as { workspace: { workspace_branding: Brand | null } | null } | null
  )?.workspace?.workspace_branding;
  const open = data.state === 'open';
  return {
    id: data.id as string,
    title: week.title,
    seq: data.seq as number,
    open,
    items: buildWeekItems(week.pages, ids('page.shown'), {
      openedAt: open && data.opened_at ? new Date(data.opened_at as string) : null,
      skipped: ids('page.skipped'),
    }),
    done: ids('page.completed', true),
    past: (
      (past.data ?? []) as unknown as { id: string; seq: number; week: { title: string } | null }[]
    )
      .filter((w) => w.id !== data.id)
      .map((w) => ({ id: w.id, seq: w.seq, title: w.week?.title ?? '' })),
    brand: b ? { name: b.display_name, color: b.primary_color } : null,
  };
}

/** Atanan formlar/ölçekler ve egzersizlerin son kayıt zamanı (iki küçük sorgu, paralel). */
async function loadTasks(): Promise<{
  tasks: Task[];
  last: Record<string, string>;
  workspaceId: string | null;
}> {
  const { data: u } = await supabase.auth.getUser();
  const [a, e] = await Promise.all([
    supabase
      .from('assignments')
      .select(
        'id, workspace_id, reminder, share_with_expert, instrument_version:instrument_versions(id, definition, instrument:instruments!instrument_versions_instrument_id_fkey(id, name, purpose))',
      )
      .eq('status', 'active')
      .eq('client_id', u.user?.id ?? '')
      .not('instrument_version_id', 'is', null),
    supabase.rpc('my_exercise_entries'),
  ]);
  if (a.error) throw a.error;
  const last: Record<string, string> = {};
  for (const r of (e.data ?? []) as { assignment_id: string | null; submitted_at: string }[])
    if (r.assignment_id && !last[r.assignment_id]) last[r.assignment_id] = r.submitted_at;
  const rows = (a.data ?? []) as unknown as (AssignmentRow & { workspace_id: string })[];
  return { tasks: toTasks(rows), last, workspaceId: rows[0]?.workspace_id ?? null };
}

/** Bildirim sınırları (yönetici ayarı; genel > klinik): günlük üst sınır ve sessiz saatler. */
async function notifyLimits(
  workspaceId: string | null,
): Promise<{ maxPerDay: number; quiet: { start: string; end: string } }> {
  const { data } = await supabase
    .from('settings')
    .select('key, scope, workspace_id, scope_ref, value, valid_from, valid_to')
    .in('key', [
      'notifications.max_per_day',
      'notifications.quiet_start',
      'notifications.quiet_end',
    ]);
  const records: SettingRecord[] = (
    (data ?? []) as {
      key: string;
      scope: SettingRecord['scope'];
      workspace_id: string | null;
      scope_ref: string | null;
      value: unknown;
      valid_from: string;
      valid_to: string | null;
    }[]
  ).map((r) => ({
    key: r.key,
    scope: r.scope,
    workspaceId: r.workspace_id,
    scopeId: r.scope_ref,
    value: r.value,
    validFrom: r.valid_from,
    validTo: r.valid_to,
  }));
  const ctx = { at: new Date(), workspaceId, expertId: null };
  return {
    maxPerDay: resolveSetting('notifications.max_per_day', records, ctx).value,
    quiet: {
      start: resolveSetting('notifications.quiet_start', records, ctx).value,
      end: resolveSetting('notifications.quiet_end', records, ctx).value,
    },
  };
}

/** Telefondaki yerel hatırlatmaları güncel atamalara göre yeniden kurar. */
async function refreshReminders(t: Awaited<ReturnType<typeof loadTasks>>) {
  const inputs = t.tasks
    .filter((k) => k.purpose === 'exercise')
    .map((k) => ({
      assignmentId: k.assignmentId,
      reminder: k.reminder,
      lastEntry: t.last[k.assignmentId] ?? null,
    }));
  const limits = inputs.some((i) => i.reminder && i.reminder.mode !== 'none')
    ? await notifyLimits(t.workspaceId)
    : { maxPerDay: 0, quiet: undefined };
  await syncReminders(
    planReminders(inputs, { now: new Date(), maxPerDay: limits.maxPerDay, quiet: limits.quiet }),
  );
}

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
        await supabase.rpc('sync_weeks');
        const [w, tk] = await Promise.all([loadWeek(), loadTasks()]);
        setState(w);
        setTasks(tk);
        void refreshReminders(tk);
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
              <Text style={[styles.section, { color: t.text }]}>Egzersizlerim ve formlarım</Text>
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
              {state && (
                <Text style={[styles.section, { color: t.text }]}>Bu haftanın içeriği</Text>
              )}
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
                <Text style={[styles.section, { color: t.text }]}>Geçmiş haftalar</Text>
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

const styles = StyleSheet.create({
  list: { paddingHorizontal: 16, gap: 10 },
  header: { gap: 4, marginBottom: 8 },
  brand: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  kicker: { fontSize: 14 },
  title: { fontSize: 24, fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 4 },
  tasks: { gap: 10, marginTop: 12 },
  section: { fontSize: 18, fontWeight: '600', marginTop: 4 },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  progress: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
});
