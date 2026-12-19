import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMode } from '../lib/mode';
import {
  loadMutes,
  PUSH_KINDS,
  type PushKind,
  registerPush,
  setMute,
  unregisterPush,
} from '../lib/push';
import { supabase } from '../lib/supabase';
import { type Theme, useTheme } from '../theme';

export function MenuScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { mode, canSwitch, setMode, myMessaging, clinicMessaging, setMyMessaging } = useMode();
  const [msgError, setMsgError] = useState<string | null>(null);
  const expert = mode === 'expert';

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 16 }]}
    >
      <Text style={[styles.title, { color: t.text }]}>Menü</Text>
      {canSwitch && (
        <MenuItem
          t={t}
          label={expert ? 'Danışan olarak kullan' : 'Uzman olarak kullan'}
          hint="Bu hesabın iki rolü var; ekranlar role göre değişir"
          onPress={() => setMode(expert ? 'client' : 'expert')}
        />
      )}
      {expert && (
        <View
          style={[styles.card, styles.row, { backgroundColor: t.surface, borderColor: t.line }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: t.text }]}>
              Danışanlarım bana mesaj yazabilsin
            </Text>
            <Text style={{ color: t.muted }}>
              {!clinicMessaging
                ? 'Kurumun mesajlaşmayı kapattı.'
                : myMessaging
                  ? 'Açık: danışanlarınla yazışabilirsin.'
                  : 'Kapalı: iletişim yalnız randevu erteleme ve iptal notuyla olur. Eski mesajlar silinmez.'}
            </Text>
            {msgError && <Text style={{ color: t.error }}>{msgError}</Text>}
          </View>
          <Switch
            value={clinicMessaging && myMessaging}
            disabled={!clinicMessaging}
            trackColor={{ true: t.accent }}
            onValueChange={(v) => void setMyMessaging(v).then(setMsgError)}
            accessibilityLabel="Danışanlarım bana mesaj yazabilsin"
          />
        </View>
      )}
      {expert ? (
        <MenuItem
          t={t}
          label="Kendi randevu saatlerim"
          hint="Danışanların erteleyebileceği haftalık saatler"
          onPress={() => router.push('/uygun-saatler')}
        />
      ) : (
        <>
          <MenuItem
            t={t}
            label="Ölçeklerim"
            hint="Doldurduğun ölçekler ve tarihleri"
            onPress={() => router.push('/olceklerim')}
          />
          <MenuItem
            t={t}
            label="Duygu Kartları"
            hint="Yazdıkların ve paylaşım durumu"
            onPress={() => router.push('/duygular')}
          />
          <PhoneCard t={t} />
          <MenuItem
            t={t}
            label="Widget'ım"
            hint="Telefonun ana ekranında neler görünsün"
            onPress={() => router.push('/widget')}
          />
        </>
      )}
      <PushCard t={t} />
      <MenuItem
        t={t}
        label="Davet kodu gir"
        hint="Başka bir klinikten ya da uzmandan kod aldıysan"
        onPress={() => router.push('/davet')}
      />
      <MenuItem
        t={t}
        label="Gizlilik ve güvenlik"
        hint="Onaylarım, iki adımlı giriş, verilerimi indir, hesabımı sil"
        onPress={() => router.push('/gizlilik')}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => void unregisterPush().then(() => supabase.auth.signOut())}
        style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
      >
        <Text style={[styles.label, { color: t.error }]}>Çıkış yap</Text>
      </Pressable>
    </ScrollView>
  );
}

/** Bildirimler: bu telefonun durumu ve türleri tek tek kapatma. */
function PushCard({ t }: { t: Theme }) {
  const { me } = useMode();
  const [state, setState] = useState<Awaited<ReturnType<typeof registerPush>> | null>(null);
  const [mutes, setMutes] = useState<Set<PushKind> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    void registerPush(me).then(setState);
    void loadMutes().then(setMutes);
  }, [me]);
  const note =
    state === 'on'
      ? 'Uygulama kapalıyken de bildirim alırsın. Gece saatlerinde gelenler sabaha bekletilir.'
      : state === 'denied'
        ? 'Telefonun ayarlarında Imustro bildirimlerine izin vermelisin.'
        : state === 'expo-go' || state === 'no-project'
          ? 'Uygulama kapalıyken bildirim, uygulamanın telefona kurulan sürümünde çalışır. Şimdilik hatırlatmalar telefonda kurulur.'
          : state === 'error'
            ? 'Bildirim şu an açılamadı; uygulamayı yeniden açınca tekrar denenir.'
            : '';
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line, gap: 8 }]}>
      <Text style={[styles.label, { color: t.text }]}>Bildirimler</Text>
      {!!note && <Text style={{ color: t.muted }}>{note}</Text>}
      {mutes &&
        PUSH_KINDS.map((k) => (
          <View key={k.kind} style={styles.row}>
            <Text style={{ color: t.text, flex: 1 }}>{k.label}</Text>
            <Switch
              value={!mutes.has(k.kind)}
              trackColor={{ true: t.accent }}
              accessibilityLabel={k.label}
              onValueChange={(on) => {
                const next = new Set(mutes);
                if (on) next.delete(k.kind);
                else next.add(k.kind);
                setMutes(next);
                void setMute(k.kind, !on).then(setErr);
              }}
            />
          </View>
        ))}
      {err && <Text style={{ color: t.error }}>{err}</Text>}
    </View>
  );
}

/** Telefonum: kliniğin (ve sekreterin) randevu için ulaşabileceği numara. */
function PhoneCard({ t }: { t: Theme }) {
  const { me } = useMode();
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    void supabase
      .from('client_contacts')
      .select('phone')
      .eq('client_id', me)
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        const p = (data as { phone: string } | null)?.phone ?? '';
        setPhone(p);
        setSaved(p);
      });
  }, [me]);
  async function save() {
    const { error } = await supabase.rpc('set_my_phone', { p_phone: phone });
    setMsg(error ? 'Numara kaydedilemedi. Örnek: +90 555 123 45 67' : 'Kaydedildi.');
    if (!error) setSaved(phone.trim());
  }
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.line, gap: 8 }]}>
      <Text style={[styles.label, { color: t.text }]}>Telefonum</Text>
      <Text style={{ color: t.muted }}>
        Kliniğin randevu için sana ulaşabileceği numara. Boş bırakırsan silinir.
      </Text>
      <TextInput
        value={phone}
        onChangeText={(v) => {
          setPhone(v);
          setMsg(null);
        }}
        keyboardType="phone-pad"
        maxLength={24}
        placeholder="+90 5xx xxx xx xx"
        placeholderTextColor={t.muted}
        accessibilityLabel="Telefon numaran"
        style={{
          borderWidth: 1,
          borderColor: t.line,
          borderRadius: 10,
          padding: 10,
          color: t.text,
        }}
      />
      {phone.trim() !== (saved ?? '') && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void save()}
          style={{ backgroundColor: t.accent, borderRadius: 10, padding: 10, alignItems: 'center' }}
        >
          <Text style={{ color: '#fff', fontWeight: '700' }}>Kaydet</Text>
        </Pressable>
      )}
      {msg && <Text style={{ color: t.muted }}>{msg}</Text>}
    </View>
  );
}

function MenuItem({
  label,
  hint,
  onPress,
  t,
}: {
  label: string;
  hint: string;
  onPress: () => void;
  t: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.card, { backgroundColor: t.surface, borderColor: t.line }]}
    >
      <Text style={[styles.label, { color: t.text }]}>{label}</Text>
      <Text style={{ color: t.muted }}>{hint}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 10 },
  title: { fontSize: 28, fontWeight: '800', marginBottom: 6 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 16, fontWeight: '600' },
});
