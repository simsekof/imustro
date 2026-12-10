import { describe, expect, it } from 'vitest';
import { BLOCK_TYPES, Block } from '../src/index.js';

describe('bloklar', () => {
  it('türler listelenir', () => {
    expect(BLOCK_TYPES).toEqual(['text', 'image', 'video', 'audio', 'assessment', 'exercise']);
  });
  it('varsayılanlar doldurulur', () => {
    const b = Block.parse({ type: 'image', props: { assetKey: 'img/a.webp', alt: 'x' } });
    expect(b.type === 'image' && b.props.opacity).toBe(100);
  });
  it('geçersiz blok reddedilir', () => {
    expect(
      Block.safeParse({ type: 'image', props: { assetKey: 'https://x', alt: '' } }).success,
    ).toBe(false);
    expect(Block.safeParse({ type: 'iframe', props: {} }).success).toBe(false);
  });
});
