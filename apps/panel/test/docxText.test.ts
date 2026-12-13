import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DocxError, documentXmlToText, extractDocxText } from '../src/lib/docxText';

const p = (t: string) => `<w:p><w:pPr/><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const cell = (t: string) => `<w:tc><w:tcPr/>${p(t)}</w:tc>`;
const xml = `<?xml version="1.0"?><w:document><w:body>
${p('Uyku Ölçeği')}
${p('Yönerge: Son iki haftayı düşünün &amp; işaretleyin.')}
<w:p/>
<w:tbl><w:tr>${cell('Madde')}${cell('Hiç (0)')}${cell('Çok (2)')}</w:tr>
<w:tr>${cell('1. Uykuya dalmakta zorlanırım')}${cell('')}${cell('')}</w:tr></w:tbl>
<w:p><w:r><w:t>Puanlama:</w:t></w:r><w:r><w:tab/><w:t>2. madde ters</w:t></w:r></w:p>
</w:body></w:document>`;

describe('documentXmlToText', () => {
  it('paragrafları ve tabloları sırayla çıkarır', () => {
    expect(documentXmlToText(xml)).toBe(
      [
        'Uyku Ölçeği',
        'Yönerge: Son iki haftayı düşünün & işaretleyin.',
        'Madde | Hiç (0) | Çok (2)',
        '1. Uykuya dalmakta zorlanırım |  |',
        'Puanlama: 2. madde ters',
      ].join('\n'),
    );
  });
  it('sayısal karakter kodlarını çözer', () => {
    expect(documentXmlToText(`<w:body>${p('&#287;&#x15F;')}</w:body>`)).toBe('ğş');
  });
});

describe('extractDocxText', () => {
  it('zip içinden document.xml okur', async () => {
    const zip = zipSync({ 'word/document.xml': strToU8(xml), 'word/styles.xml': strToU8('<x/>') });
    const text = await extractDocxText(new Blob([zip]));
    expect(text.split('\n')[0]).toBe('Uyku Ölçeği');
  });
  it('Word olmayan dosyayı reddeder', async () => {
    await expect(extractDocxText(new Blob(['merhaba']))).rejects.toBeInstanceOf(DocxError);
    const zip = zipSync({ 'a.txt': strToU8('x') });
    await expect(extractDocxText(new Blob([zip]))).rejects.toThrow('Word (.docx) belgesi değil');
  });
});
