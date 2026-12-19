/*
 * Randevu sayfasını bir web sitesine gömmek için: kodun konduğu yere bir çerçeve ekler
 * ve çerçevenin yüksekliğini içeriğe göre ayarlar. Çerez ya da izleme yok.
 * Kullanım: <script src=".../embed.js" data-imustro="klinik" data-expert="(isteğe bağlı)" async></script>
 */
(() => {
  const scripts = document.querySelectorAll('script[data-imustro]');
  for (const s of scripts) {
    if (s.dataset.done) continue;
    s.dataset.done = '1';
    const origin = new URL(s.src).origin;
    const slug = encodeURIComponent(s.dataset.imustro || '');
    const expert = s.dataset.expert ? `/${encodeURIComponent(s.dataset.expert)}` : '';
    const f = document.createElement('iframe');
    f.src = `${origin}/r/${slug}${expert}?embed=1`;
    f.title = 'Randevu al';
    f.loading = 'lazy';
    f.style.cssText =
      'width:100%;max-width:640px;height:720px;border:0;display:block;margin:0 auto';
    s.parentNode.insertBefore(f, s);
    window.addEventListener('message', (e) => {
      if (e.origin !== origin || e.source !== f.contentWindow) return;
      const d = e.data;
      if (d && d.imustro === 'height' && typeof d.h === 'number')
        f.style.height = `${Math.ceil(d.h) + 8}px`;
    });
  }
})();
