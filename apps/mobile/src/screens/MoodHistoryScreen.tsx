import { isMoodKey, MOOD_CATALOG } from '@imustro/shared';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { relativeDay } from '../lib/forms';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

interface Row {
  id: string;
  mood: string;
  note: string;
  shared: boolean;
  created_at: string;
}

/** Danışanın kendi duygu notları: paylaşımı açıp kapatabilir ya da silebilir. */
export function MoodHistoryScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    const { data } = await supabase
      .from('mood_entries')
      .select('id, mood, note, shared, created_at')
      .eq('client_id', u.user?.id ?? '')
      .order('created_at', { ascending: false })
      .limit(100);
    setRows((data ?? []) as Row[]);
    setLoaded(true);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function setShared(id: string, shared: boolean) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, shared } : r)));
    const { error } = await supabase.from('mood_entries').update({ shared }).eq('id', id);
    if (error) void load();
  }

  function remove(id: string) {
    Alert.alert('Not silinsin mi?', 'Bu işlem geri alınamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: async () => {
          await supabase.from('mood_entries').delete().eq('id', id);
          void load();
        },
      },
    ]);
  }

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
      ]}
      data={rows}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={
        <View style={{ gap: 6, marginBottom: 6 }}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
            <Text style={{ color: t.accent, fontSize: 16 }}>‹ Menü</Text>
          </Pressable>
          <Text style={[styles.title, { color: t.text }]}>Duygu notlarım</Text>
          <Text style={{ color: t.muted }}>Uzmanın yalnız paylaştığın notları görür.</Text>
          {loaded && rows.length === 0 && (
            <Text style={{ color: t.muted, marginTop: 8 }}>Henüz bir not yazmadın.</Text>
          )}
        </View>
      }
      renderItem={({ item }) => {
        const m = isMoodKey(item.mood) ? MOOD_CATALOG[item.mood] : null;
        return (
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}>
            <View style={styles.row}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: '700', flex: 1 }}>
                {m ? `${m.emoji} ${m.label}` : item.mood}
                <Text style={{ color: t.muted, fontWeight: '400' }}>
                  {' '}
                  · {relativeDay(item.created_at)}
                </Text>
              </Text>
              <Pressable onPress={() => remove(item.id)} hitSlop={10} accessibilityRole="button">
                <Text style={{ color: t.muted }}>Sil</Text>
              </Pressable>
            </View>
            {!!item.note && <Text style={{ color: t.text, lineHeight: 20 }}>{item.note}</Text>}
            <View
              style={[styles.row, { borderTopWidth: 1, borderTopColor: t.line, paddingTop: 8 }]}
            >
              <Text style={{ color: t.muted, flex: 1 }}>Uzmanımla paylaşıldı</Text>
              <Switch
                value={item.shared}
                onValueChange={(v) => void setShared(item.id, v)}
                trackColor={{ true: t.accent }}
                accessibilityLabel="Uzmanımla paylaşıldı"
              />
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, gap: 10 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
