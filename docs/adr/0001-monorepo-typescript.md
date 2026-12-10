# ADR 0001: Tek TypeScript monorepo

- Tarih: 2026-12-10
- Durum: Kabul (kullanıcı React Native + Expo seçti, 2026-12-10)

## Bağlam

Danışan mobil uygulaması, uzman/yönetici web paneli ve sunucu tarafı aynı iş kurallarını (hafta kilidi, ayarlar, dallanma kuralları, gelir paylaşımı) uygular. Uzun vadede en büyük maliyet geliştirme ve bakım zamanıdır.

## Karar

pnpm workspaces + Turborepo ile tek depo. Mobil React Native (Expo), panel Vite + React, sunucu tarafı Supabase (Postgres + Edge Functions, TypeScript). İş kuralları `packages/shared` içinde, saf fonksiyon ve testli.

## Sonuçlar

- Bir kural tek yerde değişir, her yerde aynı davranır.
- Widget'lar yine native (Swift / Kotlin) yazılır; bu her seçenekte geçerlidir.
- CI tek iş: lint, tip kontrolü, test. GitHub Actions ücretsiz dakikaları içinde kalır.
