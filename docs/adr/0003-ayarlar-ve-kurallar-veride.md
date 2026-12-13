# ADR 0003: Ayarlar, fiyatlar ve kurallar veride

- Tarih: 2026-12-10
- Durum: Kabul (kullanıcı kararı: fiyat ve oranlar panelden ayarlanabilir olmalı)

## Karar

- **Ayarlar** (`settings`): tipli kayıt defteri `packages/shared/src/settings/registry.ts` içinde; değerler veritabanında, kapsamlı (proje > program > track > genel; ADR 0004 ile uzman ve çalışma alanı kapsamları eklendi) ve geçerlilik tarihli. Panel ayar ekranını kayıt defterinden üretir.
- **Fiyatlar ve gelir paylaşımı** (`price_lists`, `revenue_splits`): geçerlilik tarihli; alınmış sipariş eski fiyatı saklar. Tutarlar kuruş (tam sayı), oranlar baz puan.
- **Dallanma kuralları** (`rules`): JSON "koşul + eylem", tek kural motoru (`packages/shared/src/rules`). Tek geçiş, öncelik sıralı, döngü yok, derinlik sınırlı.

## Sonuçlar

Yeni fiyat, oran, süre veya kural için kod değişikliği ve uygulama mağazası güncellemesi gerekmez.
