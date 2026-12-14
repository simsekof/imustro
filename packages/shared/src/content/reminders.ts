/**
 * Katmanlı hatırlatma çözümü: panel, danışan uygulaması ve (ileride) gönderim
 * aynı kuralı kullanır.
 *
 *   1. Programa özel  (ekran bloğundaki props.reminder)
 *   2. İçeriğin kendi ayarı (form/ölçek: exercise_settings.reminder;
 *      egzersiz: program_versions.reminders.reminder)
 *   3. Türün genel varsayılanı (ayarlar: reminders.<tür>_*)
 *
 * Danışanın kendi seçimi (clientCanChange) bunların üstüne, atamada uygulanır.
 * Günlük üst sınır ve sessiz saatler gönderim anında ayrıca uygulanır.
 */
import type { Reminder } from '../assessments/schema.js';
import type { SettingKey, SettingValue } from '../settings/registry.js';

export type ReminderKind = 'exercise' | 'form' | 'assessment';
export type ReminderSource = 'program' | 'own' | 'default';

export const REMINDER_KIND_LABEL: Record<ReminderKind, string> = {
  exercise: 'egzersiz',
  form: 'form',
  assessment: 'ölçek',
};

type Get = <K extends SettingKey>(k: K) => SettingValue<K>;

/** Türün genel varsayılanını ayarlardan hatırlatmaya çevirir. */
export function typeDefaultReminder(kind: ReminderKind, get: Get): Reminder {
  const mode = get(`reminders.${kind}_mode`);
  const time = get(`reminders.${kind}_time`);
  if (mode === 'daily') return { mode: 'daily', time };
  if (mode === 'after_session')
    return { mode: 'after_session', time, afterDays: get(`reminders.${kind}_after_days`) };
  return { mode: 'none' };
}

export function effectiveReminder(layers: {
  program?: Reminder | undefined;
  own?: Reminder | undefined;
  typeDefault: Reminder;
}): { reminder: Reminder; source: ReminderSource } {
  if (layers.program) return { reminder: layers.program, source: 'program' };
  if (layers.own) return { reminder: layers.own, source: 'own' };
  return { reminder: layers.typeDefault, source: 'default' };
}

/** 'SS:DD' saatinin sessiz saatler içinde olup olmadığı (gece yarısını aşan aralık dahil). */
export function inQuietHours(time: string, start: string, end: string): boolean {
  if (start === end) return false;
  return start < end ? time >= start && time < end : time >= start || time < end;
}
