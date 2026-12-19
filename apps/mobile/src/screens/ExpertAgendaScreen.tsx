import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { G, TimeGrid, useWeek, WeekHeader, WeekStrip } from '../components/Agenda';
import { ApptCard } from '../components/Appointments';
import { type Appt, dayKey } from '../lib/appointments';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';

/** Uzman "Ajanda" sekmesi: hafta şeridi + doluluk, seçili günün saat çizelgesi. */
export function ExpertAgendaScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, staffWs } = useMode();
  const w = useWeek(me, staffWs);
  const [sel, setSel] = useState(() => dayKey(new Date()));
  const [open, setOpen] = useState<Appt | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const reload = w.reload;
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const selDate = w.days.find((d) => dayKey(d) === sel) ?? (w.days[0] as Date);
  const move = (n: number) => {
    w.move(n);
    setOpen(null);
    const d = new Date(selDate.getFullYear(), selDate.getMonth(), selDate.getDate() + 7 * n);
    setSel(dayKey(d));
  };
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 18,
        gap: 10,
        paddingBottom: 32,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await reload();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View>
          <Text style={{ color: t.muted, fontSize: 14 }}>{w.label}</Text>
          <Text style={{ color: t.text, fontSize: 25, fontWeight: '800' }}>Ajandam</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.push({ pathname: '/randevu-ver', params: { gun: selDate.toISOString() } })
          }
          style={{
            backgroundColor: G,
            borderRadius: 13,
            paddingVertical: 10,
            paddingHorizontal: 14,
          }}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>+ Randevu</Text>
        </Pressable>
      </View>
      <WeekHeader label={w.label} move={move} canBack={!w.isThisWeek} t={t} />
      <WeekStrip
        loads={w.loads}
        selected={sel}
        onSelect={(k) => {
          setSel(k);
          setOpen(null);
        }}
        t={t}
      />
      <Text style={{ color: t.muted, fontSize: 13 }}>
        Çubuklar günün doluluğunu gösterir. Bir görüşmeye dokununca ayrıntısı açılır.
      </Text>
      {open && (
        <ApptCard
          a={open}
          as="expert"
          me={me}
          t={t}
          onChanged={() => {
            setOpen(null);
            void reload();
          }}
          onOpenClient={(id) => router.push({ pathname: '/danisan/[id]', params: { id: id } })}
        />
      )}
      <TimeGrid
        date={selDate}
        appts={w.appts}
        avail={w.avail}
        t={t}
        onOpen={(a) => setOpen(open?.id === a.id ? null : a)}
      />
      {w.avail.length === 0 && (
        <Text style={{ color: t.muted, fontSize: 13 }}>
          Randevu saatlerini Menü › Kendi randevu saatlerim’den girersen doluluk ona göre hesaplanır
          ve danışanların erteleyebileceği saatler belirlenir.
        </Text>
      )}
    </ScrollView>
  );
}
