import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { Layout } from './components/Layout';
import { MfaChallengePage, MfaRequiredPage } from './components/Mfa';
import { isConfigured } from './lib/supabase';
import { useSetting } from './lib/useSetting';
import { isStaff, NAV, PANEL_ROLES } from './nav';
import { BoardPage } from './pages/BoardPage';
import { BrandPage } from './pages/BrandPage';
import { CalendarPage } from './pages/CalendarPage';
import { CallPage } from './pages/CallPage';
import { ClientDetailPage } from './pages/ClientDetailPage';
import { ClientsPage } from './pages/ClientsPage';
import { ComingSoon } from './pages/ComingSoon';
import { ConsentDocsPage } from './pages/ConsentDocsPage';
import { DeskClientsPage } from './pages/DeskClientsPage';
import { DeskRequestsPage } from './pages/DeskRequestsPage';
import { ExerciseFormEditorPage } from './pages/ExerciseFormEditorPage';
import { HomePage } from './pages/HomePage';
import { InstrumentEditorPage } from './pages/InstrumentEditorPage';
import { InstrumentsPage } from './pages/InstrumentsPage';
import { JoinPage } from './pages/JoinPage';
import { LibraryPage } from './pages/LibraryPage';
import { LoginPage } from './pages/LoginPage';
import { MessagesPage } from './pages/MessagesPage';
import { MySettingsPage } from './pages/MySettingsPage';
import { PageEditorPage } from './pages/PageEditorPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProgramDetailPage } from './pages/ProgramRoadmapPage';
import { PublicBookingPage } from './pages/PublicBookingPage';
import { PublicBookingSetupPage } from './pages/PublicBookingSetupPage';
import { ReportsPage } from './pages/ReportsPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ResponsePage } from './pages/ResponsePage';
import { RoomsPage } from './pages/RoomsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TeamPage } from './pages/TeamPage';
import { WeekPage } from './pages/WeekPage';

const PAGES: Record<string, ReactNode> = {
  '/': <HomePage />,
  '/ayarlar': <SettingsPage />,
  '/ekip': <TeamPage />,
  '/marka': <BrandPage />,
  '/olcekler': <InstrumentsPage />,
  '/danisanlar': <ClientsPage />,
  '/kutuphane': <LibraryPage />,
  '/profil': <ProfilePage />,
  '/ayarlarim': <MySettingsPage />,
  '/takvim': <CalendarPage />,
  '/mesajlar': <MessagesPage />,
  '/pano': <BoardPage />,
  '/istekler': <DeskRequestsPage />,
  '/danisan-listesi': <DeskClientsPage />,
  '/odalar': <RoomsPage />,
  '/onam-metinleri': <ConsentDocsPage />,
  '/raporlar': <ReportsPage />,
  '/randevu-sayfasi': <PublicBookingSetupPage />,
};

function Gate() {
  const { loading, session, roles, current, aal, recovery } = useAuth();
  const { pathname } = useLocation();
  const mfaRequired = useSetting('security.staff_mfa_required', {
    workspaceId: current?.roles.some((r) => r !== 'client') ? current.id : null,
  });
  if (recovery) return <ResetPasswordPage />;
  if (loading) return <main className="center muted">Yükleniyor…</main>;
  // İki adımlı giriş açık hesap: şifreden sonra kod.
  if (session && aal?.next === 'aal2' && aal.current !== 'aal2') return <MfaChallengePage />;
  // Klinik zorunlu tuttu, kişide henüz kurulu değil (danışan rolü hariç).
  if (
    session &&
    mfaRequired === true &&
    aal?.next === 'aal1' &&
    roles.some((r) => r !== 'client')
  ) {
    return <MfaRequiredPage />;
  }
  // Davet bağlantısı herkese açık: kayıt, giriş ve katılım burada.
  if (pathname === '/katil' || (session && roles.length === 0)) return <JoinPage />;
  if (!session) return <LoginPage />;
  if (!roles.some((r) => PANEL_ROLES.includes(r))) {
    return (
      <main className="center stack">
        <p>
          Bu panel klinikler, uzmanlar ve yöneticiler içindir. Danışanlar mobil uygulamayı kullanır.
        </p>
      </main>
    );
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        {NAV.filter((n) => n.roles.some((r) => roles.includes(r))).map((n) => (
          <Route
            key={n.path}
            path={n.path}
            element={
              PAGES[n.path] ?? <ComingSoon title={n.label} stage={n.comingIn ?? 'sonraki aşama'} />
            }
          />
        ))}
        {/* Yalnız sekreter olan biri ana sayfada panoyu görür. */}
        {!isStaff(roles) && <Route path="/" element={<Navigate to="/pano" replace />} />}
        {isStaff(roles) && (
          <>
            <Route path="/olcekler/:id" element={<InstrumentEditorPage />} />
            <Route path="/danisanlar/:id" element={<ClientDetailPage />} />
            <Route path="/gorusme/:id" element={<CallPage />} />
            <Route path="/danisanlar/:id/yanit/:responseId" element={<ResponsePage />} />
            <Route path="/kutuphane/form/:id" element={<ExerciseFormEditorPage />} />
            <Route path="/kutuphane/:id" element={<ProgramDetailPage />} />
            <Route path="/kutuphane/:id/hafta/:weekId" element={<WeekPage />} />
            <Route path="/kutuphane/:id/sayfa/:pageId" element={<PageEditorPage />} />
          </>
        )}
        <Route path="*" element={<ComingSoon title="Sayfa bulunamadı" stage="—" />} />
      </Route>
    </Routes>
  );
}

export function App() {
  if (!isConfigured) {
    return (
      <main className="center">
        <p className="error">
          VITE_SUPABASE_URL ve VITE_SUPABASE_ANON_KEY tanımlı değil (.env.example'a bakın).
        </p>
      </main>
    );
  }
  // Herkese açık randevu sayfası: giriş gerektirmez, oturum katmanı yüklenmez.
  if (window.location.pathname.startsWith('/r/')) return <PublicBookingPage />;
  // Panelin kendisi başka bir sitenin içine gömülemez (tıklama tuzağına karşı).
  if (window.top !== window.self) {
    return (
      <main className="center">
        <p>Bu sayfa başka bir sitenin içinde açılamaz. Lütfen yeni sekmede açın.</p>
      </main>
    );
  }
  return (
    <AuthProvider>
      <BrowserRouter>
        <Gate />
      </BrowserRouter>
    </AuthProvider>
  );
}
