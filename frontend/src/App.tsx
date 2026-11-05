import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Header } from './components/layout/Header';
import { Footer } from './components/layout/Footer';
import { HeroSection } from './components/landing/HeroSection';
import { QuickTestBench } from './components/landing/QuickTestBench';
import { FeatureCards } from './components/landing/FeatureCards';
import { DefenseLayers } from './components/landing/DefenseLayers';
import { GatekeeperCTA } from './components/landing/GatekeeperCTA';
import { AmbientBackground } from './components/fx/AmbientBackground';
import { DocsView } from './components/docs/DocsView';
import { AuthModal } from './components/auth/AuthModal';
import { KeyStudioView } from './components/keys/KeyStudioView';
import { PolicyStudioView } from './components/policies/PolicyStudioView';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

const MainContent: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const [currentView, setCurrentView] = useState<'landing' | 'policies' | 'keys' | 'docs'>(() =>
    window.location.hash === '#docs' ? 'docs' : 'landing'
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authInitialTab, setAuthInitialTab] = useState<'login' | 'register'>('login');
  const [targetViewAfterAuth, setTargetViewAfterAuth] = useState<'landing' | 'policies' | 'keys' | 'docs'>('landing');

  const handleNavigate = (view: 'landing' | 'policies' | 'keys' | 'docs') => {
    if ((view === 'policies' || view === 'keys') && !isAuthenticated) {
      setTargetViewAfterAuth(view);
      setAuthInitialTab('login');
      setAuthModalOpen(true);
      return;
    }
    setCurrentView(view);
    // Docs get a shareable URL; other views stay on the bare path
    window.history.replaceState(null, '', view === 'docs' ? '#docs' : window.location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAuth = (tab: 'login' | 'register' = 'login') => {
    setAuthInitialTab(tab);
    setTargetViewAfterAuth('landing');
    setAuthModalOpen(true);
  };

  const handleScrollToTest = () => {
    if (currentView !== 'landing') {
      setCurrentView('landing');
      setTimeout(() => {
        document.getElementById('quick-test-section')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      document.getElementById('quick-test-section')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col bg-[#060505] text-[#e5e1e4]">
      <AmbientBackground />

      {/* Top Header */}
      <Header
        currentView={currentView}
        onNavigate={handleNavigate}
        onOpenAuth={handleOpenAuth}
      />

      {/* Main Content Area */}
      <main key={currentView} className="relative z-10 flex-1 w-full animate-in fade-in slide-in-from-bottom-2 duration-300">
        {currentView === 'landing' && (
          <ErrorBoundary area="Home">
            <HeroSection
              onScrollToTest={handleScrollToTest}
              onNavigateKeys={() => handleNavigate('keys')}
              onOpenAuth={() => handleOpenAuth('login')}
            />
            <DefenseLayers />
            <QuickTestBench onOpenAuth={handleOpenAuth} />
            <FeatureCards />
            <GatekeeperCTA
              primaryLabel={isAuthenticated ? 'Configure a policy' : 'Claim your API key'}
              onPrimary={() => (isAuthenticated ? handleNavigate('policies') : handleOpenAuth('register'))}
              onDocs={() => handleNavigate('docs')}
            />
          </ErrorBoundary>
        )}

        {currentView === 'keys' && (
          <ErrorBoundary area="Key Studio">
            <KeyStudioView />
          </ErrorBoundary>
        )}

        {currentView === 'policies' && (
          <ErrorBoundary area="Policy Studio">
            <PolicyStudioView />
          </ErrorBoundary>
        )}

        {currentView === 'docs' && (
          <ErrorBoundary area="Documentation">
            <DocsView onNavigate={handleNavigate} />
          </ErrorBoundary>
        )}
      </main>

      {/* Footer */}
      <Footer />

      {/* Authentication Modal */}
      <AuthModal
        isOpen={authModalOpen}
        initialTab={authInitialTab}
        onClose={() => setAuthModalOpen(false)}
        onSuccessRedirect={() => {
          setCurrentView(targetViewAfterAuth);
        }}
      />
    </div>
  );
};

export function App() {
  return (
    <AuthProvider>
      <MainContent />
    </AuthProvider>
  );
}

export default App;
