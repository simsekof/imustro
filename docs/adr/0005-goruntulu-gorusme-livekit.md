# ADR 0005: Görüntülü görüşme (LiveKit, 1'e 1, kayıt yok)

- Tarih: 2026-12-17
- Durum: Kabul (kullanıcı kararı: LiveKit; ekran tasarımı onaylı; özet/kayıt yok)

## Bağlam

Uzman ve danışan randevu saatinde uygulama içinden görüşür. Sağlık verisi olduğu için
görüntü ve ses saklanmaz; ileride gerçek danışanlarla verinin Türkiye'de kalabilmesi gerekir.
Alternatif olarak doğrudan bağlantı (P2P + Cloudflare TURN) değerlendirildi: başta daha ucuz,
ancak sinyalleşme, yeniden bağlanma ve kalite uyarlamasını kendimiz yazmamız gerekir, veri
yurt dışından geçebilir ve grup görüşmesi zordur.

## Karar

1. **LiveKit.** Test aşamasında LiveKit Cloud ücretsiz planı; gerçek danışanlardan önce aynı
   kodla Türkiye'de kendi sunucumuz (açık kaynak `livekit-server`). Değişen yalnız üç sırdır:
   `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (Supabase sırları).
2. **Oda = randevu.** Giriş jetonu `call` Edge Function'ında üretilir; yalnız o randevunun uzmanı
   ve danışanı, ayarlardaki saat penceresi içinde (`sessions.video_*`). Kurum yöneticisi giremez.
3. **Tek kullanımlık kod.** Uygulama/panel oturumu `create_call_code` ile 2 dakikalık kod alır;
   görüşme sayfası kodu adresin `#` kısmından okuyup siler (sunuculara ve geçmişe gitmez) ve
   `redeem_call_code` ile görüşme sırrına çevirir. Kod ve sır yalnız özet (sha256) olarak saklanır;
   erteleme/iptal/yüz yüzeye çevirme sırları siler. Kodla danışan verisi okunamaz.
4. **Kabul.** Danışan bekleme ekranında kalır, uzman "Kabul et" diyene kadar iki taraf da
   görüntü/ses yayınlamaz. Aynı kişi ikinci cihazdan girerse eskisi düşer (LiveKit kimlik kuralı).
5. **Kayıt, döküm, özet yok.** Jetonda kayıt yetkisi yok; veritabanında yalnız giriş, başlangıç
   ve bitiş saatleri (`call_sessions`). SDP, IP ya da içerik loglanmaz.
6. **İlk sürümde görüşme web sayfasıdır** (`apps/call`, ayrı küçük statik paket; ücretsiz statik
   barındırma). Mobil uygulama sayfayı tarayıcıda açar (Expo Go'da yerel WebRTC yok); uzman
   panelde aynı bileşeni (`packages/call`) yan özetle kullanır. Kamera yalnız https ya da
   localhost'ta açılır. Uygulama içine gömme yüklenebilir sürümle gelir.
7. **Maliyet:** 1'e 1, kalite sınırı ayarda (varsayılan 720p), simulcast + dynacast + uyarlanır
   akış; bağlantı zayıflayınca kendi görüntüsü kapanır, ses sürer.

## Sonuçlar

- Grup görüşmesi gerekirse aynı altyapı yeter.
- Ücretsiz planın sınırı (ayda ~5.000 katılımcı dakikası ≈ 50 görüşme) test için yeterli.
- Telehealth mevzuatı (Uzaktan Sağlık Yönetmeliği) ve KVKK açık rıza metni hukukçuya sorulmalı.
