import { Tabs } from 'expo-router/tabs';
import { ActivityIndicator, type ColorValue, Text, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { useMode } from '../../lib/mode';
import { isConfigured } from '../../lib/supabase';
import { LoginScreen } from '../../screens/LoginScreen';
import { useTheme } from '../../theme';

/**
 * Alt sekmeler role göre: danışan Bugün/Programım/Randevu/Mesajlar/Menü,
 * uzman Bugün/Danışanlar/Randevu/Mesajlar/Menü. Gizli sekme href: null.
 */
export default function TabsLayout() {
  const t = useTheme();
  const { loading, session } = useAuth();
  const { mode, unread, messagesOn } = useMode();
  if (!isConfigured) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
        <Text>
          EXPO_PUBLIC_SUPABASE_URL ve EXPO_PUBLIC_SUPABASE_ANON_KEY tanımlı değil (.env.example).
        </Text>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!session) return <LoginScreen />;
  const expert = mode === 'expert';
  const icon = (glyph: string) => ({
    tabBarIcon: ({ color }: { color: ColorValue }) => (
      <Text style={{ color, fontSize: 18, fontWeight: '700' }}>{glyph}</Text>
    ),
  });
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.muted,
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: t.line },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Bugün', ...icon('⌂') }} />
      <Tabs.Screen
        name="program"
        options={{ title: 'Programım', ...icon('▤'), ...(expert ? { href: null } : {}) }}
      />
      <Tabs.Screen
        name="danisanlar"
        options={{ title: 'Danışanlar', ...icon('☺'), ...(expert ? {} : { href: null }) }}
      />
      <Tabs.Screen
        name="randevu"
        options={{ title: expert ? 'Ajanda' : 'Randevu', ...icon('◷') }}
      />
      <Tabs.Screen
        name="mesajlar"
        options={{
          title: 'Mesajlar',
          ...icon('✉'),
          ...(messagesOn ? {} : { href: null }),
          ...(unread > 0 ? { tabBarBadge: unread } : {}),
        }}
      />
      <Tabs.Screen name="menu" options={{ title: 'Menü', ...icon('≡') }} />
    </Tabs>
  );
}
