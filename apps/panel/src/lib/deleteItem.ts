import { supabase } from './supabase';

export type DeleteOutcome = 'deleted' | 'archived';

/**
 * Kütüphane içeriğini siler. Sunucu, içerik hiç kullanılmadıysa tamamen siler;
 * danışanlarca kullanıldıysa arşivler (listeden kalkar, geçmiş kayıtlar korunur).
 */
export async function deleteLibraryItem(
  itemType: 'program' | 'form' | 'instrument',
  id: string,
): Promise<DeleteOutcome> {
  const { data, error } = await supabase.rpc('delete_library_item', {
    p_item_type: itemType,
    p_id: id,
  });
  if (error) throw new Error(error.message);
  return data as DeleteOutcome;
}

export function deleteMessage(name: string, outcome: DeleteOutcome): string {
  return outcome === 'deleted'
    ? `"${name}" silindi.`
    : `"${name}" danışanlarca kullanıldığı için arşivlendi: listelerden kalktı, yeni atama yapılamaz; danışanların mevcut kayıtları ve geçmişi korunuyor.`;
}
