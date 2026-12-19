/**
 * Kim olarak kullanılıyor: danışan mı uzman mı? Aynı uygulama iki rolü de
 * taşır; iki rolü olan kişi Menü'den geçiş yapar (tercih telefonda saklanır).
 */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { refreshApptReminders, setReminderOwner } from './apptReminders';
import { loadSettings } from './clientData';
import { unreadCount } from './messages';
import { getPrefs, setPrefs } from './prefs';
import { listenPushTaps, registerPush } from './push';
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
  /** Yalnız sekreter: telefonda iş yok, panel bilgisayardan kullanılır. */
  deskOnly: boolean;
  /** Klinik mesajlaşmayı kapattıysa Mesajlar sekmesi görünmez. */
  messagesOn: boolean;
  unread: number;
  refreshUnread: () => void;
  /** Uzman: kendi mesaj ayarı (kurum kapattıysa açılamaz). */
  myMessaging: boolean;
  clinicMessaging: boolean;
  setMyMessaging: (open: boolean) => Promise<string | null>;
  setMode: (m: Mode) => void;
  /** Üyelikleri yeniden okur (davet koduyla katıldıktan sonra). */
  reload: () => void;
}

const EMPTY: ModeState = {
  ready: false,
  me: '',
  name: '',
  clientWs: null,
  staffWs: null,
  mode: 'client',
  canSwitch: false,
  deskOnly: false,
  messagesOn: true,
  unread: 0,
  refreshUnread: () => undefined,
  myMessaging: false,
  clinicMessaging: true,
  setMyMessaging: async () => null,
  setMode: () => undefined,
  reload: () => undefined,
};
const Ctx = createContext<ModeState>(EMPTY);

export function ModeProvider({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const [s, setS] = useState<
    Omit<
      ModeState,
      'setMode' | 'refreshUnread' | 'unread' | 'setMyMessaging' | 'messagesOn' | 'reload'
    > & {
      clientOn: boolean;
    }
  >({ ...EMPTY, clientOn: false });
  const [unread, setUnread] = useState(0);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const uid = session?.user.id ?? '';

  useEffect(() => {
    if (!uid) return setS({ ...EMPTY, clientOn: false });
    void version;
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
      // Sekreter uzman ekranlarını kullanmaz (terapi bilgisi görmez); yalnız panel.
      const staffWs =
        rows.find((r) => ['owner', 'admin', 'expert'].includes(r.role))?.workspace_id ?? null;
      const deskOnly = !clientWs && !staffWs && rows.some((r) => r.role === 'secretary');
      const canSwitch = !!clientWs && !!staffWs;
      const mode: Mode = staffWs && (!clientWs || prefs.mode === 'expert') ? 'expert' : 'client';
      const clinicMessaging = staffWs
        ? await loadSettings(staffWs, uid)
            .then((g) => ({ clinic: g('messages.enabled'), mine: g('messages.expert_open') }))
            .catch(() => ({ clinic: true, mine: false }))
        : { clinic: true, mine: false };
      // Danışan: en az bir uzmanında mesajlaşma açıksa Mesajlar görünür.
      const clientOn = clientWs
        ? await supabase
            .rpc('my_experts')
            .then(({ data }) => ((data ?? []) as { messaging: boolean }[]).some((e) => e.messaging))
        : false;
      const full = String((p.data as { display_name?: string } | null)?.display_name ?? '').trim();
      setS({
        ready: true,
        me: uid,
        name: full.split(/\s+/)[0] ?? '',
        clientWs,
        staffWs,
        mode,
        canSwitch,
        deskOnly,
        clientOn,
        myMessaging: clinicMessaging.mine,
        clinicMessaging: clinicMessaging.clinic,
      });
    })();
  }, [uid, version]);

  // Görüşme hatırlatmaları: oturum belli olunca kişiyi bildir (değiştiyse eskiler
  // silinir), sonra açılışta ve uygulama her öne geldiğinde yenile.
  useEffect(() => {
    if (loading) return;
    void setReminderOwner(uid)
      .then(() => (uid ? registerPush(uid) : null))
      .then(() => refreshApptReminders());
    if (!uid) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void refreshApptReminders();
    });
    return () => sub.remove();
  }, [uid, loading]);

  useEffect(() => {
    const stop = listenPushTaps();
    return stop;
  }, []);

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

  const setMyMessaging = useCallback(
    async (open: boolean) => {
      if (!s.staffWs) return 'Uzman hesabı bulunamadı';
      const { error } = await supabase.rpc('set_my_messaging', {
        p_workspace_id: s.staffWs,
        p_open: open,
      });
      if (error) return error.message;
      setS((x) => ({ ...x, myMessaging: open }));
      return null;
    },
    [s.staffWs],
  );

  const messagesOn = s.mode === 'expert' ? s.clinicMessaging && s.myMessaging : s.clientOn;
  return (
    <Ctx.Provider
      value={{ ...s, messagesOn, unread, refreshUnread, setMode, setMyMessaging, reload }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useMode = () => useContext(Ctx);
