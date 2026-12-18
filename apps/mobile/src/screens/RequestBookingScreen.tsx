import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NoteInput, SlotPicker } from '../components/Appointments';
import { Back, Btn, Card, Chip, Section, Title, ui } from '../components/ui';
import { fmtWhen } from '../lib/appointments';
import { refreshApptReminders } from '../lib/apptReminders';
import { type BookingOption, loadBookingOptions, requestAppointment } from '../lib/booking';
import { useTheme } from '../theme';

/**
 * Danışan: kendi uzmanından randevu ister. Uzman "Onayımla" seçtiyse istek
 * gider ve saat o süre boyunca tutulur; "Doğrudan" seçtiyse randevu hemen oluşur.
 */
export function RequestBookingScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ uzman?: string }>();
  const [opts, setOpts] = useState<BookingOption[] | null>(null);
  const [expert, setExpert] = useState<string | null>(p.uzman ?? null);
  const [duration, setDuration] = useState<number | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [mode, setMode] = useState<'online' | 'in_person'>('online');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ kind: 'request' | 'appointment'; at: string } | null>(null);

  useEffect(() => {
    loadBookingOptions()
      .then((o) => {
        setOpts(o);
        setExpert((x) => x ?? (o.length === 1 ? (o[0]?.expert_id ?? null) : null));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const cur = opts?.find((o) => o.expert_id === expert) ?? null;
  useEffect(() => {
    const d = cur?.rules.durations ?? [];
    setDuration(d.length ? Math.max(...d) : null);
  }, [cur]);
  const onSlot = useCallback((s: string | null) => setSlot(s), []);

  async function save() {
    if (!cur || !duration || !slot) return;
    setBusy(true);
    try {
      const r = await requestAppointment({
        workspaceId: cur.workspace_id,
        expertId: cur.expert_id,
        startsAt: slot,
        duration,
        note: note.trim(),
        mode,
      });
      if (r.kind === 'appointment') void refreshApptReminders();
      setDone({ kind: r.kind, at: slot });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const rules = cur?.rules;
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 16 }]}
    >
      <Back t={t} label="Geri" />
      <Title t={t} text="Randevu al" />
      {!opts && !error && <ActivityIndicator />}
      {error && <Text style={{ color: t.error }}>{error}</Text>}

      {done ? (
        <Card t={t} highlight>
          <Text style={{ color: t.text, fontSize: 17, fontWeight: '700' }}>
            {done.kind === 'appointment' ? 'Randevun oluştu' : 'İsteğin uzmanına gitti'}
          </Text>
          <Text style={{ color: t.muted }}>
            {fmtWhen(done.at)}
            {done.kind === 'request'
              ? `. Uzmanın onaylayınca randevun kesinleşir; o zamana kadar bu saat senin için tutulur (en çok ${rules?.requestHours ?? 24} saat).`
              : '.'}
          </Text>
          <Btn t={t} label="Randevularım" onPress={() => router.replace('/randevu')} />
        </Card>
      ) : (
        opts && (
          <>
            {opts.length === 0 && (
              <Text style={{ color: t.muted }}>
                Henüz bir uzmana bağlı değilsin. Uzmanın seni ekleyince buradan randevu alabilirsin.
              </Text>
            )}
            {opts.length > 1 && (
              <>
                <Section t={t} text="Uzman" />
                <View style={ui.row}>
                  {opts.map((o) => (
                    <Chip
                      key={`${o.workspace_id}:${o.expert_id}`}
                      t={t}
                      label={o.display_name || 'Uzman'}
                      on={o.expert_id === expert}
                      onPress={() => setExpert(o.expert_id)}
                    />
                  ))}
                </View>
              </>
            )}
            {cur && rules?.mode === 'off' && (
              <Text style={{ color: t.muted }}>
                {cur.display_name || 'Uzmanın'} şu an uygulamadan randevu almıyor. Mesajla ya da bir
                sonraki görüşmende konuşabilirsin.
              </Text>
            )}
            {cur && rules && rules.mode !== 'off' && !rules.hasHours && (
              <Text style={{ color: t.muted }}>
                Uzmanın henüz uygun saatlerini açmadı. Açınca buradan seçebilirsin.
              </Text>
            )}
            {cur && rules && rules.mode !== 'off' && rules.hasHours && (
              <>
                {rules.durations.length > 1 && (
                  <>
                    <Section t={t} text="Süre" />
                    <View style={ui.row}>
                      {rules.durations.map((d) => (
                        <Chip
                          key={d}
                          t={t}
                          label={`${d} dk`}
                          on={d === duration}
                          onPress={() => setDuration(d)}
                        />
                      ))}
                    </View>
                  </>
                )}
                <Section t={t} text="Görüşme" />
                <View style={ui.row}>
                  <Chip
                    t={t}
                    label="Görüntülü"
                    on={mode === 'online'}
                    onPress={() => setMode('online')}
                  />
                  <Chip
                    t={t}
                    label="Yüz yüze"
                    on={mode === 'in_person'}
                    onPress={() => setMode('in_person')}
                  />
                </View>
                <Section t={t} text="Gün ve saat" />
                {duration && (
                  <SlotPicker
                    expertId={cur.expert_id}
                    workspaceId={cur.workspace_id}
                    duration={duration}
                    any={false}
                    days={Math.min(rules.maxDays, 60)}
                    minHours={rules.minHours}
                    mode={mode}
                    value={slot}
                    onChange={onSlot}
                    t={t}
                    empty={`Önümüzdeki ${rules.maxDays} günde uygun boş saat yok. Mesajla yazabilirsin.`}
                  />
                )}
                <Text style={{ color: t.muted, fontSize: 13 }}>
                  {rules.minHours > 0
                    ? `En erken ${rules.minHours} saat sonrası seçilebilir. `
                    : ''}
                  {rules.mode === 'approval'
                    ? 'Uzmanın onaylayınca randevun kesinleşir.'
                    : 'Seçtiğin saat hemen randevu olur.'}
                </Text>
                <NoteInput value={note} onChange={setNote} t={t} />
                <Btn
                  t={t}
                  label={rules.mode === 'approval' ? 'İstek gönder' : 'Randevu al'}
                  disabled={!slot || busy}
                  onPress={() => void save()}
                />
              </>
            )}
          </>
        )
      )}
    </ScrollView>
  );
}
