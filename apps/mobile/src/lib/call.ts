import * as ExpoLinking from 'expo-linking';
import { Linking } from 'react-native';
import type { Appt } from './apptLogic';
import { setPrefs } from './prefs';
import { supabase } from './supabase';

/** Görüşme sayfasının adresi (https). İlk sürümde görüşme telefonun tarayıcısında açılır. */
export const CALL_URL = (process.env.EXPO_PUBLIC_CALL_URL ?? '').replace(/\/+$/, '');

export interface CallState {
  canJoin: boolean;
  opensAt: string | null;
  reason: string | null;
  /** 'external': uzmanın kendi Zoom/Meet/Teams bağlantısı. */
  provider: 'imustro' | 'external';
  /** Yalnız katılma penceresinde gelir. */
  externalUrl: string | null;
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

/** Kesin pencere, ayarlar ve dış bağlantı sunucuda (sessions.video_*). */
export async function loadCallState(appointmentId: string): Promise<CallState | null> {
  const { data } = await supabase.rpc('call_state', { p_appointment_id: appointmentId });
  const r = (
    data as
      | {
          can_join: boolean;
          opens_at: string | null;
          reason: string | null;
          provider: 'imustro' | 'external' | null;
          external_url: string | null;
        }[]
      | null
  )?.[0];
  return r
    ? {
        canJoin: r.can_join,
        opensAt: r.opens_at,
        reason: r.reason,
        provider: r.provider ?? 'imustro',
        externalUrl: r.external_url,
      }
    : null;
}

/** "us02web.zoom.us" → "Zoom" */
export function externalName(url: string | null): string {
  const h = (url ?? '').toLowerCase();
  if (h.includes('zoom.')) return 'Zoom';
  if (h.includes('meet.google.')) return 'Google Meet';
  if (h.includes('teams.')) return 'Teams';
  return 'dış görüşme hizmeti';
}

/**
 * Görüşmeyi açar. Imustro: tek kullanımlık kod + uygulamaya dönüş adresi adresin
 * `#` kısmında (sunuculara gitmez; kod 2 dakikada ve ilk kullanımda geçersizleşir).
 * Dış bağlantı: uzmanın Zoom/Meet/Teams adresi.
 */
export async function openCall(appointmentId: string, state: CallState): Promise<string | null> {
  if (state.provider === 'external') {
    if (!state.externalUrl) return 'Bağlantı henüz açılmadı.';
    await Linking.openURL(state.externalUrl);
    return null;
  }
  if (!CALL_URL) return 'Görüşme sayfası henüz yayında değil.';
  const { data, error } = await supabase.rpc('create_call_code', {
    p_appointment_id: appointmentId,
  });
  if (error) return error.message;
  // Yüklü uygulamada imustro://, Expo Go'da exp:// döner (kod bu adreste yok).
  const back = ExpoLinking.createURL('gorusme-bitti', { queryParams: { r: appointmentId } });
  await setPrefs({ lastCall: { id: appointmentId, at: new Date().toISOString() } });
  await Linking.openURL(`${CALL_URL}/#k=${data as string}&r=${encodeURIComponent(back)}`);
  return null;
}

/** Bilgisayardan katılmak için kısa kod (ör. K7M2-QX9P); yenisi eskisini geçersiz kılar. */
export async function desktopCode(
  appointmentId: string,
): Promise<{ code?: string; error?: string }> {
  if (!CALL_URL) return { error: 'Görüşme sayfası henüz yayında değil.' };
  const { data, error } = await supabase.rpc('create_call_code', {
    p_appointment_id: appointmentId,
    p_desktop: true,
  });
  if (error) return { error: error.message };
  await setPrefs({ lastCall: { id: appointmentId, at: new Date().toISOString() } });
  const c = String(data).toUpperCase();
  return { code: `${c.slice(0, 4)}-${c.slice(4)}` };
}
