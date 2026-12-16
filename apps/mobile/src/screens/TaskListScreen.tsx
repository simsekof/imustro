import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadTasks, loadWeek } from '../lib/clientData';
import { relativeDay } from '../lib/forms';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

export type ListKind = 'egzersiz' | 'odev' | 'olcek';

const TITLE: Record<ListKind, string> = {
  egzersiz: 'Egzersizlerim',
  odev: 'Ödevlerim',
  olcek: 'Ölçeklerim',
};
const EMPTY: Record<ListKind, string> = {
  egzersiz: 'Bu hafta egzersiz yok.',
  odev: 'Şu an bekleyen ödevin yok.',
  olcek: 'Şu an bekleyen ölçeğin yok.',
};

interface Item {
  id: string;
  title: string;
  sub: string;
  href: `/egzersiz/${string}` | `/form/${string}`;
}

/** Ana ekrandaki kutulardan açılan tür listesi. */
export function TaskListScreen({ kind }: { kind: ListKind }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (kind === 'egzersiz') {
      const w = await loadWeek();
      const ids = w?.open ? w.practices.map((p) => p.versionId) : [];
      const { data } = ids.length
        ? await supabase
            .from('program_versions')
            .select('id, program:programs!program_versions_program_id_fkey(name)')
            .in('id', ids)
        : { data: [] };
      const names = new Map(
        ((data ?? []) as unknown as { id: string; program: { name: string } | null }[]).map((r) => [
          r.id,
          r.program?.name ?? 'Egzersiz',
        ]),
      );
      setItems(
        ids.map((id) => ({
          id,
          title: names.get(id) ?? 'Egzersiz',
          sub: 'Bu haftanın egzersizi',
          href: `/egzersiz/${id}`,
        })),
      );
    } else {
      const { tasks, last } = await loadTasks();
      const purpose = kind === 'odev' ? 'exercise' : 'assessment';
      setItems(
        tasks
          .filter((k) => k.purpose === purpose)
          .map((k) => ({
            id: k.assignmentId,
            title: k.name,
            sub: last[k.assignmentId]
              ? `Son kayıt ${relativeDay(last[k.assignmentId] as string)}`
              : 'Henüz doldurulmadı',
            href: `/form/${k.assignmentId}`,
          })),
      );
    }
    setLoaded(true);
  }, [kind]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
      ]}
      data={items}
      keyExtractor={(i) => i.id}
      ListHeaderComponent={
        <View style={{ gap: 6, marginBottom: 6 }}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
            <Text style={{ color: t.accent, fontSize: 16 }}>‹ Bugün</Text>
          </Pressable>
          <Text style={[styles.title, { color: t.text }]}>{TITLE[kind]}</Text>
          {loaded && items.length === 0 && <Text style={{ color: t.muted }}>{EMPTY[kind]}</Text>}
        </View>
      }
      renderItem={({ item, index }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(item.href)}
          style={[
            styles.card,
            {
              backgroundColor: t.surface,
              borderColor: index === 0 ? t.accent : t.line,
              borderWidth: index === 0 ? 2 : 1,
            },
          ]}
        >
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
          <Text style={{ color: t.muted }}>{item.sub}</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, gap: 10 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderRadius: 14, padding: 14, gap: 2 },
});
