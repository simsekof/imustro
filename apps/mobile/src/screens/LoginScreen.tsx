import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';
import { JoinScreen } from './JoinScreen';

export function LoginScreen() {
  const t = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);
  const [joining, setJoining] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    if (forgot) {
      // Bağlantı web'deki "Yeni şifre" sayfasını açar; adres tanımlı değilse
      // Supabase'in Site URL'i kullanılır. Hesap olsun olmasın aynı yanıt verilir.
      const base = process.env.EXPO_PUBLIC_PANEL_URL;
      await supabase.auth.resetPasswordForEmail(
        email.trim(),
        base ? { redirectTo: `${base.replace(/\/$/, '')}/sifre-yenile` } : {},
      );
      setSent(true);
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setError('E-posta veya şifre hatalı.');
    }
    setBusy(false);
  }

  const input = [styles.input, { borderColor: t.line, color: t.text, backgroundColor: t.surface }];
  if (joining) return <JoinScreen onBack={() => setJoining(false)} />;
  return (
    <View style={[styles.wrap, { backgroundColor: t.bg }]}>
      <Text style={[styles.title, { color: t.text }]}>Hoş geldin</Text>
      <TextInput
        style={input}
        placeholder="E-posta"
        placeholderTextColor={t.muted}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />
      {!forgot && (
        <TextInput
          style={input}
          placeholder="Şifre"
          placeholderTextColor={t.muted}
          secureTextEntry
          autoComplete="current-password"
          value={password}
          onChangeText={setPassword}
        />
      )}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {sent ? (
        <Text style={{ color: t.text }}>
          Bu adresle bir hesap varsa şifre yenileme bağlantısı gönderildi. E-postanı kontrol et.
        </Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void submit()}
          style={[styles.button, { backgroundColor: t.accent, opacity: busy ? 0.5 : 1 }]}
        >
          <Text style={styles.buttonText}>
            {busy ? 'Bekle…' : forgot ? 'Yenileme bağlantısı gönder' : 'Giriş yap'}
          </Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setForgot(!forgot);
          setSent(false);
          setError(null);
        }}
        hitSlop={8}
      >
        <Text style={{ color: t.accent, textAlign: 'center', marginTop: 4 }}>
          {forgot ? 'Girişe dön' : 'Şifremi unuttum'}
        </Text>
      </Pressable>
      {!forgot && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setJoining(true)}
          style={[styles.button, { borderWidth: 1, borderColor: t.accent, marginTop: 16 }]}
        >
          <Text style={[styles.buttonText, { color: t.accent }]}>Davet kodum var</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 26, fontWeight: '600', marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  button: { borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
