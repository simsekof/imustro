import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { Back, Btn, Card, Section, Title, ui } from '../components/ui';
import { useMode } from '../lib/mode';
import {
  CONSENT_LABEL,
  cancelDeletion,
  type Deletion,
  exportMyData,
  loadDeletion,
  loadMyConsents,
  type MyConsent,
  requestDeletion,
  withdrawConsent,
} from '../lib/privacy';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';
import { MfaSetupView } from './MfaScreens';

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Menü › Gizlilik ve güvenlik: onaylarım, iki adımlı giriş, verilerimi indir, hesabımı sil. */
export function PrivacyScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { clientWs, me } = useMode();
  const { refreshAal } = useAuth();
  const [consents, setConsents] = useState<MyConsent[]>([]);
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const [factorId, setFactorId] = useState<string | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    if (clientWs) void loadMyConsents(clientWs).then(setConsents);
    if (me) void loadDeletion(me).then(setDeletion);
    void supabase.auth.mfa.listFactors().then(({ data }) => setFactorId(data?.totp[0]?.id ?? null));
  }, [clientWs, me]);
  useEffect(reload, [reload]);

  const active = consents.filter((c) => !c.withdrawn_at);

  function withdraw(c: MyConsent) {
    if (!clientWs) return;
    Alert.alert(
      'Onayı geri çek',
      `"${CONSENT_LABEL[c.kind]}" onayını geri çekersen, uygulamayı kullanmaya devam etmek için yeniden onaylaman istenir.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Geri çek',
          style: 'destructive',
          onPress: () => void withdrawConsent(clientWs, c.kind).then(reload),
        },
      ],
    );
  }

  async function download() {
    setBusy(true);
    setMsg(null);
    try {
      await exportMyData();
    } catch {
      setMsg('Dosya hazırlanamadı. Biraz sonra yeniden dene.');
    }
    setBusy(false);
  }

  function askDelete() {
    Alert.alert(
      'Hesabımı sil',
      'Hesabın bekleme süresinin sonunda kapanır; bu sürede vazgeçebilirsin. Kapanınca giriş yapamazsın, adın, telefonun ve duygu kayıtların silinir. Kliniğinin yasal olarak saklaması gereken kayıtlar saklama süresi dolunca silinir.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Silme talebi gönder',
          style: 'destructive',
          onPress: () =>
            void requestDeletion()
              .then(reload)
              .catch((e: Error) => setMsg(e.message)),
        },
      ],
    );
  }

  async function turnOffMfa() {
    if (!factorId) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    setMsg(
      error
        ? 'Kapatılamadı. Çıkış yapıp yeniden girdikten sonra dene.'
        : 'İki adımlı giriş kapatıldı.',
    );
    reload();
    refreshAal();
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 12 }]}
    >
      <Back label="Menü" t={t} />
      <Title text="Gizlilik ve güvenlik" t={t} />
      {msg && <Text style={{ color: t.text }}>{msg}</Text>}

      {clientWs && (
        <>
          <Section text="Onaylarım" t={t} />
          {active.length === 0 && <Text style={{ color: t.muted }}>Henüz onay yok.</Text>}
          {active.map((c) => (
            <Card key={`${c.kind}-${c.version}`} t={t}>
              <Text style={{ color: t.text, fontWeight: '700' }}>{CONSENT_LABEL[c.kind]}</Text>
              <Text style={{ color: t.muted }}>
                {fmt(c.accepted_at)} · sürüm {c.version}
                {c.is_current ? '' : ' · güncellenmiş metin bekliyor'}
              </Text>
              <View style={{ marginTop: 6 }}>
                <Btn label="Onayı geri çek" kind="secondary" onPress={() => withdraw(c)} t={t} />
              </View>
            </Card>
          ))}
        </>
      )}

      <Section text="İki adımlı giriş" t={t} />
      <Card t={t}>
        {factorId === undefined ? null : factorId ? (
          <>
            <Text style={{ color: t.text }}>
              Açık. Girişte doğrulama uygulamandaki kod da istenir.
            </Text>
            <View style={{ marginTop: 6 }}>
              <Btn label="Kapat" kind="secondary" onPress={() => void turnOffMfa()} t={t} />
            </View>
          </>
        ) : setup ? (
          <MfaSetupView
            onDone={() => {
              setSetup(false);
              setMsg('İki adımlı giriş açıldı.');
              reload();
              refreshAal();
            }}
          />
        ) : (
          <>
            <Text style={{ color: t.muted }}>
              Şifren başkasının eline geçse bile hesabına girilemesin diye girişte telefonundaki
              doğrulama uygulamasından kod da istenir.
            </Text>
            <View style={{ marginTop: 6 }}>
              <Btn label="İki adımlı girişi aç" onPress={() => setSetup(true)} t={t} />
            </View>
          </>
        )}
      </Card>

      <Section text="Verilerim" t={t} />
      <Card t={t}>
        <Text style={{ color: t.muted }}>
          Hesabın, randevuların, onayların, duygu kayıtların, form ve ölçek yanıtların ve mesajların
          tek dosya olarak hazırlanır. Uzmanının kendi görüşme notları bu dosyada yer almaz.
        </Text>
        <View style={{ marginTop: 6 }}>
          <Btn
            label={busy ? 'Hazırlanıyor…' : 'Verilerimi indir'}
            disabled={busy}
            onPress={() => void download()}
            t={t}
          />
        </View>
      </Card>

      <Section text="Hesabım" t={t} />
      <Card t={t}>
        {deletion && !deletion.processed_at ? (
          <>
            <Text style={{ color: t.text }}>
              Hesabın {fmt(deletion.scheduled_for)} tarihinde kapanacak.
            </Text>
            <View style={{ marginTop: 6 }}>
              <Btn
                label="Vazgeç, hesabım kalsın"
                onPress={() => void cancelDeletion().then(reload)}
                t={t}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={{ color: t.muted }}>
              Hesabını silmek istersen talep gönder. Bekleme süresi içinde vazgeçebilirsin.
            </Text>
            <View style={{ marginTop: 6 }}>
              <Btn label="Hesabımı sil" kind="danger" onPress={askDelete} t={t} />
            </View>
          </>
        )}
      </Card>
    </ScrollView>
  );
}
