# ADR 0004: Çok kiracılı yapı (klinikler) ve ölçme araçları

- Tarih: 2026-12-13
- Durum: Kabul edildi (markalama: "tek uygulama, içinde klinik markası")

## Bağlam

Uygulama tek bir işletmenin değil, birçok klinik ve tek başına çalışan uzmanın kendi adıyla kullandığı bir altyapı olacak. Klinikler hazır kütüphaneden program ve ölçek seçebilmeli, kendi içeriklerini ve ölçeklerini de oluşturabilmeli. Danışanların puanları ve gelişimi izlenmeli.

## Karar

- **Çalışma alanı (workspace):** klinik (`clinic`), tek uzman (`solo`) ya da Imustro'nun kendisi (`platform`). Klinik verisi taşıyan her satır bir çalışma alanına bağlıdır. Ayrımı veritabanı RLS ile yapar. Tek veritabanı paylaşılır, klinik başına sunucu açılmaz (maliyet).
- **Roller (alan içinde):** owner/admin (yönetim, içerik ve ölçek yazma, tüm danışanlar), expert (yalnız kendi danışanları), staff (sekreterya, klinik veri yok), client.
- **Markalama:** App Store'da tek uygulama. Danışan davet koduyla katılır, uygulama kliniğin adı, logosu ve renkleriyle görünür (`workspaces.branding`, `workspace_public()`). Kliniğe ayrı mağaza uygulaması ileride ücretli bir seçenek olabilir.
- **Kütüphane:** `workspace_id` boş olan program ve ölçekler Imustro kütüphanesidir. Klinik bunları olduğu gibi kullanır ya da kopyalayıp uyarlar (`copy_program_to_workspace`, `copy_assessment_to_workspace`). Lisanslı ölçeklerde kopyalama kapatılabilir (`assessments.copyable`).
- **Ölçekler:** tanım (sorular ve puanlama) sürümlü tek bir JSON'dur ve yayınlanınca dondurulur. Puan veritabanında hesaplanır (`submit_assessment`). Yanıtlar değiştirilemez. Tekrarlı ölçüm aynı serideki yeni atamalarla yapılır. Gelişim `assessment_scale_scores` görünümündedir. Puanı danışana gösterme kararı uzmanındır.
- **Ayarlar:** kapsam sırası: proje > program > uzman > klinik > seans türü > genel.
- **KVKK:** klinik veri sorumlusu, Imustro veri işleyendir. Platform yöneticisinin kayıt, atama ve yanıtlar üzerinde genel okuma yetkisi yoktur. Bu verileri yalnız ilgili alanın üyesi görür.

## Sonuçlar

- Klinik başına ek altyapı maliyeti yok. RLS sorguları üyelik ve alan indeksleriyle ucuz tutulur.
- Kendi kendine klinik kaydı ve abonelik, ödeme aşamasında eklenecek. Şimdilik alanı platform yöneticisi açar (`create_workspace`).
- Puanlama iki yerde yazılıdır: SQL (asıl) ve TypeScript (önizleme, test verisi). Aynı örnek iki tarafta da test edilir.
