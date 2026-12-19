/**
 * Herkese açık randevu sayfasının bağlantısı ve sitelere eklenecek kodlar.
 * Adres panelin kendi adresinden üretilir; panel yayına alınınca kendiliğinden doğru olur.
 */
export const publicUrl = (slug: string, expertId?: string | null) =>
  `${window.location.origin}/r/${slug}${expertId ? `/${expertId}` : ''}`;

export const buttonHtml = (slug: string, expertId?: string | null, label = 'Randevu al') =>
  `<a href="${publicUrl(slug, expertId)}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#3d6b5a;color:#fff;font-family:sans-serif;text-decoration:none">${label}</a>`;

export const embedCode = (slug: string, expertId?: string | null) =>
  `<script src="${window.location.origin}/embed.js" data-imustro="${slug}"${
    expertId ? ` data-expert="${expertId}"` : ''
  } async></script>`;

/** Gömülü açılışta üst sitenin izinli olup olmadığı (host null = gömülü değil). */
export function embedAllowed(sites: string, host: string | null): boolean {
  if (host === null) return true; // gömülü değil
  if (!host) return false;
  return sites
    .split(/[\s,]+/)
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, ''),
    )
    .filter(Boolean)
    .includes(host);
}
