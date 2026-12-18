import { describe, expect, it } from 'vitest';
import {
  audioFileType,
  audioPath,
  fmtSeconds,
  needsSave,
  pickAudioMime,
} from '../src/lib/noteLogic';

describe('görüşme notları', () => {
  it('aynı metin ikinci kez kaydedilmez', () => {
    expect(needsSave('a', 'a')).toBe(false);
    expect(needsSave('', null)).toBe(false);
    expect(needsSave('ab', 'a')).toBe(true);
  });
  it('Safari webm desteklemezse mp4 seçilir', () => {
    expect(pickAudioMime((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickAudioMime((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickAudioMime(() => false)).toBeNull();
    expect(audioFileType('audio/webm;codecs=opus')).toEqual({
      contentType: 'audio/webm',
      ext: 'webm',
    });
    expect(audioFileType('audio/mp4')).toEqual({ contentType: 'audio/mp4', ext: 'm4a' });
  });
  it('dosya yolu uzman ve notla başlar', () => {
    expect(audioPath('u1', 'n1', 'webm', 5)).toBe('u1/n1/5.webm');
    expect(fmtSeconds(83)).toBe('1:23');
  });
});
