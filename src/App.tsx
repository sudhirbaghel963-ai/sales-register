import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CalmTopBar } from './components/layout/CalmTopBar';
import { CalmSidebar } from './components/layout/CalmSidebar';
import { CalmBottomNav } from './components/layout/CalmBottomNav';
import { PWAInstallBanner } from './components/pwa/PWAInstallBanner';
import { OfflineWarningBanner } from './components/pwa/OfflineWarningBanner';
import { StartupIntro } from './components/common/StartupIntro';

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
const SalesOperatorTodaySales = lazy(() =>
  import('./components/register/SalesOperatorTodaySales').then((m) => ({
    default: m.SalesOperatorTodaySales,
  }))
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
  'operator_sales',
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

const OPERATOR_ALLOWED_TABS = new Set(['pos', 'operator_sales']);

function MainApp() {
  const { user, profile, loading, isSalesOperator, hasFullAccess } = useAuth();
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(['dashboard']));

  const switchTab = useCallback(
    (tab: string) => {
      const targetTab =
        isSalesOperator && !OPERATOR_ALLOWED_TABS.has(tab) ? 'operator_sales' : tab;
      setCurrentTab(targetTab);
      setVisitedTabs((prev) => {
        if (prev.has(targetTab)) return prev;
        const next = new Set(prev);
        next.add(targetTab);
        return next;
      });
    },
    [isSalesOperator]
  );

  // Enforce strict simplified route isolation whenever a Sales Operator logs in or switches accounts
  useEffect(() => {
    if (!profile?.is_active) return;

    if (isSalesOperator) {
      setCurrentTab((prev) => (OPERATOR_ALLOWED_TABS.has(prev) ? prev : 'pos'));
      setVisitedTabs((prev) => {
        const filtered = new Set<string>();
        prev.forEach((t) => {
          if (OPERATOR_ALLOWED_TABS.has(t)) filtered.add(t);
        });
        if (filtered.size === 0) filtered.add('pos');
        return filtered;
      });
    } else if (!KNOWN_TABS.has(currentTab) || currentTab === 'operator_sales') {
      switchTab('dashboard');
    }
  }, [profile?.id, profile?.role, profile?.is_active, isSalesOperator, currentTab, switchTab]);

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

  // Idle-prefetch common route chunks after authenticated Dashboard renders (only for full-access staff)
  useEffect(() => {
    if (!user || !profile?.is_active) return;

    const prefetchChunks = () => {
      if (isSalesOperator) {
        import('./components/billing/NewBillPOS');
        import('./components/register/SalesOperatorTodaySales');
        return;
      }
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
  }, [user, profile?.is_active, isSalesOperator]);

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
            {visitedTabs.has('pos') && (
              <div className={currentTab === 'pos' ? '' : 'hidden'}>
                <NewBillPOS
                  isActive={currentTab === 'pos'}
                  onBillCreated={handleBillCreated}
                  onCancel={() => switchTab(isSalesOperator ? 'operator_sales' : 'dashboard')}
                />
              </div>
            )}

            {isSalesOperator && visitedTabs.has('operator_sales') && (
              <div className={currentTab === 'operator_sales' ? '' : 'hidden'}>
                <SalesOperatorTodaySales
                  isActive={currentTab === 'operator_sales'}
                  onNewBillClick={handleNewBillClick}
                />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('dashboard') && (
              <div className={currentTab === 'dashboard' ? '' : 'hidden'}>
                <Dashboard
                  isActive={currentTab === 'dashboard'}
                  onNewBillClick={handleNewBillClick}
                />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('register') && (
              <div className={currentTab === 'register' ? '' : 'hidden'}>
                <SalesRegister
                  isActive={currentTab === 'register'}
                  onNewBillClick={handleNewBillClick}
                />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('customers') && (
              <div className={currentTab === 'customers' ? '' : 'hidden'}>
                <CustomersDirectoryScreen isActive={currentTab === 'customers'} />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('khata') && (
              <div className={currentTab === 'khata' ? '' : 'hidden'}>
                <UdhaarKhataScreen isActive={currentTab === 'khata'} />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('collections') && (
              <div className={currentTab === 'collections' ? '' : 'hidden'}>
                <CollectionsHistoryScreen isActive={currentTab === 'collections'} />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('products') && (
              <div className={currentTab === 'products' ? '' : 'hidden'}>
                <ProductsScreen isActive={currentTab === 'products'} />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('analytics') && (
              <div className={currentTab === 'analytics' ? '' : 'hidden'}>
                <AnalyticsScreen isActive={currentTab === 'analytics'} />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('reports') && (
              <div className={currentTab === 'reports' ? '' : 'hidden'}>
                <ReportsScreen isActive={currentTab === 'reports'} />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('settings') && (
              <div className={currentTab === 'settings' ? '' : 'hidden'}>
                <ShopSettingsScreen />
              </div>
            )}

            {hasFullAccess && visitedTabs.has('users') && (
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
                  onClick={() => switchTab(isSalesOperator ? 'operator_sales' : 'dashboard')}
                  className="mt-1 px-3 py-1.5 text-xs font-semibold text-text-primary bg-light-background hover:bg-zinc-200 border border-border rounded-lg transition"
                >
                  ← Back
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

      {/* 5. Lazy-loaded Apex AI Assistant (Admin & Partner Only — Blocked for Sales Operator) */}
      {hasFullAccess && (
        <Suspense fallback={null}>
          <AIAssistantWidget key={user.id} />
        </Suspense>
      )}
    </div>
  );
}

export function App() {
  return (
    <>
      <StartupIntro />
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </>
  );
}

export default App;
