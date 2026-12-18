import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import type { Theme } from '../theme';

export interface MoodOption {
  key: string;
  emoji: string;
  label: string;
}

/**
 * Bir duyguya dokununca alttan açılan yazma alanı. Not boş bırakılabilir;
 * paylaşım varsayılanı yönetici ayarından gelir (önerilen: kapalı).
 */
export function MoodSheet({
  mood,
  moods,
  prompt,
  shareDefault,
  onClose,
  t,
}: {
  mood: string | null;
  moods: MoodOption[];
  prompt: string;
  shareDefault: boolean;
  onClose: (saved: boolean) => void;
  t: Theme;
}) {
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState(mood);
  const [note, setNote] = useState('');
  const [share, setShare] = useState(shareDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSel(mood);
    setNote('');
    setShare(shareDefault);
    setError(null);
  }, [mood, shareDefault]);

  async function save() {
    if (!sel) return;
    setBusy(true);
    const { error } = await supabase
      .from('mood_entries')
      .insert({ mood: sel, note: note.trim(), shared: share });
    setBusy(false);
    if (error) return setError('Kaydedilemedi. İnternet bağlantını kontrol edip yeniden dene.');
    onClose(true);
  }

  const current = moods.find((m) => m.key === sel);
  return (
    <Modal
      visible={mood !== null}
      animationType="slide"
      transparent
      onRequestClose={() => onClose(false)}
    >
      <Pressable style={styles.dim} onPress={() => onClose(false)} accessibilityLabel="Kapat" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View
          style={[styles.sheet, { backgroundColor: t.surface, paddingBottom: insets.bottom + 16 }]}
        >
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
            <View style={styles.head}>
              <Text style={[styles.title, { color: t.text }]}>
                {current
                  ? `${current.emoji} ${current.label} hissediyorsun`
                  : 'Nasıl hissediyorsun?'}
              </Text>
              <Pressable onPress={() => onClose(false)} hitSlop={12} accessibilityRole="button">
                <Text style={{ color: t.muted, fontSize: 15 }}>Vazgeç</Text>
              </Pressable>
            </View>
            <View style={styles.row}>
              {moods.map((m) => {
                const on = m.key === sel;
                return (
                  <Pressable
                    key={m.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={m.label}
                    onPress={() => setSel(m.key)}
                    style={[
                      styles.chip,
                      {
                        borderColor: on ? t.accent : t.line,
                        borderWidth: on ? 2 : 1,
                        backgroundColor: on ? t.accentSoft : t.surface,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 22 }}>{m.emoji}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>
              {prompt}
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={8000}
              placeholder="Yazmak istediklerin…"
              placeholderTextColor={t.muted}
              style={[styles.input, { borderColor: t.line, color: t.text }]}
              textAlignVertical="top"
            />
            <View style={[styles.switchRow, { borderTopColor: t.line }]}>
              <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>Uzmanımla paylaş</Text>
              <Switch
                value={share}
                onValueChange={setShare}
                trackColor={{ true: t.accent }}
                accessibilityLabel="Uzmanımla paylaş"
              />
            </View>
            {error && <Text style={{ color: t.error }}>{error}</Text>}
            <Pressable
              accessibilityRole="button"
              disabled={busy || !sel}
              onPress={() => void save()}
              style={[styles.btn, { backgroundColor: t.accent, opacity: busy ? 0.6 : 1 }]}
            >
              <Text style={styles.btnText}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Text>
            </Pressable>
            <Text style={{ color: t.muted, fontSize: 12, textAlign: 'center' }}>
              Notların anlık takip edilmez. Acil bir durumda 112'yi ara.
            </Text>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '92%' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '700', flex: 1 },
  row: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, borderRadius: 14, alignItems: 'center', paddingVertical: 8 },
  input: { borderWidth: 1, borderRadius: 12, minHeight: 140, padding: 12, fontSize: 15 },
  switchRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingTop: 10 },
  btn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
