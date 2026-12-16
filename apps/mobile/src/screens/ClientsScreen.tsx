import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tag } from '../components/Agenda';
import { fmtWhen, loadAppointments } from '../lib/appointments';
import { loadMyClients } from '../lib/clients';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';
import { List, Row } from './ExpertHomeScreen';

interface ClientRow {
  id: string;
  name: string;
  next: string | null;
}

/** Uzmanın danışanları: baş harfli yuvarlak, sıradaki görüşme. */
export function ClientsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, staffWs } = useMode();
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!staffWs || !me) return;
    setRefreshing(true);
    try {
      const [cs, appts] = await Promise.all([
        loadMyClients(staffWs),
        loadAppointments({ as: 'expert', me, from: new Date(), limit: 300 }),
      ]);
      setRows(
        cs.map((c) => ({
          ...c,
          next:
            appts.find((a) => a.client_id === c.id && a.status === 'scheduled')?.starts_at ?? null,
        })),
      );
    } catch {
      setRows([]);
    } finally {
      setRefreshing(false);
    }
  }, [staffWs, me]);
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
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 18,
        gap: 11,
        paddingBottom: 32,
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <View>
        <Text style={{ color: t.muted, fontSize: 14 }}>
          {rows ? `${rows.length} danışan` : ' '}
        </Text>
        <Text style={{ color: t.text, fontSize: 25, fontWeight: '800' }}>Danışanlarım</Text>
      </View>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Ara"
        placeholderTextColor={t.muted}
        style={{
          borderWidth: 1,
          borderColor: t.line,
          borderRadius: 13,
          padding: 11,
          color: t.text,
          backgroundColor: t.surface,
          fontSize: 15,
        }}
      />
      <List t={t} empty={rows ? 'Danışan bulunamadı.' : 'Yükleniyor…'}>
        {shown.map((r) => (
          <Row
            key={r.id}
            t={t}
            name={r.name}
            detail={r.next ? `Sıradaki: ${fmtWhen(r.next)}` : 'Planlı görüşme yok'}
            onPress={() => router.push({ pathname: '/danisan/[id]', params: { id: r.id } })}
            right={
              r.next ? (
                <Tag label="Planlı" />
              ) : (
                <Text style={{ color: t.muted, fontSize: 18 }}>›</Text>
              )
            }
          />
        ))}
      </List>
    </ScrollView>
  );
}
