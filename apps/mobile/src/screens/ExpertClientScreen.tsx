import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityRow } from '../components/Activity';
import { ApptCard } from '../components/Appointments';
import { Back, Btn, Section, Title, ui } from '../components/ui';
import { type ActivityItem, loadActivity } from '../lib/activity';
import { type Appt, fmtDay, loadAppointments } from '../lib/appointments';
import { useMode } from '../lib/mode';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/** Uzman için danışan: randevu ver, mesaj yaz, son görüşmeden bu yana gelenler. */
export function ExpertClientScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, staffWs, messagesOn } = useMode();
  const [name, setName] = useState('');
  const [appts, setAppts] = useState<Appt[]>([]);
  const [acts, setActs] = useState<ActivityItem[]>([]);
  const [since, setSince] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!me || !staffWs || !id) return;
    setRefreshing(true);
    try {
      const [p, list] = await Promise.all([
        supabase.from('profiles').select('display_name').eq('id', id).maybeSingle(),
        loadAppointments({ as: 'expert', me, clientId: id, limit: 200 }),
      ]);
      setName((p.data as { display_name?: string } | null)?.display_name || 'Danışan');
      setAppts(list);
      const last = [...list].reverse().find((a) => a.status === 'completed');
      const from = last ? new Date(last.starts_at) : new Date(Date.now() - 30 * 86_400_000);
      setSince(last ? from : null);
      setActs(await loadActivity({ workspaceId: staffWs, clientId: id, since: from, limit: 30 }));
    } finally {
      setRefreshing(false);
    }
  }, [me, staffWs, id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const upcoming = appts.filter((a) => a.status === 'scheduled');
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 12 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Back t={t} label="Geri" />
      <Title t={t} text={name} />
      <View style={ui.row}>
        <Btn
          t={t}
          label="Randevu ver"
          onPress={() => router.push({ pathname: '/randevu-ver', params: { client: id } })}
        />
        {messagesOn && staffWs && (
          <Btn
            t={t}
            kind="secondary"
            label="Mesaj yaz"
            onPress={() =>
              router.push({ pathname: '/mesaj/[id]', params: { id, ws: staffWs, ad: name } })
            }
          />
        )}
      </View>
      <Section t={t} text="Planlanmış görüşmeler" />
      {upcoming.length === 0 && <Text style={{ color: t.muted }}>Planlanmış görüşme yok.</Text>}
      {upcoming.map((a) => (
        <ApptCard key={a.id} a={a} as="expert" me={me} t={t} onChanged={() => void load()} />
      ))}
      <Section
        t={t}
        text={
          since ? `Son görüşmeden (${fmtDay(since)}) bu yana gelenler` : 'Son 30 günde gelenler'
        }
      />
      {acts.length === 0 && <Text style={{ color: t.muted }}>Paylaşılmış yeni bir şey yok.</Text>}
      {acts.map((x) => (
        <ActivityRow key={x.key} x={x} t={t} showName={false} />
      ))}
    </ScrollView>
  );
}
