/**
 * Uygulama kapalıyken bildirim (Expo push, ücretsiz): bu telefonun bildirim
 * adresini sunucuya kaydeder. Gönderimi sunucu yapar (push_outbox → Expo).
 *
 * Expo Go'da uzaktan bildirim yoktur; telefona kurulan deneme sürümünde çalışır.
 * O zamana kadar yerel hatırlatmalar (notifications.ts) aynen sürer. Bildirim
 * adresi kaydedildiyse görüşme hatırlatmalarını sunucu gönderir; telefondaki
 * yerel görüşme hatırlatmaları çift olmasın diye kurulmaz.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { getPrefs, setPrefs } from './prefs';
import { supabase } from './supabase';

export type PushState = 'on' | 'expo-go' | 'no-project' | 'denied' | 'error';

const CHANNEL = 'bildirimler';

function projectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

/** Bu telefonu oturumdaki kişi için kaydeder (izin yalnız ilk kez sorulur). */
export async function registerPush(me: string): Promise<PushState> {
  if (!me) return 'error';
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return 'expo-go';
  const pid = projectId();
  if (!pid) return 'no-project';
  try {
    if (Platform.OS === 'android')
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Bildirimler',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return 'denied';
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: pid });
    const prefs = await getPrefs();
    if (prefs.pushToken !== token || prefs.pushOwner !== me) {
      const { error } = await supabase.rpc('register_push_token', {
        p_token: token,
        p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });
      if (error) return 'error';
      await setPrefs({ pushToken: token, pushOwner: me });
    }
    return 'on';
  } catch {
    return 'error';
  }
}

/** Çıkış yapmadan önce: bu telefon artık bu kişiye bildirim almaz. */
export async function unregisterPush(): Promise<void> {
  const prefs = await getPrefs();
  if (!prefs.pushToken) return;
  try {
    await supabase.rpc('unregister_push_token', { p_token: prefs.pushToken });
  } catch {
    // Silinemezse sunucu, cihaz yeni kişiye geçince adresi zaten taşır.
  }
  await setPrefs({ pushToken: undefined, pushOwner: undefined });
}

/** Sunucu görüşme hatırlatmasını gönderiyor mu (bu telefon bu kişi için kayıtlı)? */
export async function serverReminders(me: string): Promise<boolean> {
  const p = await getPrefs();
  return !!p.pushToken && p.pushOwner === me;
}

/** Bildirime dokununca ilgili ekran (yalnız uygulamanın kendi yolları). */
export function listenPushTaps(): () => void {
  const open = (r: Notifications.NotificationResponse | null) => {
    const url = (r?.notification.request.content.data as { url?: unknown } | undefined)?.url;
    if (typeof url === 'string' && /^\/[a-z-]*$/.test(url)) router.push(url as never);
  };
  void Notifications.getLastNotificationResponseAsync().then(open);
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}

export type PushKind = 'appointment' | 'message' | 'reminder' | 'program';
export const PUSH_KINDS: { kind: PushKind; label: string }[] = [
  { kind: 'appointment', label: 'Randevu verildi, değişti ya da istek geldi' },
  { kind: 'reminder', label: 'Görüşme hatırlatmaları' },
  { kind: 'message', label: 'Yeni mesaj' },
  { kind: 'program', label: 'Programda yeni hafta açıldı' },
];

export async function loadMutes(): Promise<Set<PushKind>> {
  const { data } = await supabase.from('push_mutes').select('kind');
  return new Set(((data ?? []) as { kind: PushKind }[]).map((r) => r.kind));
}

export async function setMute(kind: PushKind, muted: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_push_mute', { p_kind: kind, p_muted: muted });
  return error?.message ?? null;
}
