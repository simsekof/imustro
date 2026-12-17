import { type ErrorBoundaryProps, router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Appearance, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../auth/AuthProvider';
import { ModeProvider } from '../lib/mode';

// Telefon koyu modda olsa da uygulama açık temayla açılır (onaylı tasarım).
// app.json'daki userInterfaceStyle Expo Go'da uygulanmayabilir; bu çağrı klavye,
// uyarı ve seçici gibi sistem parçalarını da açık tutar.
Appearance.setColorScheme('light');

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ModeProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }} />
        </ModeProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

/**
 * Bir ekranda hata çıkarsa uygulama beyaz kalmaz: kısa bir not + "Yeniden dene".
 * Dış hata izleme hizmeti yok (maliyet, KVKK); hata ayrıntısı gösterilmez.
 */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        padding: 24,
        gap: 12,
        backgroundColor: '#f7f7f5',
      }}
    >
      <Text style={{ fontSize: 20, fontWeight: '800', color: '#1d1d1b' }}>
        Burada bir sorun oldu
      </Text>
      <Text style={{ color: '#6b6b66' }}>
        Bu ekran açılamadı. Yeniden deneyebilir ya da ana ekrana dönebilirsin.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={{ backgroundColor: '#3d6b5a', borderRadius: 12, padding: 12, alignItems: 'center' }}
      >
        <Text style={{ color: '#fff', fontWeight: '700' }}>Yeniden dene</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => router.replace('/')}>
        <Text style={{ color: '#3d6b5a', fontWeight: '700', textAlign: 'center' }}>Ana ekran</Text>
      </Pressable>
    </View>
  );
}
