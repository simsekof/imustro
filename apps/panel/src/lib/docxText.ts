/**
 * Word (.docx) belgesinden düz metin. Tamamen tarayıcıda çalışır: dosya
 * sunucuya yüklenmez, depolanmaz (maliyet ve gizlilik). Yapay zekâya yalnız
 * bu metin gider.
 *
 * .docx bir zip arşividir; metin `word/document.xml` içindedir. Paragraflar
 * satır, tablo satırları "hücre | hücre" olarak çıkar (ölçeklerde maddeler ve
 * yanıt seçenekleri çoğunlukla tablodadır). Zip açıcı (fflate, ~8 KB) yalnız
 * bu özellik kullanılınca yüklenir.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code =
        e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Bir XML parçasındaki görünen metin (sekme ve satır sonları dahil). */
function runsText(xml: string): string {
  let out = '';
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[1] !== undefined) out += decode(m[1]);
    else if (m[0] === '<w:tab/>') out += '\t';
    else out += '\n';
  }
  return out.replace(/[ \t]+/g, ' ').trim();
}

/** `word/document.xml` → düz metin. */
export function documentXmlToText(xml: string): string {
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const lines: string[] = [];
  // Tablolar ve paragraflar belgedeki sırasıyla (iç içe tablo ölçeklerde pek olmaz).
  const re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const part = m[0];
    if (part.startsWith('<w:tbl>')) {
      for (const row of part.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []) {
        const cells = (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map((c) =>
          runsText(c.replace(/<\/w:p>/g, ' ')),
        );
        const line = cells.join(' | ').trim();
        if (line.replace(/[|\s]/g, '')) lines.push(line);
      }
    } else {
      const t = runsText(part);
      if (t) lines.push(t);
    }
  }
  return lines.join('\n');
}

export class DocxError extends Error {}

export async function extractDocxText(file: Blob): Promise<string> {
  const { unzipSync } = await import('fflate');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) => f.name === 'word/document.xml',
    });
  } catch {
    throw new DocxError(
      'Dosya okunamadı. Word (.docx) biçiminde olduğundan emin olun (.doc değil).',
    );
  }
  const doc = files['word/document.xml'];
  if (!doc) throw new DocxError('Bu dosya bir Word (.docx) belgesi değil.');
  return documentXmlToText(new TextDecoder().decode(doc));
}
