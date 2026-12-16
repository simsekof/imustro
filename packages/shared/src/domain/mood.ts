/**
 * "Bugün nasıl hissediyorsun?" duyguları. Bu bir katalogdur: hangilerinin ve
 * hangi sırayla gösterileceği `client_app.moods` ayarından gelir (yönetici
 * ayarı). Veritabanı yalnız anahtarın biçimini denetler, böylece katalog
 * büyüdüğünde göç gerekmez.
 */
export const MOOD_CATALOG = {
  happy: { emoji: '😊', label: 'Mutlu' },
  angry: { emoji: '😠', label: 'Öfkeli' },
  sad: { emoji: '😢', label: 'Üzgün' },
  anxious: { emoji: '😟', label: 'Kaygılı' },
  calm: { emoji: '😌', label: 'Sakin' },
  tired: { emoji: '😴', label: 'Yorgun' },
  hopeful: { emoji: '🙂', label: 'Umutlu' },
  lonely: { emoji: '😔', label: 'Yalnız' },
} as const;

export type MoodKey = keyof typeof MOOD_CATALOG;
export const MOOD_KEYS = Object.keys(MOOD_CATALOG) as MoodKey[];

export function isMoodKey(k: string): k is MoodKey {
  return Object.hasOwn(MOOD_CATALOG, k);
}

/** Ayardaki listeyi kataloğa göre süzer (bilinmeyen ve tekrar eden anahtarlar atılır). */
export function moodOptions(
  keys: readonly string[],
): { key: MoodKey; emoji: string; label: string }[] {
  const out: { key: MoodKey; emoji: string; label: string }[] = [];
  for (const k of keys)
    if (isMoodKey(k) && !out.some((o) => o.key === k)) out.push({ key: k, ...MOOD_CATALOG[k] });
  return out;
}
