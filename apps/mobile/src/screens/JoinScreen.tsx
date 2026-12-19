import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMode } from '../lib/mode';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

interface InviteInfo {
  role: string;
  workspace?: string;
  claim?: boolean;
  name?: string;
}

/**
 * "Davet kodum var": kliniğin verdiği kodla katılma. Giriş yapılmamışsa önce hesap
 * açılır; kişiye özel kodda klinikteki kayıt ve randevular bu hesaba geçer.
 * Uzman/klinik davetleri panelden (web) kullanılır; burada yalnız danışan kodu.
 */
export function JoinScreen({ onBack }: { onBack?: () => void }) {
  const t = useTheme();
  const { reload } = useMode();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [info, setInfo] = useState<InviteInfo | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
  }, []);

  // Kod yazıldıkça kimin daveti olduğu gösterilir (tek küçük istek).
  useEffect(() => {
    const c = code.trim();
    if (c.length < 6) return setInfo(undefined);
    let alive = true;
    const timer = setTimeout(() => {
      void supabase.rpc('check_invite', { p_code: c }).then(({ data }) => {
        if (!alive) return;
        const i = (data as InviteInfo | null) ?? null;
        setInfo(i);
        if (i?.name && !name) setName(i.name);
      });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code, name]);

  async function submit() {
    if (info?.role !== 'client') return;
    setBusy(true);
    setMsg(null);
    if (!signedIn) {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { display_name: name.trim() } },
      });
      if (error) {
        setBusy(false);
        return setMsg({ ok: false, text: error.message });
      }
      if (!data.session) {
        setBusy(false);
        return setMsg({
          ok: true,
          text: 'E-postana onay bağlantısı gönderdik. Onayladıktan sonra giriş yap ve "Davet kodum var" adımında aynı kodu yeniden gir.',
        });
      }
    }
    const { error } = await supabase.rpc('redeem_invite', { p_code: code.trim() });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: 'Katıldın. Hoş geldin!' });
    reload();
    onBack?.();
  }

  const input = [styles.input, { borderColor: t.line, color: t.text, backgroundColor: t.surface }];
  const staffCode = info && info.role !== 'client';
  const ready =
    !!info &&
    !staffCode &&
    (signedIn || (name.trim().length >= 2 && email.includes('@') && password.length >= 8));
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={styles.wrap}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.title, { color: t.text }]}>Davet kodum var</Text>
      <Text style={{ color: t.muted }}>Kliniğinin ya da uzmanının gönderdiği kodu gir.</Text>
      <TextInput
        style={input}
        placeholder="Davet kodu"
        placeholderTextColor={t.muted}
        autoCapitalize="characters"
        autoCorrect={false}
        value={code}
        onChangeText={(v) => setCode(v.toUpperCase())}
      />
      {info === null && <Text style={{ color: t.error }}>Kod geçersiz ya da süresi dolmuş.</Text>}
      {info && !staffCode && (
        <Text style={{ color: t.text }}>
          {info.workspace} seni davet ediyor
          {info.claim ? '. Randevuların bu hesaba taşınacak.' : '.'}
        </Text>
      )}
      {staffCode && (
        <Text style={{ color: t.error }}>
          Bu kod uzman ya da klinik çalışanları için. Lütfen bilgisayardan panelde kullan.
        </Text>
      )}
      {signedIn === false && info && !staffCode && (
        <View style={{ gap: 12 }}>
          <TextInput
            style={input}
            placeholder="Ad soyad"
            placeholderTextColor={t.muted}
            value={name}
            onChangeText={setName}
          />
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
          <TextInput
            style={input}
            placeholder="Şifre (en az 8 karakter)"
            placeholderTextColor={t.muted}
            secureTextEntry
            autoComplete="new-password"
            value={password}
            onChangeText={setPassword}
          />
        </View>
      )}
      {msg && <Text style={{ color: msg.ok ? t.text : t.error }}>{msg.text}</Text>}
      <Pressable
        accessibilityRole="button"
        disabled={busy || !ready}
        onPress={() => void submit()}
        style={[styles.button, { backgroundColor: t.accent, opacity: busy || !ready ? 0.5 : 1 }]}
      >
        <Text style={styles.buttonText}>
          {busy ? 'Bekle…' : signedIn ? 'Katıl' : 'Hesap oluştur ve katıl'}
        </Text>
      </Pressable>
      {onBack && (
        <Pressable accessibilityRole="button" onPress={onBack} hitSlop={8}>
          <Text style={{ color: t.accent, textAlign: 'center', marginTop: 4 }}>
            {signedIn ? 'Geri' : 'Girişe dön'}
          </Text>
        </Pressable>
      )}
      {signedIn && !onBack && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void supabase.auth.signOut()}
          hitSlop={8}
        >
          <Text style={{ color: t.muted, textAlign: 'center', marginTop: 4 }}>Çıkış yap</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 26, fontWeight: '600', marginBottom: 4 },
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
