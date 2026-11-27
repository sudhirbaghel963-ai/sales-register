import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CalmTopBar } from './components/layout/CalmTopBar';
import { CalmSidebar } from './components/layout/CalmSidebar';
import { CalmBottomNav } from './components/layout/CalmBottomNav';
import { Dashboard } from './components/dashboard/Dashboard';
import { LoginScreen } from './components/auth/LoginScreen';
import { NewBillPOS } from './components/billing/NewBillPOS';
import { SalesRegister } from './components/register/SalesRegister';
import { CustomersDirectoryScreen } from './components/customers/CustomersDirectoryScreen';
import { UdhaarKhataScreen } from './components/khata/UdhaarKhataScreen';
import { CollectionsHistoryScreen } from './components/collections/CollectionsHistoryScreen';
import { ProductsScreen } from './components/products/ProductsScreen';
import { ShopSettingsScreen } from './components/settings/ShopSettingsScreen';
import { UserManagementScreen } from './components/users/UserManagementScreen';
import { AnalyticsScreen } from './components/analytics/AnalyticsScreen';
import { ReportsScreen } from './components/reports/ReportsScreen';
import { PWAInstallBanner } from './components/pwa/PWAInstallBanner';
import { OfflineWarningBanner } from './components/pwa/OfflineWarningBanner';

function MainApp() {
  const { user, profile, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Keyboard shortcut listener: F2 for New Bill
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setCurrentTab('pos');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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
    return <LoginScreen />;
  }

  const handleNewBillClick = () => {
    setCurrentTab('pos');
  };

  const handleBillCreated = (_billNumber: string) => {
    // Refresh dashboard data trigger
    setRefreshTrigger((prev) => prev + 1);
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
          <CalmSidebar currentTab={currentTab} onTabChange={setCurrentTab} />
        </div>

        <main className="flex-1 p-2.5 sm:p-5 lg:p-6 max-w-7xl w-full mx-auto pb-24 lg:pb-8 overflow-x-hidden">
          {currentTab === 'dashboard' ? (
            <Dashboard key={refreshTrigger} onNewBillClick={handleNewBillClick} />
          ) : currentTab === 'pos' ? (
            <NewBillPOS
              onBillCreated={handleBillCreated}
              onCancel={() => setCurrentTab('dashboard')}
            />
          ) : currentTab === 'register' ? (
            <SalesRegister onNewBillClick={handleNewBillClick} />
          ) : currentTab === 'customers' ? (
            <CustomersDirectoryScreen />
          ) : currentTab === 'khata' ? (
            <UdhaarKhataScreen />
          ) : currentTab === 'collections' ? (
            <CollectionsHistoryScreen />
          ) : currentTab === 'products' ? (
            <ProductsScreen />
          ) : currentTab === 'analytics' ? (
            <AnalyticsScreen />
          ) : currentTab === 'reports' ? (
            <ReportsScreen />
          ) : currentTab === 'settings' ? (
            <ShopSettingsScreen />
          ) : currentTab === 'users' ? (
            <UserManagementScreen />
          ) : (
            <div className="bg-white border border-border rounded-xl p-10 text-center space-y-2 shadow-sm">
              <span className="material-symbols-outlined text-3xl text-text-muted">construction</span>
              <h2 className="text-base font-bold text-text-primary capitalize">
                {currentTab.replace('_', ' ')} View
              </h2>
              <p className="text-xs text-text-muted max-w-sm mx-auto">
                This section connects directly to your Sales Register database.
              </p>
              <button
                onClick={() => setCurrentTab('dashboard')}
                className="mt-1 px-3 py-1.5 text-xs font-semibold text-text-primary bg-light-background hover:bg-zinc-200 border border-border rounded-lg transition"
              >
                ← Back to Overview
              </button>
            </div>
          )}
        </main>
      </div>

      {/* 4. Mobile Navigation Bottom Bar */}
      <div className="print:hidden">
        <CalmBottomNav
          currentTab={currentTab}
          onTabChange={setCurrentTab}
          onNewBillClick={handleNewBillClick}
        />
      </div>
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
