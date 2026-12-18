import type { Session } from '@supabase/supabase-js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

interface AuthState {
  loading: boolean;
  session: Session | null;
  /** İki adımlı giriş: şu anki ve ulaşılabilecek en yüksek doğrulama düzeyi. */
  aal: { current: string | null; next: string | null } | null;
  refreshAal: () => void;
}
const AuthContext = createContext<AuthState>({
  loading: true,
  session: null,
  aal: null,
  refreshAal: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ loading: boolean; session: Session | null }>({
    loading: true,
    session: null,
  });
  const [aal, setAal] = useState<AuthState['aal']>(null);
  const [aalVersion, setAalVersion] = useState(0);
  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setState({ loading: false, session: data.session }));
    const { data } = supabase.auth.onAuthStateChange((_e, session) =>
      setState({ loading: false, session }),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  // Doğrulama düzeyi jetondan okunur (ağ isteği yok).
  const token = state.session?.access_token;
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
  const refreshAal = useCallback(() => setAalVersion((v) => v + 1), []);

  return (
    <AuthContext.Provider value={{ ...state, aal, refreshAal }}>{children}</AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
