import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type BlockRow, BlockView, useBlockContext } from '../components/Blocks';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/**
 * Programın bir ekranı: bloklar sırayla, altta "Tamamladım".
 * `order`: haftadaki açık ekranların sırası (Tamamladım → sonraki ekran).
 * `readOnly`: geçmiş hafta (yalnız okunur).
 */
export function PageScreen({
  pageId,
  order,
  readOnly,
}: {
  pageId: string;
  order: string[];
  readOnly: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<{ title: string; blocks: BlockRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ctx = useBlockContext(page?.blocks ?? null);
  const at = order.indexOf(pageId);
  const next = at >= 0 ? order[at + 1] : undefined;

  useEffect(() => {
    void supabase
      .from('pages')
      .select('title, blocks(type, position, props)')
      .eq('id', pageId)
      .single()
      .then(({ data, error: e }) => {
        if (e || !data) return setError('Ekran yüklenemedi.');
        const blocks = ((data.blocks ?? []) as BlockRow[]).sort((a, b) => a.position - b.position);
        setPage({ title: data.title as string, blocks });
      });
  }, [pageId]);

  const go = (id: string | undefined) =>
    id
      ? router.replace(`/sayfa/${id}?sira=${order.join(',')}${readOnly ? '&salt=1' : ''}`)
      : router.back();

  async function done() {
    setBusy(true);
    const { error: e } = await supabase.rpc('complete_page', { p_page_id: pageId });
    setBusy(false);
    if (e) return setError('Kaydedilemedi, yeniden dene.');
    go(next);
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.body,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <View style={styles.top}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
          <Text style={{ color: t.accent, fontSize: 16 }}>‹ Hafta</Text>
        </Pressable>
        {at >= 0 && order.length > 1 && (
          <Text style={{ color: t.muted }}>
            {at + 1} / {order.length}
          </Text>
        )}
      </View>
      {!page && !error && <ActivityIndicator />}
      {page && <Text style={[styles.title, { color: t.text }]}>{page.title}</Text>}
      {page?.blocks.map((b) => (
        <BlockView key={`${b.type}-${b.position}`} block={b} ctx={ctx} pageId={pageId} t={t} />
      ))}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {page && !readOnly && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void done()}
          style={[styles.done, { backgroundColor: t.accent, opacity: busy ? 0.6 : 1 }]}
        >
          <Text style={styles.doneText}>{next ? 'Tamamladım, sonraki →' : 'Tamamladım'}</Text>
        </Pressable>
      )}
      {page && readOnly && next && (
        <Pressable accessibilityRole="button" onPress={() => go(next)} style={styles.nextLink}>
          <Text style={{ color: t.accent, fontWeight: '600' }}>Sonraki ekran →</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

export const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, gap: 14 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 24, fontWeight: '600' },
  done: { borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
  doneText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  nextLink: { alignItems: 'center', padding: 12 },
});
