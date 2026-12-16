/** Blok gösteriminin saf yardımcıları (testli). */

export const mediaUrl = (b: string | null, key: unknown): string | null =>
  b && typeof key === 'string' && key ? `${b}/${key}` : null;

/** "**kalın**" dışında biçim yok: parçalara ayırır. */
export function boldParts(text: string): { t: string; b: boolean }[] {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((t) =>
      t.startsWith('**') && t.endsWith('**') ? { t: t.slice(2, -2), b: true } : { t, b: false },
    );
}
