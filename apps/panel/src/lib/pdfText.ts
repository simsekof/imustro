/**
 * PDF'ten düz metin. Word yolunda olduğu gibi tamamen tarayıcıda çalışır:
 * dosya sunucuya gitmez, depolanmaz; yapay zekâya yalnız metin gider.
 * PDF okuyucu (pdf.js) yalnız bu özellik kullanılınca yüklenir.
 *
 * PDF'te "satır" yoktur, konumlu metin parçaları vardır: parçalar aynı
 * yükseklikteyse bir satırda birleşir, aralarında geniş boşluk varsa (tablo
 * sütunu) " | " ile ayrılır. Taranmış (görüntü) PDF'te metin bulunmaz.
 */

export interface PdfTextItem {
  str: string;
  /** [a, b, c, d, x, y] */
  transform: number[];
  width: number;
  height: number;
}

export class PdfError extends Error {}

/** Bir sayfanın metin parçalarını okunur satırlara çevirir (saf, testli). */
export function itemsToLines(items: readonly PdfTextItem[]): string[] {
  const parts = items
    .filter((i) => i.str.trim())
    .map((i) => ({
      s: i.str,
      x: i.transform[4] ?? 0,
      y: i.transform[5] ?? 0,
      w: i.width,
      h: Math.abs(i.height || i.transform[3] || 10),
    }));
  // Yukarıdan aşağıya (PDF'te y yukarı doğru artar), sonra soldan sağa.
  parts.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: (typeof parts)[] = [];
  for (const p of parts) {
    const line = lines[lines.length - 1];
    const ref = line?.[0];
    if (line && ref && Math.abs(ref.y - p.y) <= Math.max(2, ref.h * 0.5)) line.push(p);
    else lines.push([p]);
  }
  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    let out = '';
    let end: number | null = null;
    for (const p of line) {
      if (end !== null) {
        const gap = p.x - end;
        out += gap > p.h * 1.5 ? ' | ' : gap > p.h * 0.15 && !out.endsWith(' ') ? ' ' : '';
      }
      out += p.s;
      end = p.x + p.w;
    }
    return out.replace(/\s+/g, ' ').trim();
  });
}

export async function extractPdfText(file: Blob, maxPages = 40): Promise<string> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (e) {
    throw new PdfError(
      (e as Error)?.name === 'PasswordException'
        ? 'PDF parola korumalı; parolasız bir kopya yükleyin.'
        : 'PDF okunamadı. Dosya bozuk olabilir.',
    );
  }
  if (doc.numPages > maxPages) {
    await task.destroy();
    throw new PdfError(
      `PDF ${doc.numPages} sayfa; en fazla ${maxPages} sayfa okunur. Yalnız ilgili sayfaları ayırıp yükleyin.`,
    );
  }
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const items = content.items.filter((i): i is PdfTextItem & typeof i => 'str' in i);
    pages.push(itemsToLines(items as unknown as PdfTextItem[]).join('\n'));
  }
  await task.destroy();
  return pages.join('\n\n').trim();
}
