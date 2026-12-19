import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/tabs';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { loadSettings } from '../../lib/clientData';
import { useMode } from '../../lib/mode';
import { loadPendingConsents, type PendingConsent } from '../../lib/privacy';
import { isConfigured } from '../../lib/supabase';
import { ConsentScreen } from '../../screens/ConsentScreen';
import { DeskOnlyScreen } from '../../screens/DeskOnlyScreen';
import { JoinScreen } from '../../screens/JoinScreen';
import { LoginScreen } from '../../screens/LoginScreen';
import { MfaChallengeScreen, MfaRequiredScreen } from '../../screens/MfaScreens';
import { useTheme } from '../../theme';

/**
 * Alt sekmeler role göre: danışan Bugün/Programım/Randevu/Mesajlar/Menü,
 * uzman Bugün/Danışanlar/Randevu/Mesajlar/Menü. Gizli sekme href: null.
 */

// Ionicons'ta hem dolu hem -outline hâli olan adlar; tür denetimi ikisini de doğrular.
type IconBase = 'home' | 'document-text' | 'people' | 'calendar' | 'chatbubble' | 'menu';

export default function TabsLayout() {
  const t = useTheme();
  const { loading, session, aal } = useAuth();
  const { mode, unread, messagesOn, deskOnly, clientWs, staffWs, ready } = useMode();
  // Danışan: klinikteki onaylanmamış metinler (açılışta tek RPC).
  const [pending, setPending] = useState<PendingConsent[] | 'error' | null>(null);
  const [consentVersion, setConsentVersion] = useState(0);
  const signedIn = !!session;
  useEffect(() => {
    void consentVersion;
    if (!signedIn || !clientWs || mode !== 'client') {
      setPending(null);
      return;
    }
    let alive = true;
    loadPendingConsents(clientWs)
      .then((p) => alive && setPending(p))
      .catch(() => alive && setPending('error'));
    return () => {
      alive = false;
    };
  }, [signedIn, clientWs, mode, consentVersion]);
  // Uzman: klinik iki adımlı girişi zorunlu tuttu mu?
  const [mfaRequired, setMfaRequired] = useState(false);
  useEffect(() => {
    if (!signedIn || !staffWs) {
      setMfaRequired(false);
      return;
    }
    void loadSettings(staffWs).then((get) =>
      setMfaRequired(get('security.staff_mfa_required') === true),
    );
  }, [signedIn, staffWs]);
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
  if (aal?.next === 'aal2' && aal.current !== 'aal2') return <MfaChallengeScreen />;
  if (deskOnly) return <DeskOnlyScreen />;
  // Hesabı var ama hiçbir kliniğe bağlı değil: davet koduyla katılır.
  if (ready && !clientWs && !staffWs) return <JoinScreen />;
  if (mode === 'expert' && mfaRequired && aal?.next === 'aal1') return <MfaRequiredScreen />;
  // Yalnız "kapatan" metinler uygulamayı durdurur; uzaktan görüşme onayı görüşmede istenir.
  const blocking = pending === 'error' ? [] : (pending ?? []).filter((d) => d.blocking);
  if (mode === 'client' && clientWs && (pending === 'error' || blocking.length > 0)) {
    return (
      <ConsentScreen
        workspaceId={clientWs}
        docs={blocking}
        failed={pending === 'error'}
        onDone={() => setConsentVersion((v) => v + 1)}
      />
    );
  }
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
