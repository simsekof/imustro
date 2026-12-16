import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMode } from '../lib/mode';
import { getPrefs, setPrefs } from '../lib/prefs';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';

export function MenuScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [moodShown, setMoodShown] = useState(true);
  const { mode, canSwitch, setMode, myMessaging, clinicMessaging, setMyMessaging } = useMode();
  const [msgError, setMsgError] = useState<string | null>(null);
  const expert = mode === 'expert';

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
      {canSwitch && (
        <MenuItem
          t={t}
          label={expert ? 'Danışan olarak kullan' : 'Uzman olarak kullan'}
          hint="Bu hesabın iki rolü var; ekranlar role göre değişir"
          onPress={() => setMode(expert ? 'client' : 'expert')}
        />
      )}
      {expert && (
        <View
          style={[styles.card, styles.row, { backgroundColor: t.surface, borderColor: t.line }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: t.text }]}>
              Danışanlarım bana mesaj yazabilsin
            </Text>
            <Text style={{ color: t.muted }}>
              {!clinicMessaging
                ? 'Kurumun mesajlaşmayı kapattı.'
                : myMessaging
                  ? 'Açık: danışanlarınla yazışabilirsin.'
                  : 'Kapalı: iletişim yalnız randevu erteleme ve iptal notuyla olur. Eski mesajlar silinmez.'}
            </Text>
            {msgError && <Text style={{ color: t.error }}>{msgError}</Text>}
          </View>
          <Switch
            value={clinicMessaging && myMessaging}
            disabled={!clinicMessaging}
            trackColor={{ true: t.accent }}
            onValueChange={(v) => void setMyMessaging(v).then(setMsgError)}
            accessibilityLabel="Danışanlarım bana mesaj yazabilsin"
          />
        </View>
      )}
      {expert ? (
        <MenuItem
          t={t}
          label="Uygun saatlerim"
          hint="Danışanların erteleyebileceği haftalık saatler"
          onPress={() => router.push('/uygun-saatler')}
        />
      ) : (
        <>
          <View
            style={[styles.card, styles.row, { backgroundColor: t.surface, borderColor: t.line }]}
          >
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
          <MenuItem
            t={t}
            label="Ölçeklerim"
            hint="Doldurduğun ölçekler ve tarihleri"
            onPress={() => router.push('/olceklerim')}
          />
          <MenuItem
            t={t}
            label="Duygu notlarım"
            hint="Yazdıkların ve paylaşım durumu"
            onPress={() => router.push('/duygular')}
          />
          <MenuItem
            t={t}
            label="Widget'ım"
            hint="Telefonun ana ekranında neler görünsün"
            onPress={() => router.push('/widget')}
          />
        </>
      )}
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
  onPress,
  t,
}: {
  label: string;
  hint: string;
  onPress: () => void;
  t: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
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
