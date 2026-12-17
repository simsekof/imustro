import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, Card, Pill, Title, ui } from '../components/ui';
import { fmtWhen } from '../lib/appointments';
import { loadMyClients } from '../lib/clients';
import { type Conv, loadConversations, MSG_NOTE } from '../lib/messages';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';

/** Yazışmalar: danışan için uzman(lar)ı, uzman için yazıştığı danışanlar. */
export function MessagesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { me, mode, refreshUnread, staffWs, myMessaging } = useMode();
  const [list, setList] = useState<Conv[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Uzman: kendi danışanlarından seçip yeni yazışma başlatır.
  const [picking, setPicking] = useState<{ id: string; name: string }[] | null>(null);
  async function startNew() {
    if (!staffWs) return;
    setPicking(await loadMyClients(staffWs).catch(() => []));
  }

  const load = useCallback(async () => {
    if (!me) return;
    setRefreshing(true);
    try {
      setList(await loadConversations(mode, me));
    } catch {
      setList([]);
    } finally {
      setRefreshing(false);
      refreshUnread();
    }
  }, [me, mode, refreshUnread]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[ui.page, { paddingTop: insets.top + 16 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
    >
      <Title t={t} text="Mesajlar" />
      <Text style={{ color: t.muted }}>{MSG_NOTE}</Text>
      {mode === 'expert' &&
        staffWs &&
        (!myMessaging ? (
          <Text style={{ color: t.muted }}>
            Mesajlaşman kapalı. Menü’den “Danışanlarım bana mesaj yazabilsin”i açabilirsin.
          </Text>
        ) : picking ? (
          <Card t={t}>
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>
                Kime yazacaksın?
              </Text>
              <Text style={{ color: t.accent, fontWeight: '700' }} onPress={() => setPicking(null)}>
                Kapat
              </Text>
            </View>
            {picking.length === 0 && <Text style={{ color: t.muted }}>Danışan bulunamadı.</Text>}
            {picking.map((c) => (
              <Text
                key={c.id}
                style={{ color: t.text, fontSize: 16, paddingVertical: 8 }}
                onPress={() => {
                  setPicking(null);
                  router.push({
                    pathname: '/mesaj/[id]',
                    params: { id: c.id, ws: staffWs, ad: c.name },
                  });
                }}
              >
                {c.name}
              </Text>
            ))}
          </Card>
        ) : (
          <Btn t={t} label="+ Yeni mesaj" onPress={() => void startNew()} />
        ))}
      {list && list.length === 0 && (
        <Text style={{ color: t.muted }}>
          {mode === 'client'
            ? 'Henüz bir uzmana bağlı değilsin.'
            : 'Henüz yazışma yok. “+ Yeni mesaj” ile başlatabilirsin.'}
        </Text>
      )}
      {list?.map((c) => (
        <Card
          key={c.otherId}
          t={t}
          onPress={() =>
            router.push({
              pathname: '/mesaj/[id]',
              params: { id: c.otherId, ws: c.workspaceId, ad: c.name },
            })
          }
        >
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>{c.name}</Text>
            {c.unread > 0 && <Pill label={`${c.unread} yeni`} kind="alert" />}
          </View>
          <Text style={{ color: t.muted }} numberOfLines={2}>
            {c.last ? c.last : 'Yazışmayı başlat'}
          </Text>
          {!!c.at && <Text style={{ color: t.muted, fontSize: 12 }}>{fmtWhen(c.at)}</Text>}
        </Card>
      ))}
    </ScrollView>
  );
}
