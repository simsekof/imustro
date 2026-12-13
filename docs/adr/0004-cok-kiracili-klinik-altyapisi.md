# ADR 0004: Çok kiracılı klinik altyapısı (SaaS)

- Tarih: 2026-12-13
- Durum: Kabul (kullanıcı kararı: klinik ve uzmanlara markalı altyapı; tek uygulama içinde klinik markası; ölçme araçları temelde)

## Bağlam

Imustro artık yalnız kendi danışanına hizmet satan bir pazar yeri değil. Klinikler ve tek başına çalışan uzmanlar aynı altyapıyı kendi adlarıyla kullanacak: randevu (isteğe bağlı ön görüşme), hatırlatmalar, ortak içerik kütüphanesi ve kendi programlarını tasarlayıp danışana atama, ölçme araçları ile puan ve gelişim takibi. Imustro'nun kendi 12 haftalık programı da bu altyapıda bir çalışma alanı olarak yaşar.

## Karar

1. **Çalışma alanı (workspace) en üst katmandır.** Türleri: `platform` (Imustro; ortak kütüphaneyi yayınlar), `clinic`, `solo`. Danışan, kayıt, içerik, ölçek, ayar, fiyat ve denetim kaydı bir çalışma alanına bağlıdır. Tek veritabanı, ayrım RLS ile veritabanında yapılır (klinik başına sunucu yok: en düşük maliyet).
2. **Roller çalışma alanı başınadır** (`workspace_members`: owner, admin, expert, client). Bir kişi A kliniğinde danışan, B'de uzman olabilir. Platform yöneticiliği ayrı tablodadır (`platform_admins`).
3. **Katılım davet koduyla** (`workspace_invites` + `redeem_invite`). Klinik kendini `create_workspace` ile açar ve sahibi olur.
4. **Markalama tek uygulama içindedir** (Apple 4.2.6 "picker" modeli): `workspace_branding` (ad, logo, renkler) ve markalı web adresi için `slug`. Ayrı mağaza uygulaması ileride ücretli paket olarak aynı koddan üretilir; veri modeli değişmez.
5. **İçerik kütüphanesi:** program ve ölçeklerin sahibi bir çalışma alanıdır. `visibility = 'library'` yalnız platform çalışma alanında verilebilir ve tüm kliniklerin uzmanlarına açılır. Klinik kütüphaneden `copy_program_to_workspace` ile kendi düzenlenebilir kopyasını alır (kaynak sürüm saklanır: lisans ve köken izi). Programın türü `course` (haftalık, kilitli) ya da `exercise` (tek seferlik, doğrudan atanır).
6. **Ölçme araçları:** `instruments` + dondurulan `instrument_versions` (sorular ve puanlama tek JSON tanımında). Puanlama kuralı: toplam/ortalama, ters puanlanan maddeler, alt ölçekler, kesme aralıkları. Puan **sunucuda** (`submit_assessment`) hesaplanır ve saklanır; aynı algoritma ortak pakette önizleme için vardır, testler ikisinin aynı sonucu verdiğini sınar. Yanıtlar yalnız eklenir; gelişim = aynı ölçeğin zaman içindeki puanları.
7. **Atama:** program (course) için `enrollments`; tek egzersiz ya da ölçek için `assignments` (tek seferlik ya da tekrarlı takvim JSON'u).
8. **Ayar katmanları:** uzman > proje > program > seans türü > çalışma alanı > genel > varsayılan. Uzman "ön görüşme sunuyorum" gibi tercihleri kendi kapsamında ayarlar.

## Sonuçlar

- v1 migration'ları v2 temeliyle değiştirildi (gerçek veri yoktu). Test veritabanı sıfırlanıp yeniden kurulur.
- KVKK: klinik veri sorumlusu, Imustro veri işleyen; sözleşme metinleri avukatla. Platform yöneticisi kliniklerin danışan bakım verisini (kayıt, atama, yolculuk, ölçüm yanıtı ve bunların denetim izi) RLS gereği göremez; destek için erişim ileride kliniğin onayıyla, süreli ve kayıtlı açılır.
- Pazar yeri, hak ediş ve gelir paylaşımı yalnız Imustro'nun kendi çalışma alanında kullanılır; klinikler kendi ücretlerini uygulama dışında alır (MVP).
