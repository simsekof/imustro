import { describe, expect, it } from 'vitest';
import { decideWeekOutcome } from '../src/index.js';

describe('hafta sonucu', () => {
  const base = { repeatsUsed: 0, freeRepeats: 1, weekIndex: 3, lastWeekIndex: 12 };
  it('hedefler karşılandı: sonraki hafta', () => {
    expect(decideWeekOutcome({ ...base, goalsMet: true })).toEqual({
      kind: 'advance',
      nextWeekIndex: 4,
    });
  });
  it('son hafta: program tamam', () => {
    expect(decideWeekOutcome({ ...base, weekIndex: 12, goalsMet: true })).toEqual({
      kind: 'program_complete',
    });
  });
  it('ilk tekrar ücretsiz, sonraki ücretli', () => {
    expect(decideWeekOutcome({ ...base, goalsMet: false })).toEqual({
      kind: 'repeat',
      paid: false,
      repeatsUsedAfter: 1,
    });
    expect(decideWeekOutcome({ ...base, repeatsUsed: 1, goalsMet: false })).toEqual({
      kind: 'repeat',
      paid: true,
      repeatsUsedAfter: 2,
    });
  });
  it('ücretsiz hak 0 ise ilk tekrar da ücretli', () => {
    expect(decideWeekOutcome({ ...base, freeRepeats: 0, goalsMet: false })).toMatchObject({
      paid: true,
    });
  });
  it('geçersiz girdi', () => {
    expect(() => decideWeekOutcome({ ...base, weekIndex: 13, goalsMet: true })).toThrow();
  });
});
