# Imustro

12 haftalık program + uzman seansları sunan terapi platformu. Tek TypeScript monorepo.

| Klasör            | İçerik                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/shared` | Ortak kod: alan tipleri, ayar kayıt defteri ve çözümleyici, kural motoru, para hesapları. Mobil, panel ve sunucu aynı kodu kullanır. |
| `supabase/`       | Veritabanı migration'ları (düz SQL), RLS kuralları, test verisi.                                                                     |
| `apps/panel`      | Uzman ve yönetici paneli (Vite + React, statik). _(Aşama 0, adım 5)_                                                                 |
| `apps/mobile`     | Danışan uygulaması (React Native + Expo). _(Aşama 0, adım 6)_                                                                        |
| `docs/adr`        | Mimari karar kayıtları: neyi neden seçtik.                                                                                           |

## Başlarken

```sh
pnpm install
pnpm test        # tüm testler
pnpm typecheck
pnpm lint
```

Node 22 ve pnpm 10 gerekir. Turbo telemetrisini kapatmak için: `export TURBO_TELEMETRY_DISABLED=1`.

## Değişmez kurallar

1. **Maliyet:** her parça, test aşamasında ücretsiz katmanda, canlıda Türkiye'de tek sunucu yığınında çalışacak şekilde yazılır.
2. **Kodda sabit iş değeri yok:** fiyat, oran, süre, gün sayısı, kural veritabanındadır (`packages/shared/src/settings`, `price_lists`, `rules`).
3. **Gerçek danışan verisi** hiçbir test ortamına girmez; yalnızca üretilmiş test verisi.
