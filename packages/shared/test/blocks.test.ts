import { describe, expect, it } from 'vitest';
import { BLOCK_TYPES, Block } from '../src/index.js';

describe('bloklar', () => {
  it('türler listelenir', () => {
    expect(BLOCK_TYPES).toEqual([
      'text',
      'image',
      'video',
      'audio',
      'assessment',
      'exercise',
      'practice',
    ]);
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
  it('video: dosya ya da YouTube/Vimeo bağlantısı, ikisinden biri', () => {
    const ok = (props: object) => Block.safeParse({ type: 'video', props }).success;
    expect(ok({ assetKey: 'ws/x/2026/a.mp4' })).toBe(true);
    expect(ok({ embedUrl: 'https://www.youtube.com/watch?v=abc_12' })).toBe(true);
    expect(ok({ embedUrl: 'https://vimeo.com/123456' })).toBe(true);
    expect(ok({ embedUrl: 'https://evil.example/watch?v=1' })).toBe(false);
    expect(ok({})).toBe(false);
    expect(ok({ assetKey: 'ws/x/2026/a.mp4', embedUrl: 'https://vimeo.com/1' })).toBe(false);
  });
});
