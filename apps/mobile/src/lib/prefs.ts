/**
 * Danışanın bu telefondaki tercihleri (sunucuya gitmez): duygu kartı gizli mi,
 * widget'ta neler görünsün. Küçük bir JSON, cihazın güvenli deposunda.
 */
import * as SecureStore from 'expo-secure-store';
import { DEFAULT_WIDGET_PREFS, type WidgetPrefs } from './home';

export interface Prefs {
  /** Artık kullanılmıyor (Duygu Kartları hep görünür); eski kayıtlarla uyum için duruyor. */
  moodHidden: boolean;
  mode?: 'client' | 'expert';
  widget: WidgetPrefs;
  /** Hatırlatmaları kurulmuş kişinin kimliği; başka kişi girince eskiler silinir. */
  reminderOwner?: string;
  /** Danışan görüşmeye tarayıcıdan katıldı: dönünce "Görüşmen nasıl geçti?" kartı (24 saat). */
  lastCall?: { id: string; at: string };
  /** Sunucuya kaydedilen bildirim adresi ve sahibi (çıkışta silinir). */
  pushToken?: string | undefined;
  pushOwner?: string | undefined;
}

const KEY = 'imustro.prefs';
const DEFAULTS: Prefs = { moodHidden: false, widget: DEFAULT_WIDGET_PREFS };

let cache: Prefs | null = null;

export async function getPrefs(): Promise<Prefs> {
  if (cache) return cache;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const p = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    cache = { ...DEFAULTS, ...p, widget: { ...DEFAULT_WIDGET_PREFS, ...p.widget } };
  } catch {
    cache = DEFAULTS;
  }
  return cache;
}

export async function setPrefs(patch: Partial<Prefs>): Promise<Prefs> {
  const next = { ...(await getPrefs()), ...patch };
  cache = next;
  await SecureStore.setItemAsync(KEY, JSON.stringify(next));
  return next;
}
