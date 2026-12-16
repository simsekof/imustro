import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back, Btn, ui } from '../components/ui';
import { fmtWhen } from '../lib/appointments';
import { loadThread, MSG_NOTE, type Msg, sendMessage } from '../lib/messages';
import { useMode } from '../lib/mode';
import { useTheme } from '../theme';

/** Tek yazışma. Yalnız metin; anlık değil (açılınca / gönderince / aşağı çekince yenilenir). */
export function ChatScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, ws, ad } = useLocalSearchParams<{ id: string; ws: string; ad?: string }>();
  const { me, mode, refreshUnread } = useMode();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    if (!me || !id) return;
    setRefreshing(true);
    try {
      setMsgs(await loadThread(mode, me, id));
      setError(null);
      refreshUnread();
    } catch {
      setError('Mesajlar yüklenemedi.');
    } finally {
      setRefreshing(false);
    }
  }, [me, mode, id, refreshUnread]);
  useEffect(() => {
    void load();
  }, [load]);

  async function send() {
    if (!text.trim() || !ws || !id) return;
    setBusy(true);
    try {
      await sendMessage(ws, id, text.trim());
      setText('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 4 }}>
        <Back t={t} label="Mesajlar" />
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>{ad || 'Yazışma'}</Text>
        <Text style={{ color: t.muted, fontSize: 12 }}>{MSG_NOTE}</Text>
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={[ui.page, { paddingTop: 12 }]}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} />}
      >
        {msgs.length === 0 && !refreshing && (
          <Text style={{ color: t.muted }}>Henüz mesaj yok.</Text>
        )}
        {msgs.map((m) => {
          const mine = m.sender_id === me;
          return (
            <View
              key={m.id}
              style={{
                alignSelf: mine ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                backgroundColor: mine ? t.accentSoft : t.surface,
                borderColor: t.line,
                borderWidth: 1,
                borderRadius: 14,
                padding: 10,
                gap: 2,
              }}
            >
              <Text style={{ color: t.text }}>{m.body}</Text>
              <Text style={{ color: t.muted, fontSize: 11 }}>{fmtWhen(m.created_at)}</Text>
            </View>
          );
        })}
      </ScrollView>
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          padding: 12,
          paddingBottom: insets.bottom + 12,
          borderTopWidth: 1,
          borderColor: t.line,
          backgroundColor: t.surface,
          alignItems: 'flex-end',
        }}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Mesaj yaz…"
          placeholderTextColor={t.muted}
          multiline
          maxLength={4000}
          style={{
            flex: 1,
            maxHeight: 120,
            borderWidth: 1,
            borderColor: t.line,
            borderRadius: 12,
            padding: 10,
            color: t.text,
            backgroundColor: t.bg,
          }}
        />
        <Btn t={t} label="Gönder" disabled={busy || !text.trim()} onPress={() => void send()} />
      </View>
      {error && <Text style={{ color: t.error, padding: 12 }}>{error}</Text>}
    </KeyboardAvoidingView>
  );
}
