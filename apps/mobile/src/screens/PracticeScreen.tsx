import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type BlockRow, BlockView, useBlockContext } from '../components/Blocks';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';
import { styles } from './PageScreen';

interface PracticePage {
  id: string;
  title: string;
  blocks: BlockRow[];
}

/** Programa eklenmiş egzersiz: kendi ekranları sırayla (ileri / geri). */
export function PracticeScreen({ versionId }: { versionId: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<{ title: string; pages: PracticePage[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const page = data?.pages[i];
  const ctx = useBlockContext(data ? data.pages.flatMap((p) => p.blocks) : null);

  useEffect(() => {
    void supabase.rpc('practice_content', { p_program_version_id: versionId }).then((r) => {
      if (r.error || !r.data) return setError('Egzersiz açılamadı.');
      setData(r.data as { title: string; pages: PracticePage[] });
    });
  }, [versionId]);

  const last = data ? i >= data.pages.length - 1 : true;

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        styles.body,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <View style={styles.top}>
        <Pressable
          accessibilityRole="button"
          onPress={() => (i > 0 ? setI(i - 1) : router.back())}
          hitSlop={12}
        >
          <Text style={{ color: t.accent, fontSize: 16 }}>‹ {i > 0 ? 'Geri' : 'Kapat'}</Text>
        </Pressable>
        {data && data.pages.length > 1 && (
          <Text style={{ color: t.muted }}>
            {i + 1} / {data.pages.length}
          </Text>
        )}
      </View>
      {!data && !error && <ActivityIndicator />}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {data && <Text style={{ color: t.muted }}>{data.title}</Text>}
      {page && <Text style={[styles.title, { color: t.text }]}>{page.title}</Text>}
      {data && data.pages.length === 0 && (
        <Text style={{ color: t.muted }}>Bu egzersizde henüz ekran yok.</Text>
      )}
      {page?.blocks.map((b) => (
        <BlockView key={`${page.id}-${b.position}`} block={b} ctx={ctx} pageId={page.id} t={t} />
      ))}
      {data && (
        <Pressable
          accessibilityRole="button"
          onPress={() => (last ? router.back() : setI(i + 1))}
          style={[styles.done, { backgroundColor: t.accent }]}
        >
          <Text style={styles.doneText}>{last ? 'Bitti' : 'Sonraki →'}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
