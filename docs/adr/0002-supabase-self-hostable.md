# ADR 0002: Supabase, Türkiye'de self-host edilebilir şekilde

- Tarih: 2026-12-10
- Durum: Önerildi

## Bağlam

Test aşaması ücretsiz olmalı; canlıda sağlık verisi Türkiye'de kalmalı (KVKK). Ayrı bir API sunucusu ayrı maliyet ve bakım demektir.

## Karar

Supabase (Postgres, Auth, Storage, Edge Functions). Testte bulut ücretsiz katman (yalnız üretilmiş veri), canlıda aynı açık kaynak yığın Türkiye'de Docker ile.

- İş mantığı Postgres'te: RLS, fonksiyonlar, `pg_cron` ile zamanlanmış hatırlatmalar.
- Edge Function yalnızca gizli anahtar gereken işler için (LiveKit token, ödeme webhook'u, push).
- Migration'lar düz SQL; yalnız açık kaynak sürümde de bulunan özellikler kullanılır.

## Sonuçlar

- Test aşaması 0 $/ay. Ücretsiz projeler 1 hafta hareketsizlikte durur: geliştirmede yerel Supabase (Docker) kullanılır.
- Taşınma = aynı yığını Türkiye'de kurup veritabanı yedeğini yüklemek.
