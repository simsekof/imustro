/**
 * Oturum anahtarlarını cihazın güvenli deposunda (Keychain / Keystore) tutar.
 * SecureStore tek değerde ~2 KB sınırına sahip; oturum verisi bunu aşabildiği
 * için değer parçalara bölünür. Ek kütüphane yok.
 */
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1800;
const countKey = (k: string) => `${k}.n`;
const partKey = (k: string, i: number) => `${k}.${i}`;
// SecureStore anahtarları yalnız harf, rakam, ".", "-", "_" kabul eder.
const safe = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

export const chunkedSecureStorage = {
  async getItem(key: string): Promise<string | null> {
    const k = safe(key);
    const n = Number(await SecureStore.getItemAsync(countKey(k)));
    if (!n) return null;
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await SecureStore.getItemAsync(partKey(k, i));
      if (p === null) return null;
      parts.push(p);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    const k = safe(key);
    await this.removeItem(key);
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++)
      await SecureStore.setItemAsync(partKey(k, i), value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(countKey(k), String(n));
  },
  async removeItem(key: string): Promise<void> {
    const k = safe(key);
    const n = Number(await SecureStore.getItemAsync(countKey(k)));
    for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(partKey(k, i));
    await SecureStore.deleteItemAsync(countKey(k));
  },
};
