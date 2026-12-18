import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApptCard } from '../components/Appointments';
import { IntakeSheet, RequestCard } from '../components/Requests';
import { Btn, Section, Title, ui } from '../components/ui';
import { type Appt, loadAppointments } from '../lib/appointments';
import { type ApptRequest, loadOpenRequests } from '../lib/booking';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';

/** Randevularım: yaklaşan ve geçmiş. Danışan ve uzman aynı ekranı kullanır. */
export function AppointmentsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, mode } = useMode();
  const [list, setList] = useState<Appt[] | null>(null);
  const [requests, setRequests] = useState<ApptRequest[]>([]);
  const [intakeFor, setIntakeFor] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    setRefreshing(true);
    try {
      const from = new Date(Date.now() - 30 * 86_400_000);
      const [l, r] = await Promise.all([
        loadAppointments({ as: mode, me, from, limit: 200 }),
        loadOpenRequests(mode, me),
      ]);
      setList(l);
      setRequests(r);
      setError(null);
    } catch {
      setError('Randevular yüklenemedi. Aşağı çekerek yeniden dene.');
    } finally {
      setRefreshing(false);
    }
  }, [me, mode]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const now = Date.now();
  const ends = (a: Appt) => new Date(a.starts_at).getTime() + a.duration_min * 60_000;
  // Uzman için saati geçmiş ama kapatılmamış görüşmeler de "yaklaşan"da kalır (Yapıldı/Gelmedi).
  const open = (list ?? []).filter(
    (a) => a.status === 'scheduled' && (ends(a) > now || mode === 'expert'),
  );
  const past = (list ?? []).filter((a) => !open.includes(a)).reverse();
  const card = (a: Appt) => (
    <ApptCard
      key={a.id}
      a={a}
      as={mode}
      me={me}
      t={t}
      onChanged={() => void load()}
      onOpenClient={(id) => router.push({ pathname: '/danisan/[id]', params: { id } })}
    />
  );
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 16 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Title t={t} text="Randevularım" />
      {mode === 'expert' ? (
        <Btn t={t} label="+ Randevu ver" onPress={() => router.push('/randevu-ver')} />
      ) : (
        <Btn t={t} label="+ Randevu al" onPress={() => router.push('/randevu-al')} />
      )}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {requests.length > 0 && <Section t={t} text="İstekler" />}
      {requests.map((r) => (
        <RequestCard
          key={r.id}
          r={r}
          as={mode}
          t={t}
          onChanged={() => void load()}
          onAccepted={setIntakeFor}
        />
      ))}
      <Section t={t} text="Yaklaşan" />
      {list && open.length === 0 && (
        <Text style={{ color: t.muted }}>
          {mode === 'client'
            ? 'Planlanmış görüşmen yok. “Randevu al” ile uzmanından saat isteyebilirsin.'
            : 'Planlanmış görüşme yok.'}
        </Text>
      )}
      {open.map(card)}
      {past.length > 0 && <Section t={t} text="Geçmiş" />}
      {past.map(card)}
      <IntakeSheet appointmentId={intakeFor} t={t} onDone={() => setIntakeFor(null)} />
    </ScrollView>
  );
}
