/**
 * Medya adresi: dosyalar herkese açık depolamada (R2), blokta yalnız anahtar durur.
 * Kök adres `media` fonksiyonundan bir kez alınır ve oturum boyunca saklanır.
 */
import { supabase } from './supabase';

let base: Promise<string | null> | null = null;

export function mediaBase(): Promise<string | null> {
  base ??= supabase.functions
    .invoke('media', { body: { action: 'config' } })
    .then(({ data, error }) =>
      error ? null : ((data as { baseUrl: string | null }).baseUrl ?? null),
    )
    .catch(() => null);
  return base;
}
