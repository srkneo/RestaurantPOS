import React from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { I18nProvider, LanguageSwitch, useT } from './i18n/I18nContext';
import { ToastProvider } from './ui/ToastContext';
import RequireRole from './components/RequireRole';
import RequireCapability from './components/RequireCapability';
import { CapabilityProvider } from './CapabilityContext';
import { isTvApp } from './ui/tvApp';
import POSMenu from './components/POSMenu';
import KitchenDisplay from './components/KitchenDisplay';
import TokenDisplay from './components/TokenDisplay';
import OrderHistory from './components/OrderHistory';
import Login from './components/Login';
import StaffPage from './admin/StaffPage';
import MenuPage from './admin/MenuPage';
import MenuScanPage from './admin/MenuScanPage';
import TablesPage from './admin/TablesPage';
import QrSheetPage from './admin/QrSheetPage';
import GuestOrderPage from './components/GuestOrderPage';
import FeedbackPage from './components/FeedbackPage';
import StorePage from './admin/StorePage';
import SetupPage from './admin/SetupPage';
import SettingsPage from './admin/SettingsPage';
import BillingSettingsPage from './admin/BillingSettingsPage';
import SubscriptionPage from './admin/SubscriptionPage';
import PlatformPage from './admin/PlatformPage';
import StoreBrand from './ui/StoreBrand';
import { PrintBillPage, PrintKotPage, PrintDayPage, PrintCreditNotePage, PrintTestPage } from './print/PrintPages';
import PublicBillPage from './print/PublicBillPage';
import PrinterSettingsPage from './print/PrinterSettingsPage';
import DayClosePage from './components/DayClosePage';
import DayReportPage from './admin/DayReportPage';
import ReportsPage from './admin/ReportsPage';
import AnalysisPage from './admin/AnalysisPage';
import FeedbackListPage from './admin/FeedbackListPage';
import ActivityLogPage, { PlatformActivityLogPage } from './admin/ActivityLogPage';
import ExpensesPage from './components/ExpensesPage';
import StockPage from './components/StockPage';
import StockReportPage from './components/StockReportPage';
import ReservationsPage from './components/ReservationsPage';
import CustomersPage from './components/CustomersPage';
import NavGroup from './ui/NavGroup';
import Icon from './ui/Icon';
import OfflineBanner from './offline/OfflineBanner';
import LicenceBanner from './licence/LicenceBanner';
import BackupBanner from './licence/BackupBanner';
import LicencePage from './admin/LicencePage';
import RequireLicence from './licence/RequireLicence';
import useLicenceRequired from './licence/useLicenceRequired';
import { adminMenuItems } from './ui/adminMenu';
import ShopLicencesPage from './admin/ShopLicencesPage';
import PlatformSupportPage from './admin/PlatformSupportPage';
import PlatformDiagnosticsPage from './admin/PlatformDiagnosticsPage';
import AboutPage from './about/AboutPage';
import SecurityPage from './admin/SecurityPage';
import HelpPage from './about/HelpPage';
import AppFooter from './about/AppFooter';
import ServerWatch from './about/ServerWatch';
import ResetPasswordPage from './components/ResetPasswordPage';
import SupportDayLoginPage from './components/SupportDayLoginPage';
import PairScreen from './components/PairScreen';
import SignupPage from './components/SignupPage';
import LegalPage from './components/LegalPage';
import PricingPage from './components/PricingPage';
import FrontPage from './components/FrontPage';
import SubscriptionBanner from './licence/SubscriptionBanner';
import SupportBanner from './ui/SupportBanner';
import ErrorBoundary from './ui/ErrorBoundary';
import GlobalKeys from './components/GlobalKeys';

const POS_ROLES = ['cashier', 'manager', 'admin'];
// Captain mode: waiters use only the POS screen (take orders, add rounds), never billing.
const CAPTAIN_ROLES = [...POS_ROLES, 'waiter'];
const KITCHEN_ROLES = ['kitchen', 'manager', 'admin'];
const ADMIN_ROLES = ['admin'];
const MENU_ROLES = ['admin', 'manager'];
const STOCK_ROLES = ['admin', 'manager', 'cashier', 'kitchen'];
const PLATFORM_ROLES = ['platform'];
const ROLE_ORDER = ['platform', 'admin', 'manager', 'cashier', 'waiter', 'kitchen'];

export function HomeRedirect() {
  const { user, loading } = useAuth();
  const licenceRequired = useLicenceRequired();
  if (loading) return null;
  if (user) {
    if (user.roles.includes('platform')) return <Navigate to="/platform" replace />;
    const kitchenOnly = user.roles.length === 1 && user.roles[0] === 'kitchen';
    return <Navigate to={kitchenOnly ? '/kitchen' : '/pos'} replace />;
  }
  // KDS3: the AllInOne POS app on an Android TV opens the kitchen screen pairing code when nobody is signed in.
  if (isTvApp()) return <Navigate to="/pair" replace />;
  if (licenceRequired === null) return null;
  if (licenceRequired) return <Navigate to="/login" replace />;
  return <FrontPage />;
}

function AppHeader() {
  const { user, logout } = useAuth();
  const t = useT();
  // FIX11: Licence is in the Admin menu only on a shop PC (the hook runs before the early return below).
  const licenceRequired = useLicenceRequired();
  if (!user) return null;
  const can = (roles) => roles.some((r) => user.roles.includes(r));
  const mainRole = ROLE_ORDER.find((r) => user.roles.includes(r));
  return (
    <>
    <header className="pos-header">
      <StoreBrand />
      <nav className="pos-nav" aria-label="Main">
        {can(CAPTAIN_ROLES) && <NavLink to="/pos"><Icon name="cash-register" className="me-1" />{t('nav.pos')}</NavLink>}
        {/* Grouped so the menu fits on one line; a group with a single page for this user shows as a plain link. */}
        <NavGroup label={t('nav.group.orders')} icon="receipt" items={[
          can(POS_ROLES) && { to: '/orders', label: t('nav.orders') },
          can(CAPTAIN_ROLES) && { to: '/reservations', label: t('nav.reservations') },
          can(POS_ROLES) && { to: '/customers', label: t('nav.customers') },
          can(POS_ROLES) && { to: '/day-close', label: t('nav.dayClose') },
          can(POS_ROLES) && { to: '/expenses', label: t('nav.expenses') },
          can(POS_ROLES) && { to: '/printer', label: t('printer.nav') },
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.kitchen')} icon="utensils" items={[
          can(KITCHEN_ROLES) && { to: '/kitchen', label: t('nav.kitchen') },
          can(KITCHEN_ROLES) && { to: '/tokens', label: t('nav.tokens') },
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.menu')} icon="book-open" items={[
          can(MENU_ROLES) && { to: '/admin/menu', label: t('nav.menu') },
          can(STOCK_ROLES) && { to: '/stock', label: t('nav.stock') },
          can(MENU_ROLES) && { to: '/admin/tables', label: t('nav.tables') },
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.reports')} icon="chart-line" items={[
          can(MENU_ROLES) && { to: '/reports/day', label: t('nav.dayReport') },
          can(MENU_ROLES) && { to: '/admin/reports', label: t('nav.reports') },
          can(MENU_ROLES) && { to: '/admin/analysis', label: t('nav.analysis') },
          can(MENU_ROLES) && { to: '/admin/feedback', label: t('nav.feedback') },
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.admin')} icon="gear" items={adminMenuItems(user.roles, t, licenceRequired)} />
        {can(PLATFORM_ROLES) && <NavLink to="/platform" end><Icon name="building" className="me-1" />{t('nav.platform')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/licences"><Icon name="key" className="me-1" />{t('nav.licences')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/support"><Icon name="headset" className="me-1" />{t('nav.support')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/diagnostics"><Icon name="chart-line" className="me-1" />{t('nav.diagnostics')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/account/security"><Icon name="key" className="me-1" />{t('nav.security')}</NavLink>}
      </nav>
      <div className="pos-user">
        {mainRole && <span className="pos-role" title={user.email}>{t(`role.${mainRole}`)}</span>}
        <NavLink to="/about" className="btn btn-outline-secondary btn-sm px-2" title={t('about.title')} aria-label={t('about.title')}><Icon name="circle-question" /></NavLink>
        <LanguageSwitch />
        <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={logout}><Icon name="right-from-bracket" className="me-1" />{t('nav.signOut')}</button>
      </div>
    </header>
    {can(POS_ROLES) && <OfflineBanner />}
    {!can(PLATFORM_ROLES) && <LicenceBanner />}
    {can(ADMIN_ROLES) && <BackupBanner />}
    {can(ADMIN_ROLES) && <SubscriptionBanner />}
    <SupportBanner />
    </>
  );
}

function Layout() {
  const { pathname } = useLocation();
  // /t/<token> (table QR), /feedback/<token> (bill QR) and /bill/<token> (WhatsApp bill) are guest pages: no staff header, footer or server watch.
  const guest = pathname.startsWith('/t/') || pathname.startsWith('/feedback/') || pathname.startsWith('/bill/');
  const hideHeader = guest || pathname === '/' || pathname.startsWith('/kitchen') || pathname.startsWith('/tokens') || pathname.startsWith('/login') || pathname.startsWith('/signup') || pathname.startsWith('/terms') || pathname.startsWith('/privacy') || pathname.startsWith('/pricing') || pathname.startsWith('/print') || pathname.startsWith('/pair');
  // The kitchen screen and printouts stay clean; every other screen shows the support line at the bottom.
  // The POS screen fills the window (menu and order side by side), so the footer would push the order buttons off screen.
  const hideFooter = guest || pathname === '/' || pathname.startsWith('/kitchen') || pathname.startsWith('/tokens') || pathname.startsWith('/print') || pathname.startsWith('/pos') || pathname.startsWith('/pair');
  return (
    <>
      {!pathname.startsWith('/print') && !guest && <ServerWatch />}
      {!pathname.startsWith('/print') && !guest && <GlobalKeys />}
      {!hideHeader && <AppHeader />}
      <ErrorBoundary>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/support-day-login" element={<SupportDayLoginPage />} />
        <Route path="/pair" element={<PairScreen />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/terms" element={<LegalPage kind="terms" />} />
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/pos" element={<RequireRole roles={CAPTAIN_ROLES}><POSMenu /></RequireRole>} />
        <Route path="/orders" element={<RequireRole roles={POS_ROLES}><OrderHistory /></RequireRole>} />
        <Route path="/day-close" element={<RequireRole roles={POS_ROLES}><DayClosePage /></RequireRole>} />
        <Route path="/reports/day" element={<RequireRole roles={MENU_ROLES}><DayReportPage /></RequireRole>} />
        <Route path="/admin/reports" element={<RequireRole roles={MENU_ROLES}><ReportsPage /></RequireRole>} />
        <Route path="/admin/analysis" element={<RequireRole roles={MENU_ROLES}><AnalysisPage /></RequireRole>} />
        <Route path="/admin/feedback" element={<RequireRole roles={MENU_ROLES}><RequireCapability capability="feedback"><FeedbackListPage /></RequireCapability></RequireRole>} />
        <Route path="/expenses" element={<RequireRole roles={POS_ROLES}><RequireCapability capability="expenses"><ExpensesPage /></RequireCapability></RequireRole>} />
        <Route path="/stock" element={<RequireRole roles={STOCK_ROLES}><RequireCapability capability="stock"><StockPage /></RequireCapability></RequireRole>} />
        <Route path="/stock/report" element={<RequireRole roles={MENU_ROLES}><RequireCapability capability="stock"><StockReportPage /></RequireCapability></RequireRole>} />
        <Route path="/reservations" element={<RequireRole roles={CAPTAIN_ROLES}><RequireCapability capability="reservations"><ReservationsPage /></RequireCapability></RequireRole>} />
        <Route path="/customers" element={<RequireRole roles={POS_ROLES}><RequireCapability capability="loyalty"><CustomersPage /></RequireCapability></RequireRole>} />
        <Route path="/kitchen" element={<RequireRole roles={KITCHEN_ROLES}><RequireCapability capability="kitchen-screen"><KitchenDisplay /></RequireCapability></RequireRole>} />
        <Route path="/tokens" element={<RequireRole roles={KITCHEN_ROLES}><RequireCapability capability="tokens"><TokenDisplay /></RequireCapability></RequireRole>} />
        <Route path="/admin/menu" element={<RequireRole roles={MENU_ROLES}><MenuPage /></RequireRole>} />
        <Route path="/admin/menu/scan" element={<RequireRole roles={MENU_ROLES}><MenuScanPage /></RequireRole>} />
        <Route path="/admin/staff" element={<RequireRole roles={ADMIN_ROLES}><StaffPage /></RequireRole>} />
        <Route path="/admin/tables" element={<RequireRole roles={MENU_ROLES}><RequireCapability capability="tables"><TablesPage /></RequireCapability></RequireRole>} />
        <Route path="/admin/tables/qr" element={<RequireRole roles={MENU_ROLES}><RequireCapability capability="qr-ordering"><QrSheetPage /></RequireCapability></RequireRole>} />
        <Route path="/t/:token" element={<GuestOrderPage />} />
        <Route path="/feedback/:token" element={<FeedbackPage />} />
        <Route path="/bill/:token" element={<PublicBillPage />} />
        <Route path="/admin/store" element={<RequireRole roles={ADMIN_ROLES}><StorePage /></RequireRole>} />
        <Route path="/admin/setup" element={<RequireRole roles={ADMIN_ROLES}><SetupPage /></RequireRole>} />
        <Route path="/admin/settings" element={<RequireRole roles={ADMIN_ROLES}><SettingsPage /></RequireRole>} />
        <Route path="/admin/billing" element={<RequireRole roles={ADMIN_ROLES}><BillingSettingsPage /></RequireRole>} />
        <Route path="/admin/subscription" element={<RequireRole roles={MENU_ROLES}><SubscriptionPage /></RequireRole>} />
        <Route path="/admin/licence" element={<RequireRole roles={ADMIN_ROLES}><RequireLicence><LicencePage /></RequireLicence></RequireRole>} />
        <Route path="/admin/activity" element={<RequireRole roles={ADMIN_ROLES}><ActivityLogPage /></RequireRole>} />
        <Route path="/account/security" element={<RequireRole roles={[...MENU_ROLES, 'platform']}><SecurityPage /></RequireRole>} />
        <Route path="/platform" element={<RequireRole roles={PLATFORM_ROLES}><PlatformPage /></RequireRole>} />
        <Route path="/platform/licences" element={<RequireRole roles={PLATFORM_ROLES}><ShopLicencesPage /></RequireRole>} />
        <Route path="/platform/support" element={<RequireRole roles={PLATFORM_ROLES}><PlatformSupportPage /></RequireRole>} />
        <Route path="/platform/diagnostics" element={<RequireRole roles={PLATFORM_ROLES}><PlatformDiagnosticsPage /></RequireRole>} />
        <Route path="/platform/tenants/:id/activity" element={<RequireRole roles={PLATFORM_ROLES}><PlatformActivityLogPage /></RequireRole>} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/printer" element={<RequireRole roles={POS_ROLES}><PrinterSettingsPage /></RequireRole>} />
        <Route path="/print/bill/:id" element={<RequireRole roles={POS_ROLES}><PrintBillPage /></RequireRole>} />
        <Route path="/print/kot/:id" element={<RequireRole roles={[...CAPTAIN_ROLES, 'kitchen']}><PrintKotPage /></RequireRole>} />
        <Route path="/print/day" element={<RequireRole roles={MENU_ROLES}><PrintDayPage /></RequireRole>} />
        <Route path="/print/credit-note/:id" element={<RequireRole roles={POS_ROLES}><PrintCreditNotePage /></RequireRole>} />
        <Route path="/print/test" element={<RequireRole roles={POS_ROLES}><PrintTestPage /></RequireRole>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </ErrorBoundary>
      {!hideFooter && <AppFooter />}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <I18nProvider>
        <AuthProvider>
          <CapabilityProvider>
            <ToastProvider>
              <Layout />
            </ToastProvider>
          </CapabilityProvider>
        </AuthProvider>
      </I18nProvider>
    </BrowserRouter>
  );
}
