import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Oturum başına tek istek: menü ve ana sayfa aynı adı paylaşır.
const cache = new Map<string, Promise<string>>();

export function useMyName(userId: string | undefined): string {
  const [name, setName] = useState('');
  useEffect(() => {
    if (!userId) return;
    let p = cache.get(userId);
    if (!p) {
      p = Promise.resolve(
        supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
      ).then(({ data }) => (data?.display_name as string | undefined) ?? '');
      cache.set(userId, p);
    }
    let alive = true;
    void p.then((n) => alive && setName(n));
    return () => {
      alive = false;
    };
  }, [userId]);
  return name;
}
