import { describe, expect, it } from 'vitest';
import { embedSrc, fitWithin, fmtBytes } from '../src/lib/media';

describe('medya', () => {
  it('YouTube ve Vimeo bağlantıları gömme adresine çevrilir', () => {
    expect(embedSrc('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    expect(embedSrc('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    expect(embedSrc('https://vimeo.com/76979871')).toBe(
      'https://player.vimeo.com/video/76979871?dnt=1',
    );
    expect(embedSrc('https://example.com/watch?v=x')).toBeNull();
  });
  it('resim oranı korunarak küçültülür, büyütülmez', () => {
    expect(fitWithin(4000, 3000)).toEqual({ w: 1600, h: 1200 });
    expect(fitWithin(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it('boyut okunur yazılır', () => {
    expect(fmtBytes(180 * 1024)).toBe('180 KB');
    expect(fmtBytes(4.2 * 1024 * 1024)).toBe('4,2 MB');
  });
});
