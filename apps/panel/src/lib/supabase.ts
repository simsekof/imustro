import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && anonKey);

/**
 * Tarayıcı istemcisi yalnız genel (anon) anahtarı taşır; yetki tamamen
 * veritabanındaki RLS kurallarındadır. Gizli anahtar tarayıcıya hiç girmez.
 */
export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});
