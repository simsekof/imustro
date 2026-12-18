import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, Card, Title, ui } from '../components/ui';
import { acceptConsents, CONSENT_LABEL, type PendingConsent } from '../lib/privacy';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme';

/**
 * Uygulamayı kullanmadan önce: klinikteki geçerli metinler, her biri ayrı onay.
 * Metin değişmişse yalnız değişen metin yeniden sorulur.
 */
export function ConsentScreen({
  workspaceId,
  docs,
  failed,
  onDone,
}: {
  workspaceId: string;
  docs: PendingConsent[];
  /** Metinler yüklenemedi: yeniden dene sunulur, Acil yine açıktır. */
  failed?: boolean;
  onDone: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(docs[0]?.document_id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = docs.every((d) => checked[d.document_id]);
  const renewed = docs.some((d) => d.renewed);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await acceptConsents(
        workspaceId,
        docs.map((d) => d.document_id),
      );
      onDone();
    } catch {
      setError('Kaydedilemedi. İnternet bağlantını kontrol edip yeniden dene.');
    }
    setBusy(false);
  }

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 16 }]}
    >
      <EmergencyBar />
      <Title text={renewed ? 'Güncellenen metinler' : 'Başlamadan önce'} t={t} />
      {failed && (
        <>
          <Text style={{ color: t.error }}>
            Metinler yüklenemedi. İnternet bağlantını kontrol edip yeniden dene.
          </Text>
          <Btn label="Yeniden dene" onPress={onDone} t={t} />
        </>
      )}
      <Text style={{ color: t.muted }}>
        {renewed
          ? 'Kliniğin bazı metinleri güncelledi. Devam etmek için yeni hâllerini okuyup onaylaman gerekiyor.'
          : 'Kliniğinle çalışmaya başlamadan önce aşağıdaki metinleri okuyup her birini ayrı ayrı onaylaman gerekiyor.'}
      </Text>
      {docs.map((d) => {
        const on = !!checked[d.document_id];
        const expanded = open === d.document_id;
        return (
          <Card key={d.document_id} t={t} highlight={on}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : d.document_id)}
            >
              <Text style={{ color: t.muted, fontSize: 12, fontWeight: '700' }}>
                {CONSENT_LABEL[d.kind].toLocaleUpperCase('tr')}
              </Text>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>{d.title}</Text>
              <Text style={{ color: t.accent, marginTop: 2 }}>
                {expanded ? 'Metni kapat' : 'Metni oku'}
              </Text>
            </Pressable>
            {expanded && (
              <Text style={{ color: t.text, lineHeight: 21, marginTop: 6 }}>{d.body}</Text>
            )}
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => setChecked({ ...checked, [d.document_id]: !on })}
              style={[ui.row, { marginTop: 8 }]}
            >
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  borderWidth: 2,
                  borderColor: on ? t.accent : t.line,
                  backgroundColor: on ? t.accent : t.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {on && <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text>}
              </View>
              <Text style={{ color: t.text, flex: 1 }}>{d.accept_label}</Text>
            </Pressable>
          </Card>
        );
      })}
      {error && <Text style={{ color: t.error }}>{error}</Text>}
      {!failed && (
        <Btn
          label={busy ? 'Kaydediliyor…' : 'Devam et'}
          disabled={!all || busy}
          onPress={() => void submit()}
          t={t}
        />
      )}
      <Text style={{ color: t.muted, fontSize: 12 }}>
        Onaylarını istediğin zaman Menü › Gizlilik ve güvenlik'ten görebilir ya da geri
        çekebilirsin.
      </Text>
      <Btn
        label="Gizlilik: onaylarım, verilerimi indir, hesabımı sil"
        kind="secondary"
        onPress={() => router.push('/gizlilik')}
        t={t}
      />
      <Btn label="Çıkış yap" kind="secondary" onPress={() => void supabase.auth.signOut()} t={t} />
    </ScrollView>
  );
}

/** Onay ekranında da acil yardım her zaman açık. */
function EmergencyBar() {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => void Linking.openURL('tel:112')}
      style={{
        backgroundColor: '#fde8e8',
        borderRadius: 12,
        padding: 12,
      }}
    >
      <Text style={{ color: '#b3261e', fontWeight: '800' }}>Acil durumda 112'yi ara</Text>
      <Text style={{ color: t.text, fontSize: 12 }}>
        Kendine ya da başkasına zarar verme düşüncen varsa hemen 112'yi ara.
      </Text>
    </Pressable>
  );
}
