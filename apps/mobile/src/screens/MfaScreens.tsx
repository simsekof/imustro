import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { Btn, Title, ui } from '../components/ui';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';

const codeOk = (c: string) => /^\d{6}$/.test(c);

function CodeInput({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: Theme;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="6 haneli kod"
      placeholderTextColor={t.muted}
      accessibilityLabel="Doğrulama kodu"
      style={{
        borderWidth: 1,
        borderColor: t.line,
        borderRadius: 10,
        padding: 12,
        fontSize: 20,
        letterSpacing: 4,
        color: t.text,
        backgroundColor: t.surface,
      }}
    />
  );
}

/**
 * Doğrulama uygulamasını bağlama. Telefonda karekod okutulamadığı için uygulama
 * doğrudan açılır (otpauth bağlantısı) ya da anahtar elle girilir.
 */
export function MfaSetupView({ onDone }: { onDone: () => void }) {
  const t = useTheme();
  const [factor, setFactor] = useState<{ id: string; secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    setError(null);
    const { data: list } = await supabase.auth.mfa.listFactors();
    for (const f of list?.all ?? []) {
      if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `Imustro ${new Date().toISOString().slice(0, 10)}`,
    });
    setBusy(false);
    if (error || !data) return setError('Kurulum başlatılamadı. Biraz sonra yeniden dene.');
    setFactor({ id: data.id, secret: data.totp.secret, uri: data.totp.uri });
  }

  async function verify() {
    if (!factor) return;
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (error) return setError('Kod doğru değil. Uygulamadaki güncel kodu yaz.');
    onDone();
  }

  if (!factor) {
    return (
      <View style={{ gap: 10 }}>
        <Text style={{ color: t.muted }}>
          Telefonuna bir doğrulama uygulaması kur (ör. Google Authenticator ya da Microsoft
          Authenticator). Girişte şifrenin yanında bu uygulamadaki 6 haneli kod da istenir.
        </Text>
        <Btn
          label={busy ? 'Hazırlanıyor…' : 'Kurulumu başlat'}
          onPress={() => void start()}
          t={t}
          disabled={busy}
        />
        {error && <Text style={{ color: t.error }}>{error}</Text>}
      </View>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: t.text }}>1. Doğrulama uygulamasına bu hesabı ekle:</Text>
      <Btn
        label="Doğrulama uygulamasında aç"
        kind="secondary"
        onPress={() =>
          void Linking.openURL(factor.uri).catch(() =>
            setError('Doğrulama uygulaması bulunamadı. Anahtarı elle gir.'),
          )
        }
        t={t}
      />
      <Text style={{ color: t.muted }}>Ya da uygulamaya bu anahtarı elle gir:</Text>
      <Text selectable style={{ color: t.text, fontWeight: '700', letterSpacing: 1 }}>
        {factor.secret}
      </Text>
      <Text style={{ color: t.text }}>2. Uygulamadaki 6 haneli kodu yaz:</Text>
      <CodeInput value={code} onChange={setCode} t={t} />
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <Btn
        label={busy ? 'Doğrulanıyor…' : 'Onayla ve aç'}
        disabled={busy || !codeOk(code)}
        onPress={() => void verify()}
        t={t}
      />
    </View>
  );
}

/** Şifreden sonra kod ekranı. */
export function MfaChallengeScreen() {
  const t = useTheme();
  const { refreshAal } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    const { data } = await supabase.auth.mfa.listFactors();
    const factorId = data?.totp[0]?.id;
    const res = factorId
      ? await supabase.auth.mfa.challengeAndVerify({ factorId, code })
      : { error: new Error('no factor') };
    setBusy(false);
    if (res.error) return setError('Kod doğru değil. Uygulamadaki güncel kodu yaz.');
    refreshAal();
  }

  return (
    <View style={[ui.page, { flex: 1, justifyContent: 'center', backgroundColor: t.bg }]}>
      <Title text="Doğrulama kodu" t={t} />
      <Text style={{ color: t.muted }}>Doğrulama uygulamandaki 6 haneli kodu yaz.</Text>
      <CodeInput value={code} onChange={setCode} t={t} />
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      <Btn
        label={busy ? 'Doğrulanıyor…' : 'Devam et'}
        disabled={busy || !codeOk(code)}
        onPress={() => void submit()}
        t={t}
      />
      <Btn label="Çıkış yap" kind="secondary" onPress={() => void supabase.auth.signOut()} t={t} />
    </View>
  );
}

/** Klinik zorunlu tuttu, henüz kurulmadı (uzman modu). */
export function MfaRequiredScreen() {
  const t = useTheme();
  const { refreshAal } = useAuth();
  return (
    <View style={[ui.page, { flex: 1, justifyContent: 'center', backgroundColor: t.bg }]}>
      <Title text="İki adımlı giriş gerekli" t={t} />
      <Text style={{ color: t.muted }}>
        Kliniğin, danışan bilgilerinin güvenliği için iki adımlı girişi zorunlu tutuyor. Bir kez
        kurman yeterli.
      </Text>
      <MfaSetupView onDone={refreshAal} />
      <Btn label="Çıkış yap" kind="secondary" onPress={() => void supabase.auth.signOut()} t={t} />
    </View>
  );
}
