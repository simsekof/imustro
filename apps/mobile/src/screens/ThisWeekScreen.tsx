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
  title: string;
  seq: number;
  items: WeekItem[];
  /** Bu hafta denemesinde tamamlanan ekranlar. */
  done: Set<string>;
  /** Danışanın kliniği: uygulama içi markalama (tek uygulama, klinik adı ve rengi). */
  brand: { name: string; color: string } | null;
}

interface Brand {
  display_name: string;
  primary_color: string;
}

/**
 * Tek ağ turu: açık hafta + sayfaları + blok türleri birlikte gelir
 * (PostgREST gömülü seçim). Yalnız gereken sütunlar istenir: veri ve pil tasarrufu.
 */
async function loadWeek(): Promise<WeekState | null> {
  const { data, error } = await supabase
    .from('enrollment_weeks')
    .select(
      'id, enrollment_id, seq, enrollment:enrollments(workspace:workspaces(workspace_branding(display_name, primary_color))), week:weeks(title, pages(id, title, position, required, hidden_by_default, day:days(position, offset_days), blocks(type, position, props)))',
    )
    .eq('state', 'open')
    .order('seq', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data?.week) return null;
  const week = data.week as unknown as { title: string; pages: PageRow[] };
  const { data: ev } = await supabase
    .from('journey_events')
    .select('payload')
    .eq('enrollment_id', data.enrollment_id as string)
    .eq('type', 'page.completed')
    .eq('payload->>ewId', data.id as string);
  const b = (
    data.enrollment as unknown as { workspace: { workspace_branding: Brand | null } | null } | null
  )?.workspace?.workspace_branding;
  return {
    title: week.title,
    seq: data.seq as number,
    items: buildWeekItems(week.pages),
    done: new Set((ev ?? []).map((r) => String((r.payload as { pageId?: string }).pageId))),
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

export function ThisWeekScreen() {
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
      const [w, tk] = await Promise.all([loadWeek(), loadTasks()]);
      setState(w);
      setTasks(tk);
      setError(null);
      void refreshReminders(tk);
    } catch {
      setError('Şu an yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Form doldurup geri dönünce "bugün dolduruldu" bilgisi tazelensin.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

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
          {state?.brand && (
            <Text style={[styles.brand, { color: state.brand.color }]}>{state.brand.name}</Text>
          )}
          <Text style={[styles.kicker, { color: t.muted }]}>
            {state ? `${state.seq}. hafta` : 'Bu hafta'}
          </Text>
          <Text style={[styles.title, { color: t.text }]}>{state?.title ?? ' '}</Text>
          {error && <Text style={{ color: t.error }}>{error}</Text>}
          {!state && !refreshing && !error && tasks.tasks.length === 0 && (
            <Text style={{ color: t.muted }}>
              Henüz açık bir haftan yok. Programın başlayınca burada görünecek.
            </Text>
          )}
          {tasks.tasks.length > 0 && (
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
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
          onPress={() => router.push(`/sayfa/${item.pageId}`)}
        >
          <Text style={[styles.cardTitle, { color: t.text }]}>
            {state?.done.has(item.pageId) ? '✓ ' : ''}
            {item.title}
          </Text>
          <Text style={{ color: t.muted }}>
            {item.dayLabel} · {KIND_LABEL[item.kind]}
            {item.minutes ? ` · ${item.minutes} dk` : ''}
          </Text>
        </Pressable>
      )}
      ListFooterComponent={
        state ? (
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
            <Text style={[styles.cardTitle, { color: t.text }]}>Haftanın görüşmesi</Text>
            <Text style={{ color: t.muted }}>
              Randevu ve görüntülü görüşme sonraki aşamalarda eklenecek.
            </Text>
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
});
