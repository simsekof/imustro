/**
 * Yerel hatırlatma bildirimlerini telefonda kurar (planı reminderPlan.ts çıkarır).
 * Yalnız kendi kurduğumuz bildirimlere dokunur (kimlik öneki), izin yalnız
 * kurulacak bir hatırlatma varsa istenir.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { PlannedNotification } from './reminderPlan';

const PREFIX = 'imustro-hatirlatma-';
const CHANNEL = 'hatirlatmalar';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Hatırlatmalar',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

export async function syncReminders(plan: readonly PlannedNotification[]): Promise<void> {
  try {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      pending
        .filter((p) => p.identifier.startsWith(PREFIX))
        .map((p) => Notifications.cancelScheduledNotificationAsync(p.identifier)),
    );
    if (plan.length === 0 || !(await ensurePermission())) return;
    for (const n of plan)
      await Notifications.scheduleNotificationAsync({
        identifier: `${PREFIX}${n.day}`,
        content: { title: n.title, body: n.body },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: n.at,
          channelId: CHANNEL,
        },
      });
  } catch {
    // Bildirim kurulamazsa uygulama çalışmaya devam eder; bir sonraki açılışta yeniden denenir.
  }
}

const APPT_PREFIX = 'imustro-randevu-';

/**
 * Görüşme hatırlatmaları ayrı kimlik önekiyle kurulur: günlük hatırlatma
 * sınırına takılmaz. Planı apptReminders.ts çıkarır (açılış, öne gelme, randevu
 * verme/erteleme/iptal sonrası).
 */
export async function syncApptReminders(
  plan: readonly { id: string; at: Date; body: string }[],
): Promise<void> {
  try {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      pending
        .filter((p) => p.identifier.startsWith(APPT_PREFIX))
        .map((p) => Notifications.cancelScheduledNotificationAsync(p.identifier)),
    );
    if (plan.length === 0 || !(await ensurePermission())) return;
    for (const n of plan)
      await Notifications.scheduleNotificationAsync({
        identifier: `${APPT_PREFIX}${n.id}`,
        content: { title: 'Görüşme', body: n.body },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: n.at,
          channelId: CHANNEL,
        },
      });
  } catch {
    // Kurulamazsa sessizce geç; bir sonraki açılışta yeniden denenir.
  }
}

/**
 * Hesap ya da kişi değişince: bu telefonda önceki kişi için kurulmuş bütün
 * Imustro hatırlatmaları (günlük + görüşme) silinir.
 */
export async function clearAllReminders(): Promise<void> {
  try {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      pending
        .filter((p) => p.identifier.startsWith(PREFIX) || p.identifier.startsWith(APPT_PREFIX))
        .map((p) => Notifications.cancelScheduledNotificationAsync(p.identifier)),
    );
  } catch {
    // Silinemezse bir sonraki kurulum zaten kendi önekini temizler.
  }
}
