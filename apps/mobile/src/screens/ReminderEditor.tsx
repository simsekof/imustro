import { DAY_LABEL, type Reminder } from '@imustro/shared';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

const MODES: { mode: 'daily' | 'weekdays' | 'none'; label: string }[] = [
  { mode: 'daily', label: 'Her gün' },
  { mode: 'weekdays', label: 'Belirli günler' },
  { mode: 'none', label: 'Kapalı' },
];

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * Danışanın kendi hatırlatma saatini seçmesi (uzman izin verdiyse).
 * Sunucu (set_my_reminder) izni ve biçimi yeniden denetler.
 */
export function ReminderEditor({
  assignmentId,
  reminder,
  onSaved,
}: {
  assignmentId: string;
  reminder: Reminder;
  onSaved: (r: Reminder) => void;
}) {
  const t = useTheme();
  const [mode, setMode] = useState<'daily' | 'weekdays' | 'none'>(
    reminder.mode === 'weekdays' || reminder.mode === 'none' ? reminder.mode : 'daily',
  );
  const [time, setTime] = useState('time' in reminder ? reminder.time : '20:00');
  const [days, setDays] = useState<number[]>(
    reminder.mode === 'weekdays' ? reminder.days : [1, 3, 5],
  );
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const tm = time.trim().padStart(5, '0');
    if (mode !== 'none' && !TIME.test(tm)) return setError('Saati 20:00 biçiminde yaz.');
    if (mode === 'weekdays' && days.length === 0) return setError('En az bir gün seç.');
    const next: Reminder =
      mode === 'none'
        ? { mode, clientCanChange: true }
        : mode === 'daily'
          ? { mode, time: tm, clientCanChange: true }
          : { mode, time: tm, days: [...days].sort(), clientCanChange: true };
    const { error: e } = await supabase.rpc('set_my_reminder', {
      p_assignment_id: assignmentId,
      p_reminder: next,
    });
    if (e) return setError('Kaydedilemedi.');
    onSaved(next);
  }

  const pill = (on: boolean) => [
    styles.pill,
    { borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accent : 'transparent' },
  ];
  const pillText = (on: boolean) => ({ color: on ? '#fff' : t.text, fontWeight: '600' as const });

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {MODES.map((m) => (
          <Pressable
            key={m.mode}
            accessibilityRole="radio"
            accessibilityState={{ selected: mode === m.mode }}
            onPress={() => setMode(m.mode)}
            style={pill(mode === m.mode)}
          >
            <Text style={pillText(mode === m.mode)}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      {mode === 'weekdays' && (
        <View style={styles.row}>
          {DAY_LABEL.map((d, i) => {
            const on = days.includes(i + 1);
            return (
              <Pressable
                key={d}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => setDays(on ? days.filter((x) => x !== i + 1) : [...days, i + 1])}
                style={pill(on)}
              >
                <Text style={pillText(on)}>{d}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {mode !== 'none' && (
        <TextInput
          value={time}
          onChangeText={setTime}
          keyboardType="numbers-and-punctuation"
          maxLength={5}
          accessibilityLabel="Saat"
          style={[styles.input, { color: t.text, borderColor: t.line }]}
        />
      )}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <Pressable onPress={() => void save()} accessibilityRole="button" hitSlop={8}>
        <Text style={{ color: t.accent, fontWeight: '700', fontSize: 16 }}>Kaydet</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 16, width: 100 },
});
