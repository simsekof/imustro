import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Title, ui } from '../components/ui';
import { loadMyClients } from '../lib/clients';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';

/** Uzmanın danışanları (yönetici: kurumdakilerin hepsi; süzme sunucuda). */
export function ClientsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { staffWs } = useMode();
  const [rows, setRows] = useState<{ id: string; name: string }[] | null>(null);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!staffWs) return;
    setRefreshing(true);
    setRows(await loadMyClients(staffWs).catch(() => []));
    setRefreshing(false);
  }, [staffWs]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const shown = (rows ?? []).filter((r) =>
    r.name.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')),
  );
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 16 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Title t={t} text="Danışanlar" />
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Ara"
        placeholderTextColor={t.muted}
        style={{
          borderWidth: 1,
          borderColor: t.line,
          borderRadius: 12,
          padding: 10,
          color: t.text,
          backgroundColor: t.surface,
        }}
      />
      {rows && shown.length === 0 && <Text style={{ color: t.muted }}>Danışan bulunamadı.</Text>}
      {shown.map((r) => (
        <Card key={r.id} t={t} onPress={() => router.push(`/danisan/${r.id}`)}>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>{r.name}</Text>
        </Card>
      ))}
    </ScrollView>
  );
}
