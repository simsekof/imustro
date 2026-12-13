import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { buildWeekItems, KIND_LABEL, type PageRow, type WeekItem } from '../lib/week';
import { useTheme } from '../theme';

interface WeekState {
  title: string;
  seq: number;
  items: WeekItem[];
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
      'seq, enrollment:enrollments(workspace:workspaces(workspace_branding(display_name, primary_color))), week:weeks(title, pages(id, title, position, required, hidden_by_default, day:days(position, offset_days), blocks(type, position, props)))',
    )
    .eq('state', 'open')
    .order('seq', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data?.week) return null;
  const week = data.week as unknown as { title: string; pages: PageRow[] };
  const b = (
    data.enrollment as unknown as { workspace: { workspace_branding: Brand | null } | null } | null
  )?.workspace?.workspace_branding;
  return {
    title: week.title,
    seq: data.seq as number,
    items: buildWeekItems(week.pages),
    brand: b ? { name: b.display_name, color: b.primary_color } : null,
  };
}

export function ThisWeekScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<WeekState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setState(await loadWeek());
      setError(null);
    } catch {
      setError('Şu an yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
          {!state && !refreshing && !error && (
            <Text style={{ color: t.muted }}>
              Henüz açık bir haftan yok. Programın başlayınca burada görünecek.
            </Text>
          )}
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
          onPress={() => {
            /* Sayfa oynatıcı Aşama 2'de */
          }}
        >
          <Text style={[styles.cardTitle, { color: t.text }]}>{item.title}</Text>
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
  cardTitle: { fontSize: 16, fontWeight: '600' },
});
