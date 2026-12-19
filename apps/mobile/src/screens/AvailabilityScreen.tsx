import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back, Btn, Card, Chip, Title, ui } from '../components/ui';
import { useMode } from '../lib/mode';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
let seq = 0;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

interface Slot {
  /** Yalnız ekranda liste anahtarı; sunucuya gitmez. */
  key: number;
  weekday: number;
  start: string;
  end: string;
  kind: Kind;
}

type Kind = 'both' | 'online' | 'in_person';
const KINDS: { k: Kind; label: string }[] = [
  { k: 'both', label: 'İkisi de' },
  { k: 'online', label: 'Çevrim içi' },
  { k: 'in_person', label: 'Yüz yüze' },
];

/** Uzmanın haftalık uygun saatleri: danışan ertelerken yalnız bunların boş olanını seçebilir. */
export function AvailabilityScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, staffWs } = useMode();
  const [slots, setSlots] = useState<Slot[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clinic, setClinic] = useState<{ weekday: number; start: string; end: string }[]>([]);
  useEffect(() => {
    if (!staffWs) return;
    void supabase
      .from('workspace_hours')
      .select('hours')
      .eq('workspace_id', staffWs)
      .maybeSingle()
      .then(({ data }) => setClinic((data?.hours ?? []) as typeof clinic));
  }, [staffWs]);
  // Yüz yüze olabilecek aralık kliniğin açık saatleri dışına taşıyor mu?
  const outside = (x: Slot) =>
    x.kind !== 'online' &&
    clinic.length > 0 &&
    !clinic.some((h) => h.weekday === x.weekday && h.start <= x.start && h.end >= x.end);

  useEffect(() => {
    if (!staffWs || !me) return;
    void supabase
      .from('expert_availability')
      .select('weekday, start_time, end_time, kind')
      .eq('workspace_id', staffWs)
      .eq('expert_id', me)
      .order('weekday')
      .order('start_time')
      .then(({ data }) =>
        setSlots(
          (
            (data ?? []) as { weekday: number; start_time: string; end_time: string; kind: Kind }[]
          ).map((r) => ({
            key: ++seq,
            weekday: r.weekday,
            start: r.start_time.slice(0, 5),
            end: r.end_time.slice(0, 5),
            kind: r.kind ?? 'both',
          })),
        ),
      );
  }, [staffWs, me]);

  const patch = (i: number, p: Partial<Slot>) =>
    setSlots((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const valid = slots.every((s) => HHMM.test(s.start) && HHMM.test(s.end) && s.start < s.end);

  async function save() {
    if (!staffWs) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_availability', {
      p_workspace_id: staffWs,
      p_slots: slots.map(({ key: _k, ...x }) => x),
      p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul',
    });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: 'Kaydedildi' });
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 12 }]}
    >
      <Back t={t} label="Menü" />
      <Title t={t} text="Kendi randevu saatlerim" />
      <Text style={{ color: t.muted }}>
        Danışanların randevuyu yalnız bu saatlerin boş olanlarına erteleyebilir. Sen randevu
        verirken her boş saati seçebilirsin. Her aralık için görüşme türünü seç: danışan çevrim içi
        isterken yalnız çevrim içi ya da "ikisi de" olan aralıkları görür, yüz yüzede de tersi.
      </Text>
      {clinic.length > 0 && (
        <Text style={{ color: t.muted }}>
          Kliniğin açık saatleri:{' '}
          {clinic.map((h) => `${DAYS[h.weekday - 1]} ${h.start}–${h.end}`).join(', ')}. Yüz yüze
          görüşmeler bu saatlerin dışına verilemez.
        </Text>
      )}
      {slots.map((s, i) => (
        <Card key={s.key} t={t}>
          <View style={ui.row}>
            {DAYS.map((d, k) => (
              <Chip
                key={d}
                t={t}
                label={d}
                on={s.weekday === k + 1}
                onPress={() => patch(i, { weekday: k + 1 })}
              />
            ))}
          </View>
          <View style={[ui.row, { marginTop: 6 }]}>
            <TimeInput t={t} value={s.start} onChange={(v) => patch(i, { start: v })} />
            <Text style={{ color: t.muted }}>–</Text>
            <TimeInput t={t} value={s.end} onChange={(v) => patch(i, { end: v })} />
            <Btn
              t={t}
              kind="danger"
              label="Sil"
              onPress={() => setSlots((x) => x.filter((_, j) => j !== i))}
            />
          </View>
          <View style={[ui.row, { marginTop: 6 }]}>
            {KINDS.map((o) => (
              <Chip
                key={o.k}
                t={t}
                label={o.label}
                on={s.kind === o.k}
                onPress={() => patch(i, { kind: o.k })}
              />
            ))}
          </View>
          {outside(s) && (
            <Text style={{ color: t.error, marginTop: 6 }}>
              Klinik bu aralığın bir kısmında kapalı: yüz yüze randevu yalnız açık saatlerde
              verilir.
            </Text>
          )}
        </Card>
      ))}
      <Btn
        t={t}
        kind="secondary"
        label="+ Saat aralığı ekle"
        onPress={() =>
          setSlots((x) => [
            ...x,
            { key: ++seq, weekday: 1, start: '09:00', end: '17:00', kind: 'both' },
          ])
        }
      />
      {!valid && (
        <Text style={{ color: t.error }}>
          Saatleri SS:DD biçiminde ve başlangıç bitişten önce olacak şekilde gir.
        </Text>
      )}
      {msg && <Text style={{ color: msg.ok ? t.accent : t.error }}>{msg.text}</Text>}
      <Btn t={t} label="Kaydet" disabled={busy || !valid} onPress={() => void save()} />
    </ScrollView>
  );
}

function TimeInput({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: Theme;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      maxLength={5}
      keyboardType="numbers-and-punctuation"
      placeholder="09:00"
      placeholderTextColor={t.muted}
      style={{
        width: 70,
        borderWidth: 1,
        borderColor: t.line,
        borderRadius: 10,
        padding: 8,
        color: t.text,
        backgroundColor: t.bg,
        textAlign: 'center',
      }}
    />
  );
}
