import { describe, expect, it } from 'vitest';
import { boldParts, mediaUrl } from '../src/lib/blockView';

describe('media', () => {
  it('adres kökle birleşir', () => {
    expect(mediaUrl('https://x', 'a/b.jpg')).toBe('https://x/a/b.jpg');
    expect(mediaUrl(null, 'a')).toBeNull();
  });
  it('kalın parçalar', () => {
    expect(boldParts('a **b** c')).toEqual([
      { t: 'a ', b: false },
      { t: 'b', b: true },
      { t: ' c', b: false },
    ]);
  });
});
