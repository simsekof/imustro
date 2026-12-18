import type { Role, WorkspaceKind } from '@imustro/shared';
import type { Session } from '@supabase/supabase-js';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Kullanıcının üyesi olduğu bir çalışma alanı (klinik / tek uzman / platform). */
export interface Workspace {
  id: string;
  name: string;
  slug: string;
  kind: WorkspaceKind;
  roles: Role[];
  brand: { displayName: string; primaryColor: string; accentColor: string };
}

interface AuthState {
  loading: boolean;
  session: Session | null;
  isPlatformAdmin: boolean;
  workspaces: Workspace[];
  /** Seçili çalışma alanı; panel her şeyi bu alan içinde gösterir. */
  current: Workspace | null;
  /** Seçili alandaki roller. */
  roles: Role[];
  selectWorkspace: (id: string) => void;
  /** Üyelik ve marka bilgisini yeniden okur (ör. marka kaydedildikten sonra). */
  reload: () => void;
  signOut: () => Promise<void>;
  /** İki adımlı giriş: şu anki ve ulaşılabilecek en yüksek doğrulama düzeyi. */
  aal: { current: string | null; next: string | null } | null;
  refreshAal: () => void;
  /** Şifre sıfırlama bağlantısıyla gelindi: yeni şifre ekranı gösterilir. */
  recovery: boolean;
  endRecovery: () => void;
}

const AuthContext = createContext<AuthState | null>(null);
const LAST_WS = 'imustro.workspace';

interface MemberRow {
  role: Role;
  workspace: {
    id: string;
    name: string;
    slug: string;
    kind: WorkspaceKind;
    workspace_branding: {
      display_name: string;
      primary_color: string;
      accent_color: string;
    } | null;
  } | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [isPlatformAdmin, setPlatformAdmin] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(() => localStorage.getItem(LAST_WS));
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [aal, setAal] = useState<AuthState['aal']>(null);
  const [aalVersion, setAalVersion] = useState(0);
  const [recovery, setRecovery] = useState(
    () =>
      window.location.pathname === '/sifre-yenile' ||
      window.location.hash.includes('type=recovery'),
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Üyelikler ve marka oturum başına TEK sorguda okunur (RLS: kişi kendi üyeliklerini görür).
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) {
      setWorkspaces([]);
      setPlatformAdmin(false);
      return;
    }
    if (version === 0) setLoading(true);
    void Promise.all([
      supabase
        .from('workspace_members')
        .select(
          'role, workspace:workspaces(id, name, slug, kind, workspace_branding(display_name, primary_color, accent_color))',
        )
        .eq('user_id', userId)
        .eq('status', 'active'),
      supabase.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    ]).then(([members, admin]) => {
      const byId = new Map<string, Workspace>();
      for (const m of (members.data ?? []) as unknown as MemberRow[]) {
        const w = m.workspace;
        if (!w) continue;
        const b = w.workspace_branding;
        const ws = byId.get(w.id) ?? {
          id: w.id,
          name: w.name,
          slug: w.slug,
          kind: w.kind,
          roles: [],
          brand: {
            displayName: b?.display_name ?? w.name,
            primaryColor: b?.primary_color ?? '#3d6b5a',
            accentColor: b?.accent_color ?? '#e0a458',
          },
        };
        ws.roles.push(m.role);
        byId.set(w.id, ws);
      }
      setWorkspaces([...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr')));
      setPlatformAdmin(!!admin.data);
      setLoading(false);
    });
  }, [userId, version]);

  // Doğrulama düzeyi oturum başına bir kez (ağ isteği yok, jetondan okunur).
  const token = session?.access_token;
  useEffect(() => {
    if (!token) {
      setAal(null);
      return;
    }
    void aalVersion;
    void supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data }) =>
        setAal({ current: data?.currentLevel ?? null, next: data?.nextLevel ?? null }),
      );
  }, [token, aalVersion]);

  const current = useMemo(
    () =>
      workspaces.find((w) => w.id === currentId) ??
      workspaces.find((w) => w.roles.some((r) => r !== 'client')) ??
      workspaces[0] ??
      null,
    [workspaces, currentId],
  );

  // Markalama: seçili kliniğin ana rengi panelin marka rengi olur; yan menü,
  // vurgu ve yumuşak tonlar CSS'te bu renkten türetilir (styles.css :root).
  useEffect(() => {
    const root = document.documentElement.style;
    if (current) root.setProperty('--brand', current.brand.primaryColor);
    else root.removeProperty('--brand');
  }, [current]);

  const value: AuthState = {
    loading,
    session,
    isPlatformAdmin,
    workspaces,
    current,
    roles: current?.roles ?? [],
    selectWorkspace: (id) => {
      localStorage.setItem(LAST_WS, id);
      setCurrentId(id);
    },
    reload: () => setVersion((v) => v + 1),
    signOut: async () => {
      localStorage.removeItem(LAST_WS);
      await supabase.auth.signOut();
    },
    aal,
    refreshAal: () => setAalVersion((v) => v + 1),
    recovery,
    endRecovery: () => {
      setRecovery(false);
      window.history.replaceState(null, '', '/');
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth, AuthProvider içinde kullanılmalı');
  return ctx;
}
