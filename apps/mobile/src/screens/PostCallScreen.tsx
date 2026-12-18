import { moodOptions } from '@imustro/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { G } from '../components/Agenda';
import { type Appt, fmtWhen, loadAppointments, nextScheduled } from '../lib/appointments';
import { loadMe, loadSettings } from '../lib/clientData';
import { useMode } from '../lib/mode';
import { setPrefs } from '../lib/prefs';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/**
 * Görüşme bitince (tarayıcıdan uygulamaya dönüş, onaylı tasarım 4. ekran):
 * nasıl hissettiği + not; paylaşım varsayılan KAPALI; sıradaki randevu.
 */
export function PostCallScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, mode } = useMode();
  const { r } = useLocalSearchParams<{ r?: string }>();
  const [moods, setMoods] = useState<ReturnType<typeof moodOptions>>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [share, setShare] = useState(false);
  const [info, setInfo] = useState<{ minutes: number | null; expert: string } | null>(null);
  const [next, setNext] = useState<Appt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Uzman telefondan katıldıysa yalnız ana ekrana döner.
    if (mode === 'expert') {
      router.replace('/');
      return;
    }
    void (async () => {
      await setPrefs({ lastCall: undefined });
      const who = await loadMe();
      const get = await loadSettings(who.workspaceId);
      setMoods(moodOptions(get('client_app.moods')));
      if (r) {
        const { data } = await supabase
          .from('call_sessions')
          .select('started_at, ended_at')
          .eq('appointment_id', r)
          .maybeSingle();
        const { data: a } = await supabase
          .from('appointments')
          .select('expert:profiles!appointments_expert_id_fkey(display_name)')
          .eq('id', r)
          .maybeSingle();
        const c = data as { started_at: string | null; ended_at: string | null } | null;
        setInfo({
          minutes:
            c?.started_at && c.ended_at
              ? Math.max(
                  1,
                  Math.round((Date.parse(c.ended_at) - Date.parse(c.started_at)) / 60_000),
                )
              : null,
          expert:
            (a as { expert: { display_name: string } | null } | null)?.expert?.display_name ?? '',
        });
      }
      if (me)
        setNext(nextScheduled(await loadAppointments({ as: 'client', me, from: new Date() })));
    })();
  }, [me, mode, r]);

  async function save() {
    if (sel) {
      setBusy(true);
      const { error: e } = await supabase
        .from('mood_entries')
        .insert({ mood: sel, note: note.trim(), shared: share });
      setBusy(false);
      if (e) return setError('Kaydedilemedi. İnternet bağlantını kontrol edip yeniden dene.');
    }
    router.replace('/');
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[
        st.page,
        { paddingTop: insets.top + 22, paddingBottom: insets.bottom + 20 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View>
        <Text style={[st.h1, { color: t.text }]}>Görüşmen tamamlandı</Text>
        {info && (
          <Text style={{ color: t.muted }}>
            {[info.minutes ? `${info.minutes} dakika` : null, info.expert || null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
      </View>
      {moods.length > 0 && (
        <View style={[st.card, { backgroundColor: t.surface, borderColor: t.line }]}>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>
            Şimdi nasıl hissediyorsun?
          </Text>
          <View style={st.moods}>
            {moods.map((m) => (
              <Pressable
                key={m.key}
                accessibilityRole="button"
                accessibilityState={{ selected: sel === m.key }}
                onPress={() => setSel(sel === m.key ? null : m.key)}
                style={[
                  st.mood,
                  sel === m.key
                    ? { borderColor: G, borderWidth: 2, backgroundColor: '#ebf2ee' }
                    : { borderColor: t.line, backgroundColor: t.surface },
                ]}
              >
                <Text style={{ fontSize: 28 }}>{m.emoji}</Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>{m.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Aklında kalanları yazabilirsin…"
        placeholderTextColor={t.muted}
        multiline
        maxLength={2000}
        style={[st.input, { backgroundColor: t.surface, borderColor: t.line, color: t.text }]}
      />
      <View style={[st.card, st.row, { backgroundColor: t.surface, borderColor: t.line }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>Uzmanımla paylaş</Text>
          <Text style={{ color: t.muted }}>Kapalıyken yalnız sende kalır</Text>
        </View>
        <Switch value={share} onValueChange={setShare} trackColor={{ true: G }} />
      </View>
      {next && (
        <View style={[st.card, { backgroundColor: G, borderColor: G }]}>
          <Text style={{ color: '#dbe9e1' }}>Sonraki görüşme</Text>
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 18 }}>
            {fmtWhen(next.starts_at)}
          </Text>
        </View>
      )}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void save()}
        style={[st.bt, { opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>
          {sel ? 'Kaydet ve ana sayfaya dön' : 'Ana sayfaya dön'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  page: { paddingHorizontal: 16, gap: 11 },
  h1: { fontSize: 25, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 15, padding: 14, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  moods: { flexDirection: 'row', gap: 8, marginTop: 10 },
  mood: { flex: 1, alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingVertical: 9 },
  input: {
    borderWidth: 1,
    borderRadius: 15,
    padding: 13,
    minHeight: 110,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  bt: { backgroundColor: G, borderRadius: 13, padding: 13, alignItems: 'center' },
});
