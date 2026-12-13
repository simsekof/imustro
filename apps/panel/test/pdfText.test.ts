import { describe, expect, it } from 'vitest';
import { itemsToLines } from '../src/lib/pdfText';

const it_ = (str: string, x: number, y: number, width = str.length * 5) => ({
  str,
  transform: [10, 0, 0, 10, x, y],
  width,
  height: 10,
});

describe('PDF metni', () => {
  it('aynı yükseklikteki parçalar bir satır, geniş boşluk tablo sütunu olur', () => {
    const lines = itemsToLines([
      it_('Hiç', 300, 700),
      it_('1. Uykuya dalmakta zorlanırım', 50, 700, 150),
      it_('Başlık', 50, 750),
      it_('Kendimi', 50, 680, 40),
      it_('yorgun', 92, 680, 30),
      it_('   ', 10, 600),
    ]);
    expect(lines).toEqual(['Başlık', '1. Uykuya dalmakta zorlanırım | Hiç', 'Kendimi yorgun']);
  });
});
