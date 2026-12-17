import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Appt } from '../lib/apptLogic';
import { callSoon, loadCallState, openCall } from '../lib/call';
import { G } from './Agenda';

/**
 * "Görüşmeye katıl" (onaylı tasarım: koyu yeşil kart). Saat yaklaşınca çıkar;
 * düğme ayarlardaki dakika kadar önce açılır (sunucu denetler).
 */
export function JoinButton({ appt }: { appt: Appt }) {
  const [state, setState] = useState<{ canJoin: boolean; opensAt: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  return (
    <View style={{ marginTop: 11, gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        disabled={!state.canJoin || busy}
        onPress={async () => {
          setBusy(true);
          setError(await openCall(appt.id));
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
      {error && <Text style={{ color: '#ffd9d4' }}>{error}</Text>}
    </View>
  );
}
