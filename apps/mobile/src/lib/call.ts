import { Linking } from 'react-native';
import type { Appt } from './apptLogic';
import { supabase } from './supabase';

/** Görüşme sayfasının adresi (https). İlk sürümde görüşme telefonun tarayıcısında açılır. */
const CALL_URL = (process.env.EXPO_PUBLIC_CALL_URL ?? '').replace(/\/+$/, '');

export interface CallState {
  canJoin: boolean;
  opensAt: string | null;
  reason: string | null;
}

/** Saati yaklaşan (1 saat içinde) ya da süren çevrim içi randevu mu? Sunucuya sormaya değer mi? */
export function callSoon(
  a: Pick<Appt, 'starts_at' | 'duration_min' | 'status' | 'mode'>,
  now = Date.now(),
) {
  const start = new Date(a.starts_at).getTime();
  return (
    a.status === 'scheduled' &&
    (a.mode ?? 'online') === 'online' &&
    now > start - 60 * 60_000 &&
    now < start + (a.duration_min + 120) * 60_000
  );
}

/** Kesin pencere ve ayarlar sunucuda (sessions.video_*). */
export async function loadCallState(appointmentId: string): Promise<CallState | null> {
  const { data } = await supabase.rpc('call_state', { p_appointment_id: appointmentId });
  const r = (
    data as { can_join: boolean; opens_at: string | null; reason: string | null }[] | null
  )?.[0];
  return r ? { canJoin: r.can_join, opensAt: r.opens_at, reason: r.reason } : null;
}

/**
 * Tek kullanımlık giriş kodu alır ve görüşme sayfasını tarayıcıda açar.
 * Kod adresin `#` kısmındadır (sunuculara gitmez); 2 dakikada ve ilk kullanımda geçersizleşir.
 */
export async function openCall(appointmentId: string): Promise<string | null> {
  if (!CALL_URL) return 'Görüşme sayfası henüz yayında değil.';
  const { data, error } = await supabase.rpc('create_call_code', {
    p_appointment_id: appointmentId,
  });
  if (error) return error.message;
  await Linking.openURL(`${CALL_URL}/#k=${data as string}`);
  return null;
}
