import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Bir effect bir değer döndürürse React onu temizlik fonksiyonu sanar; yeni
// tarayıcılarda scrollIntoView Promise döndürdüğü için danışan sayfası bembeyaz
// kalmıştı (2026-12-17). Effect gövdeleri hep süslü parantezli olmalı.
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });

describe('effect gövdeleri', () => {
  it('panel ve mobilde effect değer döndürmez', () => {
    const bad = [join(__dirname, '../src'), join(__dirname, '../../mobile/src')]
      .flatMap(files)
      .filter((f) => /use(Layout)?Effect\(\(\) => [^{\s]/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
