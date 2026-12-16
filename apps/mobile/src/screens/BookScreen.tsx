import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NoteInput, SlotPicker } from '../components/Appointments';
import { Back, Btn, Chip, Section, Title, ui } from '../components/ui';
import { fmtWhen } from '../lib/appointments';
import { loadSettings } from '../lib/clientData';
import { loadMyClients } from '../lib/clients';
import { useMode } from '../lib/mode';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/** Uzman: danışana randevu ver. Süreler ayardan (varsayılan 20/30/50), çakışma veritabanında engellenir. */
export function BookScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ client?: string }>();
  const { me, staffWs } = useMode();
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [client, setClient] = useState<string | null>(params.client ?? null);
  const [durations, setDurations] = useState<number[]>([]);
  const [duration, setDuration] = useState<number | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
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
      setDuration((x) => x ?? d[0] ?? null);
    });
  }, [staffWs, me]);

  async function save() {
    if (!staffWs || !client || !slot || !duration) return;
    setBusy(true);
    const { error } = await supabase.rpc('book_appointment', {
      p_workspace_id: staffWs,
      p_client_id: client,
      p_starts_at: slot,
      p_duration: duration,
      p_note: note.trim(),
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 12 }]}
    >
      <Back t={t} label="Geri" />
      <Title t={t} text="Randevu ver" />
      <Section t={t} text="Danışan" />
      <View style={ui.row}>
        {clients.map((c) => (
          <Chip
            key={c.id}
            t={t}
            label={c.name}
            on={c.id === client}
            onPress={() => setClient(c.id)}
          />
        ))}
        {clients.length === 0 && <Text style={{ color: t.muted }}>Danışan yok.</Text>}
      </View>
      <Section t={t} text="Süre" />
      <View style={ui.row}>
        {durations.map((d) => (
          <Chip
            key={d}
            t={t}
            label={`${d} dk`}
            on={d === duration}
            onPress={() => setDuration(d)}
          />
        ))}
      </View>
      <Section t={t} text="Gün ve saat" />
      {staffWs && duration && (
        <SlotPicker
          expertId={me}
          workspaceId={staffWs}
          duration={duration}
          any
          value={slot}
          onChange={setSlot}
          t={t}
        />
      )}
      <NoteInput value={note} onChange={setNote} t={t} />
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <Btn
        t={t}
        label={slot ? `Kaydet · ${fmtWhen(slot)}` : 'Kaydet'}
        disabled={busy || !client || !slot}
        onPress={() => void save()}
      />
    </ScrollView>
  );
}
