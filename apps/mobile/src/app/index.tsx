import { ActivityIndicator, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { isConfigured } from '../lib/supabase';
import { LoginScreen } from '../screens/LoginScreen';
import { ThisWeekScreen } from '../screens/ThisWeekScreen';

export default function Index() {
  const { loading, session } = useAuth();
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
  return session ? <ThisWeekScreen /> : <LoginScreen />;
}
