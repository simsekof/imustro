import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Avatar,
  freeRanges,
  G,
  TimeGrid,
  useWeek,
  WeekHeader,
  WeekStrip,
} from '../components/Agenda';
import { NoteInput } from '../components/Appointments';
import { IntakeSheet } from '../components/Requests';
import { dayKey, fmtDay, fmtTime, loadSlots } from '../lib/appointments';
import { refreshApptReminders } from '../lib/apptReminders';
import { proposeOtherTime } from '../lib/booking';
import { loadSettings } from '../lib/clientData';
import { loadMyClients } from '../lib/clients';
import { useMode } from '../lib/mode';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/**
 * Uzman: ajandanın üzerinde randevu ver ya da ertele. Diğer görüşmeler gri,
 * boşluklar kesikli; boş yere dokununca randevu oturur. Çakışma sunucuda da
 * engellenir.
 */
export function BookScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{
    client?: string;
    move?: string;
    gun?: string;
    /** Danışanın isteğine başka saat önerisi. */
    istek?: string;
  }>();
  const fixed = !!(p.move || p.istek);
  const { me, staffWs } = useMode();
  const w = useWeek(me, staffWs, p.gun ? new Date(p.gun) : undefined);
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [client, setClient] = useState<string | null>(p.client ?? null);
  const [picking, setPicking] = useState(!p.client && !p.istek);
  const [intakeFor, setIntakeFor] = useState<string | null>(null);
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [durations, setDurations] = useState<number[]>([]);
  const [duration, setDuration] = useState<number | null>(null);
  const [moveOf, setMoveOf] = useState<{
    starts_at: string;
    duration_min: number;
    mode?: 'online' | 'in_person';
    onsite?: boolean | null;
  } | null>(null);
  const [sel, setSel] = useState(() => dayKey(p.gun ? new Date(p.gun) : new Date()));
  const [slots, setSlots] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!staffWs || !me) return;
    void loadMyClients(staffWs)
      .then(setClients)
      .catch(() => undefined);
    void loadSettings(staffWs, me).then((get) => {
      const d = [...get('sessions.durations')].sort((a, b) => a - b);
      setDurations(d);
      setDuration((x) => x ?? d[d.length - 1] ?? null);
    });
  }, [staffWs, me]);

  // Ertelemede süre sabit; danışan ve eski zaman randevudan gelir.
  useEffect(() => {
    if (!p.move) return;
    void supabase
      .from('appointments')
      .select('client_id, starts_at, duration_min, mode, onsite')
      .eq('id', p.move)
      .maybeSingle()
      .then(({ data }) => {
        const a = data as {
          client_id: string;
          starts_at: string;
          duration_min: number;
          mode: 'online' | 'in_person';
          onsite: boolean | null;
        } | null;
        if (!a) return;
        setClient(a.client_id);
        setPicking(false);
        setDuration(a.duration_min);
        setMoveOf(a);
      });
  }, [p.move]);

  // Başka saat önerisi: danışan ve süre istekten gelir.
  useEffect(() => {
    if (!p.istek) return;
    void supabase
      .from('appointment_requests')
      .select('client_id, starts_at, duration_min, mode, onsite')
      .eq('id', p.istek)
      .maybeSingle()
      .then(({ data }) => {
        const a = data as {
          client_id: string;
          starts_at: string;
          duration_min: number;
          mode: 'online' | 'in_person';
          onsite: boolean | null;
        } | null;
        if (!a) return;
        setClient(a.client_id);
        setPicking(false);
        setDuration(a.duration_min);
        setMoveOf(a);
      });
  }, [p.istek]);

  useEffect(() => {
    if (!client || !me) return setLastSeen(null);
    void supabase
      .from('appointments')
      .select('starts_at')
      .eq('client_id', client)
      .eq('expert_id', me)
      .eq('status', 'completed')
      .order('starts_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setLastSeen((data as { starts_at: string } | null)?.starts_at ?? null));
  }, [client, me]);

  // Haftanın boş başlangıç saatleri: hafta ya da süre değişince tek istek.
  const loadWeekSlots = useCallback(async () => {
    if (!staffWs || !me || !duration) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const from = w.start < today ? today : w.start;
    const days = Math.max(1, 7 - Math.round((from.getTime() - w.start.getTime()) / 86_400_000));
    try {
      setSlots(
        await loadSlots({
          expertId: me,
          workspaceId: staffWs,
          duration,
          from,
          days,
          any: true,
          ...(p.move ? { except: p.move } : {}),
          // Ertelemede/öneride türü gönder: klinik kapalıyken klinikte geçecek saat boş görünmez.
          ...(moveOf?.mode ? { mode: moveOf.mode, onsite: moveOf.onsite ?? null } : {}),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }, [staffWs, me, duration, w.start, p.move, moveOf]);
  useEffect(() => {
    setPicked(null);
    void loadWeekSlots();
  }, [loadWeekSlots]);

  const selDate = w.days.find((d) => dayKey(d) === sel) ?? (w.days[0] as Date);
  const free = useMemo(
    () =>
      duration
        ? freeRanges(
            slots.filter((x) => dayKey(x) === dayKey(selDate)),
            duration,
          )
        : [],
    [slots, selDate, duration],
  );
  const name = clients.find((c) => c.id === client)?.name ?? 'Danışan';

  async function save() {
    if (!staffWs || !client || !picked || !duration) return;
    setBusy(true);
    if (p.istek) {
      try {
        await proposeOtherTime(p.istek, picked, note.trim());
        router.back();
      } catch (e) {
        setError((e as Error).message);
        void w.reload();
        void loadWeekSlots();
      } finally {
        setBusy(false);
      }
      return;
    }
    const { data, error } = p.move
      ? await supabase.rpc('reschedule_appointment', {
          p_id: p.move,
          p_starts_at: picked,
          p_note: note.trim(),
        })
      : await supabase.rpc('book_appointment', {
          p_workspace_id: staffWs,
          p_client_id: client,
          p_starts_at: picked,
          p_duration: duration,
          p_note: note.trim(),
        });
    setBusy(false);
    if (error) {
      setError(error.message);
      void w.reload();
      void loadWeekSlots();
      return;
    }
    void refreshApptReminders();
    // Yeni randevu: ilk görüşmeyse ve uzman "her seferinde sor" seçtiyse form penceresi açılır.
    if (!p.move && typeof data === 'string') setIntakeFor(data);
    else router.back();
  }

  const card = {
    backgroundColor: t.surface,
    borderColor: t.line,
    borderWidth: 1,
    borderRadius: 15,
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingTop: insets.top + 18,
          gap: 10,
          paddingBottom: 24,
        }}
      >
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Text style={{ color: t.text, fontSize: 25, fontWeight: '800' }}>
            {p.istek ? 'Başka saat öner' : p.move ? 'Randevuyu ertele' : 'Randevu ver'}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}>
            <Text style={{ color: t.muted, fontSize: 15 }}>Vazgeç</Text>
          </Pressable>
        </View>

        {picking ? (
          <View style={[card, { paddingHorizontal: 14 }]}>
            <Text style={{ color: t.muted, paddingTop: 12 }}>Danışan seç</Text>
            {clients.map((c, i) => (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                onPress={() => {
                  setClient(c.id);
                  setPicking(false);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 11,
                  paddingVertical: 10,
                  borderTopWidth: i ? 1 : 0,
                  borderColor: t.line,
                }}
              >
                <Avatar name={c.name} />
                <Text style={{ color: t.text, fontWeight: '700', fontSize: 15.5, flex: 1 }}>
                  {c.name}
                </Text>
                <Text style={{ color: t.muted }}>›</Text>
              </Pressable>
            ))}
            {clients.length === 0 && (
              <Text style={{ color: t.muted, paddingBottom: 12 }}>Danışan yok.</Text>
            )}
          </View>
        ) : (
          <View
            style={[card, { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11 }]}
          >
            <Avatar name={name} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontWeight: '700', fontSize: 15.5 }}>{name}</Text>
              <Text style={{ color: t.muted, fontSize: 14 }}>
                {moveOf
                  ? `${p.istek ? 'İstediği' : 'Şu an'}: ${fmtDay(moveOf.starts_at)} ${fmtTime(moveOf.starts_at)}`
                  : lastSeen
                    ? `Son görüşme: ${new Date(lastSeen).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}`
                    : 'Henüz görüşme yapılmadı'}
              </Text>
            </View>
            {!fixed && (
              <Pressable accessibilityRole="button" onPress={() => setPicking(true)} hitSlop={8}>
                <Text style={{ color: t.muted, textDecorationLine: 'underline' }}>Değiştir</Text>
              </Pressable>
            )}
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 7 }}>
          {durations.map((d) => {
            const on = d === duration;
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: fixed }}
                disabled={fixed}
                onPress={() => setDuration(d)}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  padding: 9,
                  borderRadius: 12,
                  borderWidth: on ? 2 : 1,
                  borderColor: on ? G : t.line,
                  backgroundColor: on ? '#ebf2ee' : t.surface,
                  opacity: fixed && !on ? 0.4 : 1,
                }}
              >
                <Text style={{ color: on ? G : t.text, fontWeight: '700' }}>{d} dk</Text>
              </Pressable>
            );
          })}
        </View>

        <WeekHeader
          label={w.label}
          move={(n) => {
            w.move(n);
            setPicked(null);
            setSel(
              dayKey(
                new Date(selDate.getFullYear(), selDate.getMonth(), selDate.getDate() + 7 * n),
              ),
            );
          }}
          canBack={!w.isThisWeek}
          t={t}
        />
        <WeekStrip
          loads={w.loads}
          selected={sel}
          onSelect={(k) => {
            setSel(k);
            setPicked(null);
          }}
          t={t}
        />
        <TimeGrid
          date={selDate}
          appts={w.appts}
          avail={w.avail}
          t={t}
          muted
          free={free}
          picked={picked}
          pickedLabel={name}
          duration={duration ?? 50}
          {...(p.move ? { hideId: p.move } : {})}
          onPick={setPicked}
        />
        {free.length === 0 && (
          <Text style={{ color: t.muted }}>Bu gün boş yer yok; başka bir gün seç.</Text>
        )}
        <NoteInput value={note} onChange={setNote} t={t} />
        {error && <Text style={{ color: t.error }}>{error}</Text>}
      </ScrollView>
      <View
        style={{
          padding: 16,
          paddingBottom: insets.bottom + 12,
          borderTopWidth: 1,
          borderColor: t.line,
          backgroundColor: t.surface,
        }}
      >
        <Pressable
          accessibilityRole="button"
          disabled={!picked || !client || busy}
          onPress={() => void save()}
          style={{
            backgroundColor: G,
            borderRadius: 13,
            padding: 13,
            alignItems: 'center',
            opacity: !picked || !client || busy ? 0.45 : 1,
          }}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>
            {picked
              ? `${new Date(picked).toLocaleDateString('tr-TR', { weekday: 'long' })} ${fmtTime(picked)} için ${p.istek ? 'öner' : p.move ? 'ertele' : 'randevu ver'}`
              : !client
                ? 'Önce danışan seç'
                : 'Ajandada boş bir yere dokun'}
          </Text>
        </Pressable>
      </View>
      <IntakeSheet
        appointmentId={intakeFor}
        t={t}
        onDone={() => {
          setIntakeFor(null);
          router.back();
        }}
      />
    </View>
  );
}
