/**
 * Kim olarak kullanılıyor: danışan mı uzman mı? Aynı uygulama iki rolü de
 * taşır; iki rolü olan kişi Menü'den geçiş yapar (tercih telefonda saklanır).
 */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { loadSettings } from './clientData';
import { unreadCount } from './messages';
import { getPrefs, setPrefs } from './prefs';
import { supabase } from './supabase';

export type Mode = 'client' | 'expert';

export interface ModeState {
  ready: boolean;
  me: string;
  name: string;
  /** Danışan olarak bağlı olduğu klinik. */
  clientWs: string | null;
  /** Uzman/personel olduğu klinik. */
  staffWs: string | null;
  mode: Mode;
  canSwitch: boolean;
  /** Klinik mesajlaşmayı kapattıysa Mesajlar sekmesi görünmez. */
  messagesOn: boolean;
  unread: number;
  refreshUnread: () => void;
  setMode: (m: Mode) => void;
}

const EMPTY: ModeState = {
  ready: false,
  me: '',
  name: '',
  clientWs: null,
  staffWs: null,
  mode: 'client',
  canSwitch: false,
  messagesOn: true,
  unread: 0,
  refreshUnread: () => undefined,
  setMode: () => undefined,
};
const Ctx = createContext<ModeState>(EMPTY);

export function ModeProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [s, setS] = useState<Omit<ModeState, 'setMode' | 'refreshUnread' | 'unread'>>(EMPTY);
  const [unread, setUnread] = useState(0);
  const uid = session?.user.id ?? '';

  useEffect(() => {
    if (!uid) return setS(EMPTY);
    void (async () => {
      const [p, m, prefs] = await Promise.all([
        supabase.from('profiles').select('display_name').eq('id', uid).maybeSingle(),
        supabase
          .from('workspace_members')
          .select('workspace_id, role, joined_at')
          .eq('user_id', uid)
          .eq('status', 'active')
          .order('joined_at', { ascending: false }),
        getPrefs(),
      ]);
      const rows = (m.data ?? []) as { workspace_id: string; role: string }[];
      const clientWs = rows.find((r) => r.role === 'client')?.workspace_id ?? null;
      const staffWs = rows.find((r) => r.role !== 'client')?.workspace_id ?? null;
      const canSwitch = !!clientWs && !!staffWs;
      const mode: Mode = staffWs && (!clientWs || prefs.mode === 'expert') ? 'expert' : 'client';
      const ws = mode === 'expert' ? staffWs : clientWs;
      const get = await loadSettings(ws, mode === 'expert' ? uid : null).catch(() => null);
      const messagesOn = get ? get('messages.enabled') : true;
      const full = String((p.data as { display_name?: string } | null)?.display_name ?? '').trim();
      setS({
        ready: true,
        me: uid,
        name: full.split(/\s+/)[0] ?? '',
        clientWs,
        staffWs,
        mode,
        canSwitch,
        messagesOn,
      });
    })();
  }, [uid]);

  const refreshUnread = useCallback(() => {
    if (uid) void unreadCount(uid).then(setUnread);
  }, [uid]);

  // Okunmamış sayısı: açılışta ve uygulama öne gelince (sürekli bağlantı yok).
  useEffect(() => {
    refreshUnread();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') refreshUnread();
    });
    return () => sub.remove();
  }, [refreshUnread]);

  const setMode = useCallback((mode: Mode) => {
    setS((x) => ({ ...x, mode }));
    void setPrefs({ mode });
  }, []);

  return <Ctx.Provider value={{ ...s, unread, refreshUnread, setMode }}>{children}</Ctx.Provider>;
}

export const useMode = () => useContext(Ctx);
