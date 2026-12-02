import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CalmTopBar } from './components/layout/CalmTopBar';
import { CalmSidebar } from './components/layout/CalmSidebar';
import { CalmBottomNav } from './components/layout/CalmBottomNav';
import { PWAInstallBanner } from './components/pwa/PWAInstallBanner';
import { OfflineWarningBanner } from './components/pwa/OfflineWarningBanner';

// Lazy-loaded pages for fast initial FCP/LCP and route-level code splitting
const LoginScreen = lazy(() =>
  import('./components/auth/LoginScreen').then((m) => ({ default: m.LoginScreen }))
);
const Dashboard = lazy(() =>
  import('./components/dashboard/Dashboard').then((m) => ({ default: m.Dashboard }))
);
const NewBillPOS = lazy(() =>
  import('./components/billing/NewBillPOS').then((m) => ({ default: m.NewBillPOS }))
);
const SalesRegister = lazy(() =>
  import('./components/register/SalesRegister').then((m) => ({ default: m.SalesRegister }))
);
const CustomersDirectoryScreen = lazy(() =>
  import('./components/customers/CustomersDirectoryScreen').then((m) => ({
    default: m.CustomersDirectoryScreen,
  }))
);
const UdhaarKhataScreen = lazy(() =>
  import('./components/khata/UdhaarKhataScreen').then((m) => ({ default: m.UdhaarKhataScreen }))
);
const CollectionsHistoryScreen = lazy(() =>
  import('./components/collections/CollectionsHistoryScreen').then((m) => ({
    default: m.CollectionsHistoryScreen,
  }))
);
const ProductsScreen = lazy(() =>
  import('./components/products/ProductsScreen').then((m) => ({ default: m.ProductsScreen }))
);
const ShopSettingsScreen = lazy(() =>
  import('./components/settings/ShopSettingsScreen').then((m) => ({
    default: m.ShopSettingsScreen,
  }))
);
const UserManagementScreen = lazy(() =>
  import('./components/users/UserManagementScreen').then((m) => ({
    default: m.UserManagementScreen,
  }))
);
const AnalyticsScreen = lazy(() =>
  import('./components/analytics/AnalyticsScreen').then((m) => ({ default: m.AnalyticsScreen }))
);
const ReportsScreen = lazy(() =>
  import('./components/reports/ReportsScreen').then((m) => ({ default: m.ReportsScreen }))
);
const AIAssistantWidget = lazy(() =>
  import('./components/ai/AIAssistantWidget').then((m) => ({ default: m.AIAssistantWidget }))
);

const PageSkeleton = () => (
  <div className="space-y-4 animate-pulse">
    <div className="h-12 bg-cm-surface border border-cm-border rounded-cm-card" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div className="h-24 bg-cm-surface border border-cm-border rounded-cm-card" />
      <div className="h-24 bg-cm-surface border border-cm-border rounded-cm-card" />
      <div className="h-24 bg-cm-surface border border-cm-border rounded-cm-card" />
      <div className="h-24 bg-cm-surface border border-cm-border rounded-cm-card" />
    </div>
    <div className="h-64 bg-cm-surface border border-cm-border rounded-cm-card" />
  </div>
);

const KNOWN_TABS = new Set([
  'dashboard',
  'pos',
  'register',
  'customers',
  'khata',
  'collections',
  'products',
  'analytics',
  'reports',
  'settings',
  'users',
]);

function MainApp() {
  const { user, profile, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(['dashboard']));

  const switchTab = useCallback((tab: string) => {
    setCurrentTab(tab);
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  }, []);

  const handleNewBillClick = useCallback(() => {
    switchTab('pos');
  }, [switchTab]);

  // Keyboard shortcut listener: F2 for New Bill
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        switchTab('pos');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [switchTab]);

  // Idle-prefetch common route chunks after authenticated Dashboard renders
  useEffect(() => {
    if (!user || !profile?.is_active) return;

    const prefetchChunks = () => {
      import('./components/billing/NewBillPOS');
      import('./components/register/SalesRegister');
      import('./components/customers/CustomersDirectoryScreen');
      import('./components/khata/UdhaarKhataScreen');
      import('./components/products/ProductsScreen');
      import('./components/settings/ShopSettingsScreen');
    };

    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(prefetchChunks, { timeout: 2500 });
      return () => {
        if (typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(idleId);
      };
    }

    const timer = setTimeout(prefetchChunks, 1200);
    return () => clearTimeout(timer);
  }, [user, profile?.is_active]);

  if (loading) {
    return (
      <div className="min-h-screen bg-cm-canvas flex items-center justify-center">
        <div className="flex flex-col items-center gap-2">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
          <span className="text-xs text-text-muted">Loading POS workspace...</span>
        </div>
      </div>
    );
  }

  if (!user || !profile || !profile.is_active) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-cm-canvas flex items-center justify-center">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <LoginScreen />
      </Suspense>
    );
  }

  const handleBillCreated = (_billNumber: string) => {
    // Cache invalidation & realtime sync update Dashboard seamlessly without remounting
  };

  return (
    <div className="min-h-screen bg-light-background flex flex-col text-text-primary">
      {/* 1. Offline & PWA Notification Bars */}
      <OfflineWarningBanner />
      <PWAInstallBanner />

      {/* 2. Top Header */}
      <div className="print:hidden">
        <CalmTopBar onNewBillClick={handleNewBillClick} />
      </div>

      {/* 3. Main Content Surface */}
      <div className="flex-1 flex min-w-0">
        <div className="print:hidden">
          <CalmSidebar currentTab={currentTab} onTabChange={switchTab} />
        </div>

        <main className="flex-1 p-2.5 sm:p-5 lg:p-6 max-w-7xl w-full mx-auto pb-24 lg:pb-8 overflow-x-hidden">
          <Suspense fallback={<PageSkeleton />}>
            {visitedTabs.has('dashboard') && (
              <div className={currentTab === 'dashboard' ? '' : 'hidden'}>
                <Dashboard
                  isActive={currentTab === 'dashboard'}
                  onNewBillClick={handleNewBillClick}
                />
              </div>
            )}

            {visitedTabs.has('pos') && (
              <div className={currentTab === 'pos' ? '' : 'hidden'}>
                <NewBillPOS
                  isActive={currentTab === 'pos'}
                  onBillCreated={handleBillCreated}
                  onCancel={() => switchTab('dashboard')}
                />
              </div>
            )}

            {visitedTabs.has('register') && (
              <div className={currentTab === 'register' ? '' : 'hidden'}>
                <SalesRegister
                  isActive={currentTab === 'register'}
                  onNewBillClick={handleNewBillClick}
                />
              </div>
            )}

            {visitedTabs.has('customers') && (
              <div className={currentTab === 'customers' ? '' : 'hidden'}>
                <CustomersDirectoryScreen isActive={currentTab === 'customers'} />
              </div>
            )}

            {visitedTabs.has('khata') && (
              <div className={currentTab === 'khata' ? '' : 'hidden'}>
                <UdhaarKhataScreen isActive={currentTab === 'khata'} />
              </div>
            )}

            {visitedTabs.has('collections') && (
              <div className={currentTab === 'collections' ? '' : 'hidden'}>
                <CollectionsHistoryScreen isActive={currentTab === 'collections'} />
              </div>
            )}

            {visitedTabs.has('products') && (
              <div className={currentTab === 'products' ? '' : 'hidden'}>
                <ProductsScreen isActive={currentTab === 'products'} />
              </div>
            )}

            {visitedTabs.has('analytics') && (
              <div className={currentTab === 'analytics' ? '' : 'hidden'}>
                <AnalyticsScreen isActive={currentTab === 'analytics'} />
              </div>
            )}

            {visitedTabs.has('reports') && (
              <div className={currentTab === 'reports' ? '' : 'hidden'}>
                <ReportsScreen isActive={currentTab === 'reports'} />
              </div>
            )}

            {visitedTabs.has('settings') && (
              <div className={currentTab === 'settings' ? '' : 'hidden'}>
                <ShopSettingsScreen />
              </div>
            )}

            {visitedTabs.has('users') && (
              <div className={currentTab === 'users' ? '' : 'hidden'}>
                <UserManagementScreen />
              </div>
            )}

            {!KNOWN_TABS.has(currentTab) && (
              <div className="bg-white border border-border rounded-xl p-10 text-center space-y-2 shadow-sm">
                <span className="material-symbols-outlined text-3xl text-text-muted">construction</span>
                <h2 className="text-base font-bold text-text-primary capitalize">
                  {currentTab.replace('_', ' ')} View
                </h2>
                <p className="text-xs text-text-muted max-w-sm mx-auto">
                  This section connects directly to your Sales Register database.
                </p>
                <button
                  onClick={() => switchTab('dashboard')}
                  className="mt-1 px-3 py-1.5 text-xs font-semibold text-text-primary bg-light-background hover:bg-zinc-200 border border-border rounded-lg transition"
                >
                  ← Back to Overview
                </button>
              </div>
            )}
          </Suspense>
        </main>
      </div>

      {/* 4. Mobile Navigation Bottom Bar */}
      <div className="print:hidden">
        <CalmBottomNav
          currentTab={currentTab}
          onTabChange={switchTab}
          onNewBillClick={handleNewBillClick}
        />
      </div>

      {/* 5. Lazy-loaded Apex AI Assistant (Authenticated Staff Only) */}
      <Suspense fallback={null}>
        <AIAssistantWidget key={user.id} />
      </Suspense>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}

export default App;
