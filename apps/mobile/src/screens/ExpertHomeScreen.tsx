import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityRow } from '../components/Activity';
import { ApptCard } from '../components/Appointments';
import { Btn, Card, Section, ui } from '../components/ui';
import { type ActivityItem, loadActivity } from '../lib/activity';
import { type Appt, loadAppointments } from '../lib/appointments';
import { greeting } from '../lib/home';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';

/** Uzman modu "Bugün": bugünkü görüşmeler, okunmamış mesajlar, son 7 günde gelenler. */
export function ExpertHomeScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, name, staffWs, unread, refreshUnread, messagesOn } = useMode();
  const [appts, setAppts] = useState<Appt[]>([]);
  const [acts, setActs] = useState<ActivityItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me || !staffWs) return;
    setRefreshing(true);
    try {
      const d0 = new Date();
      d0.setHours(0, 0, 0, 0);
      const d1 = new Date(d0.getTime() + 86_400_000);
      const [a, x] = await Promise.all([
        loadAppointments({ as: 'expert', me, from: d0, to: d1 }),
        loadActivity({
          workspaceId: staffWs,
          since: new Date(Date.now() - 7 * 86_400_000),
          limit: 20,
        }),
      ]);
      setAppts(a.filter((v) => v.status !== 'cancelled'));
      setActs(x);
      setError(null);
      refreshUnread();
    } catch {
      setError('Yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, [me, staffWs, refreshUnread]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 16 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Text style={{ color: t.muted }}>{greeting(new Date())}</Text>
      <Text style={{ color: t.text, fontSize: 28, fontWeight: '800' }}>
        {name ? `Merhaba ${name}` : 'Merhaba'}
      </Text>
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {messagesOn && unread > 0 && (
        <Card t={t} highlight onPress={() => router.push('/mesajlar')}>
          <Text style={{ color: t.text, fontWeight: '700' }}>{unread} okunmamış mesaj</Text>
          <Text style={{ color: t.accent }}>Mesajlara git ›</Text>
        </Card>
      )}
      <Section t={t} text="Bugünkü görüşmeler" />
      {appts.length === 0 && <Text style={{ color: t.muted }}>Bugün görüşme yok.</Text>}
      {appts.map((a) => (
        <ApptCard
          key={a.id}
          a={a}
          as="expert"
          me={me}
          t={t}
          onChanged={() => void load()}
          onOpenClient={(id) => router.push(`/danisan/${id}`)}
        />
      ))}
      <Btn
        t={t}
        kind="secondary"
        label="+ Randevu ver"
        onPress={() => router.push('/randevu-ver')}
      />
      <Section t={t} text="Son 7 günde danışanlardan gelenler" />
      <Text style={{ color: t.muted, fontSize: 13 }}>
        Yalnız danışanın seninle paylaştıkları görünür.
      </Text>
      {acts.length === 0 && <Text style={{ color: t.muted }}>Yeni bir şey yok.</Text>}
      {acts.map((x) => (
        <ActivityRow key={x.key} x={x} t={t} />
      ))}
    </ScrollView>
  );
}
