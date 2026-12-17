import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Appearance } from 'react-native';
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
