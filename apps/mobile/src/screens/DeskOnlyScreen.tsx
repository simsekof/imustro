import { Pressable, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/** Sekreter hesabı: randevu panosu bilgisayardaki panelde; telefonda ekran yok. */
export function DeskOnlyScreen() {
  const t = useTheme();
  return (
    <View
      style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 14, backgroundColor: t.bg }}
    >
      <Text style={{ fontSize: 24, fontWeight: '800', color: t.text }}>Bilgisayardan kullanın</Text>
      <Text style={{ color: t.muted, fontSize: 16 }}>
        Sekreter hesabıyla randevu panosu, istekler ve danışan listesi bilgisayardaki panelde
        açılır. Aynı e-posta ve şifreyle panelden giriş yapın.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void supabase.auth.signOut()}
        style={{
          borderWidth: 1,
          borderColor: t.line,
          backgroundColor: t.surface,
          borderRadius: 12,
          padding: 12,
          alignItems: 'center',
        }}
      >
        <Text style={{ color: t.error, fontWeight: '700' }}>Çıkış yap</Text>
      </Pressable>
    </View>
  );
}
