import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getPrefs, setPrefs } from '../lib/prefs';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';

export function MenuScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [moodShown, setMoodShown] = useState(true);

  useFocusEffect(
    useCallback(() => {
      void getPrefs().then((p) => setMoodShown(!p.moodHidden));
    }, []),
  );

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 16 }]}
    >
      <Text style={[styles.title, { color: t.text }]}>Menü</Text>
      <View style={[styles.card, styles.row, { backgroundColor: t.surface, borderColor: t.line }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: t.text }]}>Ana ekranda duygu kartı</Text>
          <Text style={{ color: t.muted }}>"Bugün nasıl hissediyorsun?"</Text>
        </View>
        <Switch
          value={moodShown}
          trackColor={{ true: t.accent }}
          onValueChange={(v) => {
            setMoodShown(v);
            void setPrefs({ moodHidden: !v });
          }}
          accessibilityLabel="Ana ekranda duygu kartı"
        />
      </View>
      <MenuItem t={t} label="Duygu notlarım" hint="Yazdıkların ve paylaşım durumu" to="/duygular" />
      <MenuItem
        t={t}
        label="Widget'ım"
        hint="Telefonun ana ekranında neler görünsün"
        to="/widget"
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => void supabase.auth.signOut()}
        style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
      >
        <Text style={[styles.label, { color: t.error }]}>Çıkış yap</Text>
      </Pressable>
    </ScrollView>
  );
}

function MenuItem({
  label,
  hint,
  to,
  t,
}: {
  label: string;
  hint: string;
  to: '/duygular' | '/widget';
  t: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(to)}
      style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
    >
      <Text style={[styles.label, { color: t.text }]}>{label}</Text>
      <Text style={{ color: t.muted }}>{hint}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 10 },
  title: { fontSize: 28, fontWeight: '800', marginBottom: 6 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 16, fontWeight: '600' },
});
