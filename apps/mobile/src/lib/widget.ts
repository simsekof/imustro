/**
 * Ana ekran widget'ını telefondaki verilerle günceller. Sunucuya ayrı istek
 * yok: uygulama açıldığında elindeki sayılar widget'a yazılır.
 * Expo Go'da widget modülü yoktur; orada yalnız uygulama içi önizleme çalışır.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import type { HomeCounts, WidgetSnapshot } from './home';

export const widgetsAvailable =
  Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/** Son ana ekran sayıları (widget ayar ekranındaki önizleme için). */
export let lastCounts: HomeCounts | null = null;
export const rememberCounts = (c: HomeCounts) => {
  lastCounts = c;
};

/** Sıradaki görüşmenin widget metni (yoksa null). */
export let lastAppt: string | null = null;
export const rememberAppt = (a: string | null) => {
  lastAppt = a;
};

let lastJson = '';

export async function pushWidget(s: WidgetSnapshot): Promise<void> {
  if (!widgetsAvailable) return;
  const json = JSON.stringify(s);
  if (json === lastJson) return;
  try {
    const mod = await import('../widgets/ImustroWidget');
    mod.default?.updateSnapshot(s);
    lastJson = json;
  } catch {
    // Widget yoksa (eski kurulum) sessizce geç: uygulama etkilenmez.
  }
}
