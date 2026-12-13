import { type ExerciseSettings, type InstrumentPurpose, slugCode } from '@imustro/shared';
import { supabase } from './supabase';

/**
 * Yeni ölçek ya da egzersiz formu + boş taslak sürüm oluşturur. Kod addan üretilir; aynı kod
 * varsa sonuna sayı eklenerek yeniden denenir. Taslak sürümün kimliğini döndürür.
 */
export async function createInstrument(
  workspaceId: string,
  meta: {
    name: string;
    description: string;
    license_note?: string;
    purpose?: InstrumentPurpose;
    exercise_settings?: ExerciseSettings;
  },
): Promise<{ id: string; versionId: string }> {
  let code = slugCode(meta.name);
  for (let k = 2; k < 20; k++) {
    const { data, error } = await supabase
      .from('instruments')
      .insert({ workspace_id: workspaceId, code, ...meta })
      .select('id')
      .single();
    if (data) {
      const { data: v, error: e2 } = await supabase.rpc('new_instrument_draft', {
        p_instrument_id: data.id,
      });
      if (e2) throw new Error(e2.message);
      return { id: data.id as string, versionId: v as string };
    }
    if (error?.code !== '23505') throw new Error(error?.message ?? 'Oluşturulamadı');
    code = `${slugCode(meta.name).slice(0, 58)}_${k}`;
  }
  throw new Error('Oluşturulamadı');
}
