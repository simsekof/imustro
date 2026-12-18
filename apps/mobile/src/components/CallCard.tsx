import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Appt } from '../lib/apptLogic';
import {
  CALL_URL,
  type CallState,
  callSoon,
  desktopCode,
  externalName,
  loadCallState,
  openCall,
} from '../lib/call';
import { G } from './Agenda';

/**
 * "Görüşmeye katıl" (onaylı tasarım: koyu yeşil kart). Saat yaklaşınca çıkar;
 * düğme ayarlardaki dakika kadar önce açılır (sunucu denetler). Imustro görüşmesinde
 * "Bilgisayardan katıl" kısa kod verir; uzmanın kendi bağlantısında Zoom/Meet açılır.
 */
export function JoinButton({ appt, showDesktop = true }: { appt: Appt; showDesktop?: boolean }) {
  const [state, setState] = useState<CallState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const soon = callSoon(appt);

  const refresh = useCallback(async () => {
    if (soon) setState(await loadCallState(appt.id));
  }, [appt.id, soon]);
  useEffect(() => {
    void refresh();
    if (!soon) return;
    const t = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(t);
  }, [refresh, soon]);

  if (!soon || !state) return null;
  const opens = state.opensAt
    ? new Date(state.opensAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : '';
  const external = state.provider === 'external';
  const muted = { color: '#dbe9e1', fontSize: 13 } as const;
  return (
    <View style={{ marginTop: 11, gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        disabled={!state.canJoin || busy}
        onPress={async () => {
          setBusy(true);
          setError(await openCall(appt.id, state));
          setBusy(false);
        }}
        style={{
          backgroundColor: '#fff',
          borderRadius: 13,
          padding: 12,
          alignItems: 'center',
          opacity: state.canJoin ? 1 : 0.6,
        }}
      >
        <Text style={{ color: G, fontWeight: '700', fontSize: 16 }}>
          {state.canJoin ? 'Görüşmeye katıl' : `Düğme ${opens} itibarıyla açılır`}
        </Text>
      </Pressable>
      {external && state.canJoin && (
        <Text style={muted}>Görüşme {externalName(state.externalUrl)} uygulamasında açılacak.</Text>
      )}
      {!external && state.canJoin && showDesktop && !code && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          hitSlop={8}
          onPress={async () => {
            setBusy(true);
            const r = await desktopCode(appt.id);
            setBusy(false);
            if (r.error) setError(r.error);
            else setCode(r.code ?? null);
          }}
          style={{ alignItems: 'center', paddingVertical: 10 }}
        >
          <Text
            style={{
              color: '#fff',
              fontSize: 17,
              fontWeight: '700',
              textDecorationLine: 'underline',
            }}
          >
            Bilgisayardan katıl
          </Text>
        </Pressable>
      )}
      {code && (
        <View style={{ backgroundColor: '#ffffff1f', borderRadius: 12, padding: 12, gap: 4 }}>
          <Text style={muted}>Bilgisayarında şu adresi aç:</Text>
          <Text style={{ color: '#fff', fontWeight: '700' }} selectable>
            {CALL_URL.replace(/^https?:\/\//, '')}
          </Text>
          <Text style={muted}>ve bu kodu yaz:</Text>
          <Text
            style={{ color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: 3 }}
            selectable
          >
            {code}
          </Text>
          <Text style={muted}>
            Kod birkaç dakika geçerli ve tek kullanımlık. Bilgisayardan girince telefondaki görüşme
            kapanır.
          </Text>
        </View>
      )}
      {error && <Text style={{ color: '#ffd9d4' }}>{error}</Text>}
    </View>
  );
}
