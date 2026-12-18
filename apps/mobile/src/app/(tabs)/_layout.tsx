import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/tabs';
import { ActivityIndicator, Text, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { useMode } from '../../lib/mode';
import { isConfigured } from '../../lib/supabase';
import { DeskOnlyScreen } from '../../screens/DeskOnlyScreen';
import { LoginScreen } from '../../screens/LoginScreen';
import { useTheme } from '../../theme';

/**
 * Alt sekmeler role göre: danışan Bugün/Programım/Randevu/Mesajlar/Menü,
 * uzman Bugün/Danışanlar/Randevu/Mesajlar/Menü. Gizli sekme href: null.
 */

// Ionicons'ta hem dolu hem -outline hâli olan adlar; tür denetimi ikisini de doğrular.
type IconBase = 'home' | 'document-text' | 'people' | 'calendar' | 'chatbubble' | 'menu';

export default function TabsLayout() {
  const t = useTheme();
  const { loading, session } = useAuth();
  const { mode, unread, messagesOn, deskOnly } = useMode();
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
  if (deskOnly) return <DeskOnlyScreen />;
  const expert = mode === 'expert';
  // Çizgi simgeler (Ionicons, Expo Go'da hazır); seçili sekmede dolu hâli.
  const icon = (name: IconBase) => ({
    tabBarIcon: ({ focused, size }: { focused: boolean; size: number }) => (
      <Ionicons
        name={focused ? name : `${name}-outline`}
        color={focused ? t.accent : t.muted}
        size={size - 2}
      />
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
      <Tabs.Screen name="index" options={{ title: 'Bugün', ...icon('home') }} />
      <Tabs.Screen
        name="program"
        options={{
          title: 'Programım',
          ...icon('document-text'),
          ...(expert ? { href: null } : {}),
        }}
      />
      <Tabs.Screen
        name="danisanlar"
        options={{ title: 'Danışanlar', ...icon('people'), ...(expert ? {} : { href: null }) }}
      />
      <Tabs.Screen
        name="randevu"
        options={{ title: expert ? 'Ajanda' : 'Randevu', ...icon('calendar') }}
      />
      <Tabs.Screen
        name="mesajlar"
        options={{
          title: 'Mesajlar',
          ...icon('chatbubble'),
          ...(messagesOn ? {} : { href: null }),
          ...(unread > 0 ? { tabBarBadge: unread } : {}),
        }}
      />
      <Tabs.Screen name="menu" options={{ title: 'Menü', ...icon('menu') }} />
    </Tabs>
  );
}
