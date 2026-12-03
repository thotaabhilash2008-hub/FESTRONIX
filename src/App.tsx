import React, { lazy, Suspense, useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { RegistrationClosedHero } from './components/RegistrationClosedHero';
import { PaymentRecoveryTicker } from './components/PaymentRecoveryTicker';
import { GlitchOpeningHeroSection } from './components/GlitchOpeningHeroSection';
import { EventsGlimpseSection } from './components/EventsGlimpseSection';
import { DepartmentsSection } from './components/DepartmentsSection';
import { Footer } from './components/Footer';
import { FullscreenIntro } from './components/FullscreenIntro';
const EventDetailModal = lazy(() => import('./components/EventDetailModal').then(module => ({ default: module.EventDetailModal })));
const RegistrationModal = lazy(() => import('./components/RegistrationModal').then(module => ({ default: module.RegistrationModal })));
const DigitalPassModal = lazy(() => import('./components/DigitalPassModal').then(module => ({ default: module.DigitalPassModal })));
const CertificatePage = lazy(() => import('./components/CertificatePage').then(module => ({ default: module.CertificatePage })));
const AdminPortal = lazy(() => import('./components/admin/AdminPortal').then(module => ({ default: module.AdminPortal })));
const PublicSponsorsPage = lazy(() => import('./components/PublicSponsorsPage').then(module => ({ default: module.PublicSponsorsPage })));
const AllEventsPage = lazy(() => import('./components/AllEventsPage'));
const PrivacyPolicyPage = lazy(() => import('./components/legal/PrivacyPolicyPage').then(module => ({ default: module.PrivacyPolicyPage })));
const TermsAndConditionsPage = lazy(() => import('./components/legal/TermsAndConditionsPage').then(module => ({ default: module.TermsAndConditionsPage })));
const RefundPolicyPage = lazy(() => import('./components/legal/RefundPolicyPage').then(module => ({ default: module.RefundPolicyPage })));

import { StorageService } from './services/storageService';
import { fetchFirebasePublicEvents } from './services/firebasePublicEventService';
import { AuthService } from './services/authService';
import { FestEvent, Registration, Announcement, Department, User } from './types/festronix';
import { isSupabaseConfigured } from './lib/supabase';
import { isFirebaseConfigured } from './lib/firebase';
import { ScrollAnimationsProvider } from './components/animations';
const KineticStage3D = lazy(() => import('./components/3d/KineticStage3D'));
import { AboutSection } from './components/AboutSection';
import { RegistrationCtaSection } from './components/RegistrationCtaSection';

const GUEST_PASS_CACHE_KEY = 'festronix_guest_pass_cache_v1';
const COMING_SOON_ONLY = false;
const PUBLIC_REGISTRATIONS_CLOSED = true;

// Opening page shown while registrations are paused. It keeps the original
// coming-soon backdrop and brand lockup, with a glitch/restoration status.
// The normal site is restored when COMING_SOON_ONLY is flipped to false.
const ComingSoonPage: React.FC = () => (
  <ScrollAnimationsProvider>
    <div
      className="public-site-shell coming-soon-shell"
      style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}
    >
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 0,
          background: 'radial-gradient(ellipse 70% 35% at 50% 0%, rgba(30, 58, 138, 0.16) 0%, transparent 80%)'
        }}
      />
      <main
        className="public-main coming-soon-main"
        style={{ flex: 1, position: 'relative', zIndex: 10, display: 'flex', flexDirection: 'column' }}
      >
        <GlitchOpeningHeroSection />
      </main>
    </div>
  </ScrollAnimationsProvider>
);

const cachePassesOnDevice = (passes: Registration[]) => {
  if (typeof window === 'undefined' || passes.length === 0) return;

  try {
    const existing = JSON.parse(localStorage.getItem(GUEST_PASS_CACHE_KEY) || '[]');
    const byId = new Map<string, Registration>();
    [...(Array.isArray(existing) ? existing : []), ...passes].forEach(pass => {
      if (!pass?.id) return;
      // Do not cache large payment screenshots or one-time delivery tokens.
      byId.set(pass.id, { ...pass, paymentScreenshotUrl: undefined, emailDeliveryToken: undefined });
    });
    localStorage.setItem(GUEST_PASS_CACHE_KEY, JSON.stringify(Array.from(byId.values()).slice(-25)));

    const ids = Array.from(byId.keys()).slice(-25);
    localStorage.setItem('festronix_my_registered_pass_ids', JSON.stringify(ids));
    const latest = passes[passes.length - 1];
    if (latest.leaderEmail) localStorage.setItem('festronix_last_registered_email', latest.leaderEmail);
    if (latest.leaderRoll) localStorage.setItem('festronix_last_registered_roll', latest.leaderRoll);
    localStorage.setItem('festronix_last_pass_id', latest.id);
  } catch (error) {
    console.warn('Unable to cache guest pass on this device:', error);
  }
};

export const App: React.FC = () => {
  // Admin View State (supports #admin hash, /admin pathname, or portal button)
  const checkIsAdmin = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const search = window.location.search.toLowerCase();
    return (
      hash === '#admin' ||
      path === '/admin' ||
      path === '/admin/' ||
      path.startsWith('/admin') ||
      search.includes('admin=true')
    );
  };

  const [isAdminView, setIsAdminView] = useState<boolean>(checkIsAdmin);

    // Public Sponsors Page View State (supports #sponsors, #partners, /sponsors, /partners)
  const checkIsSponsorsPage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const search = window.location.search.toLowerCase();
    return (
      hash === '#sponsors' ||
      hash === '#partners' ||
      path === '/sponsors' ||
      path === '/sponsors/' ||
      path === '/partners' ||
      path === '/partners/' ||
      path.startsWith('/sponsors') ||
      path.startsWith('/partners') ||
      search.includes('sponsors=true') ||
      search.includes('partners=true')
    );
  };

  const [isSponsorsPageOpen, setIsSponsorsPageOpen] = useState<boolean>(checkIsSponsorsPage);

  const checkIsPassesPage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    return path === '/passes' || path === '/passes/';
  };

  const checkIsCertificatePage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    return path === '/certificate' || path === '/certificate/';
  };

  const getRegistrationSlug = () => {
    if (typeof window === 'undefined') return '';
    const match = window.location.pathname.match(/^\/register\/([^/]+)\/?$/i);
    return match ? decodeURIComponent(match[1]) : '';
  };

  const checkIsAllEventsPage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const search = window.location.search.toLowerCase();
    return (
      path === '/events' ||
      path === '/events/' ||
      hash === '#all-events' ||
      hash === '#events-all' ||
      search.includes('events=all')
    );
  };

  const checkIsPrivacyPage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/privacy' ||
      path === '/privacy/' ||
      path === '/privacy-policy' ||
      path === '/privacy-policy/' ||
      hash === '#privacy' ||
      hash === '#privacy-policy'
    );
  };

  const checkIsTermsPage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/terms' ||
      path === '/terms/' ||
      path === '/terms-and-conditions' ||
      path === '/terms-and-conditions/' ||
      hash === '#terms' ||
      hash === '#terms-and-conditions'
    );
  };

  const checkIsRefundPage = () => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return (
      path === '/refund' ||
      path === '/refund/' ||
      path === '/refund-policy' ||
      path === '/refund-policy/' ||
      hash === '#refund' ||
      hash === '#refund-policy'
    );
  };

  const [isPassesPageOpen, setIsPassesPageOpen] = useState<boolean>(checkIsPassesPage);
  const [isCertificatePageOpen, setIsCertificatePageOpen] = useState<boolean>(checkIsCertificatePage);
  const [isAllEventsPageOpen, setIsAllEventsPageOpen] = useState<boolean>(checkIsAllEventsPage);
  const [isPrivacyPageOpen, setIsPrivacyPageOpen] = useState<boolean>(checkIsPrivacyPage);
  const [isTermsPageOpen, setIsTermsPageOpen] = useState<boolean>(checkIsTermsPage);
  const [isRefundPageOpen, setIsRefundPageOpen] = useState<boolean>(checkIsRefundPage);
  const [isRegistrationPageOpen, setIsRegistrationPageOpen] = useState<boolean>(() => Boolean(getRegistrationSlug()));
  const [registrationSlug, setRegistrationSlug] = useState<string>(getRegistrationSlug);

  // User Authentication State
  const [currentUser, setCurrentUser] = useState<User | null>(AuthService.getCurrentUser());

  // State
  const [events, setEvents] = useState<FestEvent[]>([]);
  const [publicEvents, setPublicEvents] = useState<FestEvent[]>([]);
  const [isEventsLoading, setIsEventsLoading] = useState<boolean>(true);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Intro video & modals
  const [isIntroOpen, setIsIntroOpen] = useState<boolean>(true);
  const [isKineticStageReady, setIsKineticStageReady] = useState<boolean>(false);
  const [detailEvent, setDetailEvent] = useState<FestEvent | null>(null);
  const [registerEvent, setRegisterEvent] = useState<FestEvent | null>(null);
  const [isPassesModalOpen, setIsPassesModalOpen] = useState<boolean>(false);
  const [activePassId, setActivePassId] = useState<string | undefined>(undefined);

  // The 3D stage pulls in Three.js and is decorative. Wait until the intro has
  // finished and the visitor is on the home view so it doesn't compete with
  // the initial route and content for bandwidth or startup time.
  useEffect(() => {
    if (
      isIntroOpen || isAdminView || isSponsorsPageOpen || isPassesPageOpen || isCertificatePageOpen ||
      isAllEventsPageOpen || isPrivacyPageOpen || isTermsPageOpen ||
      isRefundPageOpen || isRegistrationPageOpen || isKineticStageReady
    ) return;

    const timer = window.setTimeout(() => setIsKineticStageReady(true), 0);
    return () => window.clearTimeout(timer);
  }, [
    isIntroOpen,
    isAdminView,
    isSponsorsPageOpen,
    isPassesPageOpen,
    isCertificatePageOpen,
    isAllEventsPageOpen,
    isPrivacyPageOpen,
    isTermsPageOpen,
    isRefundPageOpen,
    isRegistrationPageOpen,
    isKineticStageReady,
  ]);


  const refreshData = async () => {
    setIsEventsLoading(true);
    if (isFirebaseConfigured) {
      // The public site must not request staff-only event/registration lists.
      // Load each public Firebase projection independently so a problem with
      // announcements or departments cannot hide approved public events.
      setEvents([]);
      setPublicEvents([]);
      setRegistrations([]);
      setAnnouncements([]);
      setDepartments([]);

      // The coming-soon page is intentionally independent of event and
      // registration data. Skipping these public reads keeps the Firebase read
      // budget available for staff sign-in on every device.
      if (COMING_SOON_ONLY) {
        setIsEventsLoading(false);
        return;
      }

      const [eventsResult, announcementsResult, departmentsResult] = await Promise.allSettled([
        fetchFirebasePublicEvents(),
        StorageService.fetchAnnouncements(),
        StorageService.fetchDepartments(),
      ]);

      if (eventsResult.status === 'fulfilled') {
        setEvents(eventsResult.value);
        setPublicEvents(eventsResult.value);
      } else {
        console.error('Firebase public events could not be loaded.', eventsResult.reason);
      }
      if (announcementsResult.status === 'fulfilled') setAnnouncements(announcementsResult.value);
      else console.warn('Firebase public announcements could not be loaded.', announcementsResult.reason);
      if (departmentsResult.status === 'fulfilled') setDepartments(departmentsResult.value);
      else console.warn('Firebase public departments could not be loaded.', departmentsResult.reason);
      setIsEventsLoading(false);
      return;
    }

    // The configured build is backend-only: never render an old browser cache
    // as if it were current public/admin data. Offline localStorage mode is
    // retained only for an explicitly unconfigured development build.
    if (isFirebaseConfigured || isSupabaseConfigured()) {
      setEvents([]);
      setPublicEvents([]);
      setRegistrations([]);
      setAnnouncements([]);
    } else {
      const localEvents = StorageService.getEvents();
      setEvents(localEvents);
      setPublicEvents(localEvents);
      setRegistrations(StorageService.getRegistrations());
      setAnnouncements(StorageService.getAnnouncements());
      setDepartments(StorageService.getDepartments());
    }

    // Fetch event data from the selected backend and keep the public event
    // projection separate from staff-only event details.
    try {
      const [liveEvts, liveRegs, liveAnns, liveDepartments] = await Promise.all([
        StorageService.fetchEvents(),
        StorageService.fetchRegistrations(),
        StorageService.fetchAnnouncements(),
        StorageService.fetchDepartments()
      ]);
      setEvents(liveEvts);
      setDepartments(liveDepartments);
      setPublicEvents(liveEvts);
      setRegistrations(liveRegs);
      setAnnouncements(liveAnns);
    } catch (err) {
      console.warn('Background sync warning:', err);
    }
    setIsEventsLoading(false);
  };

  useEffect(() => {
    refreshData();

    // Reactive auth listener
    const handleAuthChange = (e: any) => {
      setCurrentUser(e.detail);
    };
    window.addEventListener('festronix:auth', handleAuthChange);

    // Reactive live data update listeners
    const handleEventsUpdate = (e: any) => setEvents(e.detail);
    const handleRegsUpdate = (e: any) => setRegistrations(e.detail);
    const handleAnnsUpdate = (e: any) => setAnnouncements(e.detail);

    window.addEventListener('festronix:events-updated', handleEventsUpdate);
    window.addEventListener('festronix:regs-updated', handleRegsUpdate);
    window.addEventListener('festronix:announcements-updated', handleAnnsUpdate);

    // Reactive listener for #admin, /admin, and back/forward navigation
    const handleLocationChange = () => {
      setIsAdminView(checkIsAdmin());
      setIsSponsorsPageOpen(checkIsSponsorsPage());
      setIsPassesPageOpen(checkIsPassesPage());
      setIsCertificatePageOpen(checkIsCertificatePage());
      setIsAllEventsPageOpen(checkIsAllEventsPage());
      setIsPrivacyPageOpen(checkIsPrivacyPage());
      setIsTermsPageOpen(checkIsTermsPage());
      setIsRefundPageOpen(checkIsRefundPage());
      const slug = getRegistrationSlug();
      setRegistrationSlug(slug);
      setIsRegistrationPageOpen(Boolean(slug));
    };
    window.addEventListener('hashchange', handleLocationChange);
    window.addEventListener('popstate', handleLocationChange);

    return () => {
      window.removeEventListener('festronix:auth', handleAuthChange);
      window.removeEventListener('festronix:events-updated', handleEventsUpdate);
      window.removeEventListener('festronix:regs-updated', handleRegsUpdate);
      window.removeEventListener('festronix:announcements-updated', handleAnnsUpdate);
      window.removeEventListener('hashchange', handleLocationChange);
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, []);

  useEffect(() => {
    if (!isRegistrationPageOpen || !registrationSlug || registerEvent || events.length === 0) return;
    const cleanSlug = registrationSlug.toLowerCase();
    const event = events.find(item => item.slug.toLowerCase() === cleanSlug || item.id.toLowerCase() === cleanSlug);
    if (event) setRegisterEvent(event);
  }, [events, isRegistrationPageOpen, registrationSlug, registerEvent]);

  const handleOpenAdmin = () => {
    window.location.hash = '#admin';
    setIsAdminView(true);
  };

  const handleOpenSponsorsPage = () => {
    window.location.hash = '#sponsors';
    setIsSponsorsPageOpen(true);
  };

  const navigateHome = () => {
    window.history.pushState(null, '', '/');
    window.location.hash = '';
    setIsPassesPageOpen(false);
    setIsCertificatePageOpen(false);
    setIsAllEventsPageOpen(false);
    setIsRegistrationPageOpen(false);
    setIsPrivacyPageOpen(false);
    setIsTermsPageOpen(false);
    setIsRefundPageOpen(false);
    setRegistrationSlug('');
    setRegisterEvent(null);
    setIsPassesModalOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenPrivacyPage = () => {
    window.history.pushState(null, '', '/privacy');
    window.location.hash = '';
    setIsPrivacyPageOpen(true);
    setIsTermsPageOpen(false);
    setIsRefundPageOpen(false);
    setIsAllEventsPageOpen(false);
    setIsSponsorsPageOpen(false);
    setIsPassesPageOpen(false);
    setIsRegistrationPageOpen(false);
    setIsAdminView(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenTermsPage = () => {
    window.history.pushState(null, '', '/terms');
    window.location.hash = '';
    setIsTermsPageOpen(true);
    setIsPrivacyPageOpen(false);
    setIsRefundPageOpen(false);
    setIsAllEventsPageOpen(false);
    setIsSponsorsPageOpen(false);
    setIsPassesPageOpen(false);
    setIsRegistrationPageOpen(false);
    setIsAdminView(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenRefundPage = () => {
    window.history.pushState(null, '', '/refund');
    window.location.hash = '';
    setIsRefundPageOpen(true);
    setIsPrivacyPageOpen(false);
    setIsTermsPageOpen(false);
    setIsAllEventsPageOpen(false);
    setIsSponsorsPageOpen(false);
    setIsPassesPageOpen(false);
    setIsRegistrationPageOpen(false);
    setIsAdminView(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleBackFromLegalPage = () => {
    window.history.pushState(null, '', '/');
    window.location.hash = '';
    setIsPrivacyPageOpen(false);
    setIsTermsPageOpen(false);
    setIsRefundPageOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenAllEventsPage = () => {
    window.history.pushState(null, '', '/events');
    window.location.hash = '';
    setIsAllEventsPageOpen(true);
    setIsSponsorsPageOpen(false);
    setIsPassesPageOpen(false);
    setIsRegistrationPageOpen(false);
    setIsAdminView(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleBackFromAllEventsPage = () => {
    if (window.location.pathname.toLowerCase().startsWith('/events')) {
      window.history.pushState(null, '', '/');
    }
    window.location.hash = '';
    setIsAllEventsPageOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenPassesPage = (passId?: string) => {
    const suffix = passId ? `?registration=${encodeURIComponent(passId)}` : '';
    window.history.pushState(null, '', `/passes${suffix}`);
    setActivePassId(passId);
    setIsPassesPageOpen(true);
    setIsAllEventsPageOpen(false);
    setIsRegistrationPageOpen(false);
    setIsPassesModalOpen(false);
  };

  const handleBackFromSponsorsPage = () => {
    if (
      window.location.pathname.toLowerCase().startsWith('/sponsors') ||
      window.location.pathname.toLowerCase().startsWith('/partners')
    ) {
      window.history.pushState(null, '', '/');
    }
    window.location.hash = '';
    setIsSponsorsPageOpen(false);
    refreshData();
  };

  const handleBackFromAdmin = () => {
    if (window.location.pathname.toLowerCase().startsWith('/admin')) {
      window.history.pushState(null, '', '/');
    }
    window.location.hash = '';
    setIsAdminView(false);
    refreshData();
  };

  const handleRegistrationSuccess = (newReg: Registration) => {
    cachePassesOnDevice([newReg]);
    setRegisterEvent(null);
    refreshData();
    // Make Razorpay/KPI totals refresh immediately in any open staff dashboard.
    window.dispatchEvent(new CustomEvent('festronix:payments-updated'));
    handleOpenPassesPage(newReg.id);
  };

  // Navigation handlers
  const handleNavigateExplore = () => {
    const el = document.getElementById('events');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const handleNavigateHyped = () => {
    const el = document.getElementById('hyped-events');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const handleStartEventRegistration = (evt: FestEvent) => {
    // Checkout uses the event from the Firebase catalog; the trusted Firebase
    // payment/registration backend revalidates price, status, and capacity.
    const registrationEvent = events.find(event => event.id === evt.id || event.slug === evt.slug) ?? evt;
    setDetailEvent(null);
    window.history.pushState(null, '', `/register/${encodeURIComponent(registrationEvent.slug || registrationEvent.id)}`);
    setRegistrationSlug(registrationEvent.slug || registrationEvent.id);
    setIsRegistrationPageOpen(true);
    setRegisterEvent(registrationEvent);
  };

  const activePassLookup = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('registration') || activePassId
    : activePassId;

  // Render Legal Pages (/privacy, /terms, /refund)
  if (isPrivacyPageOpen) {
    return (
      <Suspense fallback={null}>
        <PrivacyPolicyPage
          onBackToHome={handleBackFromLegalPage}
          onNavigateToTerms={handleOpenTermsPage}
          onNavigateToRefund={handleOpenRefundPage}
        />
      </Suspense>
    );
  }

  if (isTermsPageOpen) {
    return (
      <Suspense fallback={null}>
        <TermsAndConditionsPage
          onBackToHome={handleBackFromLegalPage}
          onNavigateToPrivacy={handleOpenPrivacyPage}
          onNavigateToRefund={handleOpenRefundPage}
        />
      </Suspense>
    );
  }

  if (isRefundPageOpen) {
    return (
      <Suspense fallback={null}>
        <RefundPolicyPage
          onBackToHome={handleBackFromLegalPage}
          onNavigateToPrivacy={handleOpenPrivacyPage}
          onNavigateToTerms={handleOpenTermsPage}
        />
      </Suspense>
    );
  }

  // Render Public Sponsors Page if in #sponsors or #partners view
  if (isSponsorsPageOpen) {
    return (
      <Suspense fallback={null}>
        <PublicSponsorsPage
          onBackToHome={handleBackFromSponsorsPage}
          onExploreEvents={handleOpenAllEventsPage}
          onRegisterNow={handleOpenAllEventsPage}
        />
      </Suspense>
    );
  }

  if (!COMING_SOON_ONLY && isAllEventsPageOpen && !isRegistrationPageOpen && !isPassesPageOpen && !isAdminView) {
    return (
      <Suspense fallback={null}>
        <AllEventsPage
          events={publicEvents}
          departments={departments}
          isLoading={isEventsLoading}
          passesCount={registrations.length}
          onBackToHome={handleBackFromAllEventsPage}
          onSelectEvent={evt => setDetailEvent(evt)}
          onRegisterEvent={handleStartEventRegistration}
          onOpenPasses={() => handleOpenPassesPage()}
          onOpenAdmin={handleOpenAdmin}
          onOpenSponsors={handleOpenSponsorsPage}
        />

        {detailEvent && (
          <EventDetailModal
            event={detailEvent}
            onClose={() => setDetailEvent(null)}
            onRegister={handleStartEventRegistration}
          />
        )}
      </Suspense>
    );
  }

  if (isPassesPageOpen) {
    return (
      <Suspense fallback={null}>
        <DigitalPassModal
          registrations={registrations}
          events={events}
          currentUser={currentUser}
          activePassId={activePassLookup}
          pageMode
          onClose={navigateHome}
          onBrowseEvents={handleOpenAllEventsPage}
        />
      </Suspense>
    );
  }

  if (isCertificatePageOpen) {
    return (
      <Suspense fallback={null}>
        <CertificatePage onBack={navigateHome} />
      </Suspense>
    );
  }

  if (!COMING_SOON_ONLY && isRegistrationPageOpen) {
    return registerEvent ? (
      <Suspense fallback={null}>
        <RegistrationModal
          event={registerEvent}
          currentUser={currentUser}
          pageMode
          onClose={navigateHome}
          onSuccess={handleRegistrationSuccess}
        />
      </Suspense>
    ) : (
      <div className="registration-page-shell registration-page-loading">
        <div>
          <span className="pass-page-kicker"><span className="live-dot" /> LOADING LIVE EVENT</span>
          <h1>Preparing registration desk…</h1>
          <p>Loading the current event details from the backend.</p>
        </div>
      </div>
    );
  }

  // Render Admin Console if in #admin view
  if (isAdminView) {
    return (
      <Suspense fallback={null}>
        <AdminPortal onBackToFest={handleBackFromAdmin} />
      </Suspense>
    );
  }

  if (COMING_SOON_ONLY) {
    return (
      <>
        <FullscreenIntro isOpen={isIntroOpen} onFinish={() => setIsIntroOpen(false)} />
        <ComingSoonPage />
      </>
    );
  }

  // Keep the public home route to the registration-closed announcement only.
  // Dedicated admin, coordinator, pass, event, and legal routes are handled above.
  if (PUBLIC_REGISTRATIONS_CLOSED) return <RegistrationClosedHero />;

  return (
    <ScrollAnimationsProvider enableSmoothScroll={!isIntroOpen}>
      <div className="public-site-shell" style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Background Continuous Scroll-Driven 3D Kinetic Stage */}
      {isKineticStageReady && (
        <Suspense fallback={null}>
          <KineticStage3D />
        </Suspense>
      )}
      {/* Subtle ambient depth */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 0,
          background: 'radial-gradient(ellipse 70% 35% at 50% 0%, rgba(30, 58, 138, 0.16) 0%, transparent 80%)'
        }}
      />

      {/* FULLSCREEN INTRO VIDEO: Edge-to-edge with no headings, borders, or frames */}
      <FullscreenIntro
        isOpen={isIntroOpen}
        onFinish={() => setIsIntroOpen(false)}
      />

      {/* Top Margin Obsidian Bar: Ensures 100% solid obsidian background above the floating navbar */}
      <div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '14px',
          backgroundColor: '#080C16',
          zIndex: 49,
          pointerEvents: 'none'
        }}
      />

      {!isIntroOpen && <PaymentRecoveryTicker />}

      {/* Floating Modern Navbar */}
      <Navbar
        onOpenIntro={() => setIsIntroOpen(true)}
        onOpenPasses={() => handleOpenPassesPage()}
        announcements={announcements}
        passesCount={registrations.length}
        onNavigateExplore={handleNavigateExplore}
        onNavigateHyped={handleNavigateHyped}
        onOpenAdmin={handleOpenAdmin}
        onOpenSponsors={handleOpenSponsorsPage}
        onOpenAllEvents={handleOpenAllEventsPage}
      />

      {/* Main Experience View */}
      <main className="public-main" style={{ flex: 1, position: 'relative', zIndex: 10 }}>
        {/* HERO SECTION: Cinematic Introduction */}
        <HeroSection
          onExploreEvents={handleOpenAllEventsPage}
          onViewAllEvents={handleOpenAllEventsPage}
          onOpenIntro={() => setIsIntroOpen(true)}
          onRegisterNow={handleOpenAllEventsPage}
        />

        {/* ABOUT FESTRONIX: Scroll-Driven Transformation */}
        <AboutSection />

        {/* UNIFIED EVENTS GLIMPSE: Popular, Day 1, Day 2 Infinite Marquees */}
        <EventsGlimpseSection
          events={publicEvents}
          onSelectEvent={evt => setDetailEvent(evt)}
          onRegisterEvent={handleStartEventRegistration}
          onViewAllEvents={handleOpenAllEventsPage}
        />

        {/* Engineering Departments Overview */}
        <DepartmentsSection departments={departments} />

        {/* Closing Registration CTA: Final Cinematic Moment */}
        <RegistrationCtaSection
          onExploreEvents={handleOpenAllEventsPage}
        />
      </main>

      {/* Footer */}
      <Footer
        onOpenAdmin={handleOpenAdmin}
        onOpenSponsors={handleOpenSponsorsPage}
        onOpenPrivacy={handleOpenPrivacyPage}
        onOpenTerms={handleOpenTermsPage}
        onOpenRefund={handleOpenRefundPage}
      />

      {/* User Modals */}
      {detailEvent && (
        <Suspense fallback={null}>
          <EventDetailModal
            event={detailEvent}
            onClose={() => setDetailEvent(null)}
            onRegister={handleStartEventRegistration}
          />
        </Suspense>
      )}

      {registerEvent && (
        <Suspense fallback={null}>
          <RegistrationModal
            event={registerEvent}
            currentUser={currentUser}
            onClose={() => setRegisterEvent(null)}
            onSuccess={handleRegistrationSuccess}
          />
        </Suspense>
      )}

      {isPassesModalOpen && (
        <Suspense fallback={null}>
          <DigitalPassModal
            registrations={registrations}
            events={events}
            currentUser={currentUser}
            activePassId={activePassId}
            onClose={() => {
              setIsPassesModalOpen(false);
              setActivePassId(undefined);
            }}
            onBrowseEvents={handleNavigateExplore}
          />
        </Suspense>
      )}
      </div>
    </ScrollAnimationsProvider>
  );
};

export default App;

