import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { I18nProvider, LanguageSwitch, useT } from './i18n/I18nContext';
import { ToastProvider } from './ui/ToastContext';
import ThemeSwitch, { ThemeOfPage } from './ui/ThemeSwitch';
import RequireRole from './components/RequireRole';
import RequireCapability from './components/RequireCapability';
import { CapabilityProvider, isFoodPage, isGroceryOnly, useCapabilities } from './CapabilityContext';
import { isTvApp } from './ui/tvApp';
import POSMenu from './components/POSMenu';
import OrderHistory from './components/OrderHistory';
import Login from './components/Login';
import StaffPage from './admin/StaffPage';
import MenuPage from './admin/MenuPage';
import MenuScanPage from './admin/MenuScanPage';
import StateMessage from './ui/StateMessage';
import GuestOrderPage from './components/GuestOrderPage';
import FeedbackPage from './components/FeedbackPage';
import StorePage from './admin/StorePage';
import SetupPage from './admin/SetupPage';
import SettingsPage from './admin/SettingsPage';
import BillingSettingsPage from './admin/BillingSettingsPage';
import SubscriptionPage from './admin/SubscriptionPage';
import PlatformPage from './admin/PlatformPage';
import StoreBrand from './ui/StoreBrand';
import HomeLink from './ui/HomeLink';
import { onPhoneAlone } from './phone/where';
import { PrintBillPage, PrintKotPage, PrintDayPage, PrintCreditNotePage, PrintTestPage } from './print/PrintPages';
import PublicBillPage from './print/PublicBillPage';
import RetailPublicBillPage from './retail/RetailPublicBillPage';
import PublicKhataPage from './retail/PublicKhataPage';
import PrinterSettingsPage from './print/PrinterSettingsPage';
import DayClosePage from './components/DayClosePage';
import DayReportPage from './admin/DayReportPage';
import ReportsPage from './admin/ReportsPage';
import AnalysisPage from './admin/AnalysisPage';
import { MODULE_ROUTES, lazyPage, navItem } from './modules/registry';
import ActivityLogPage, { PlatformActivityLogPage } from './admin/ActivityLogPage';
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
import PasswordPage from './admin/PasswordPage';
import HelpPage from './about/HelpPage';
import GuideRedirect from './about/GuideRedirect';
import AppFooter from './about/AppFooter';
import ServerWatch from './about/ServerWatch';
import WindowsEditionNote from './windows/WindowsEditionNote';
import ResetPasswordPage from './components/ResetPasswordPage';
import SupportDayLoginPage from './components/SupportDayLoginPage';
import PairScreen from './components/PairScreen';
import SignupPage from './components/SignupPage';
import ShopSetupPage from './components/ShopSetupPage';
import LegalPage from './components/LegalPage';
import PricingPage from './components/PricingPage';
import DownloadPage from './components/DownloadPage';
import FrontPage from './components/FrontPage';
import SubscriptionBanner from './licence/SubscriptionBanner';
import SupportBanner from './ui/SupportBanner';
import ErrorBoundary from './ui/ErrorBoundary';
import GlobalKeys from './components/GlobalKeys';
import HelpBox, { HelpButton } from './help/HelpBox';
import HelpAnswersPage from './help/HelpAnswersPage';
import SendFeedbackPage from './feedback/SendFeedbackPage';
import { FEEDBACK_ROLES } from './modules/roles';
import PlatformFeedbackPage from './feedback/PlatformFeedbackPage';
import ManualTestsPage from './admin/ManualTestsPage';
import KeyTips from './ui/KeyTips';

// M5: the role lists live in modules/roles.js so the module registry uses the same ones.
import { POS_ROLES, CAPTAIN_ROLES, ADMIN_ROLES, MENU_ROLES, PLATFORM_ROLES, PASSWORD_ROLES } from './modules/roles';
const ROLE_ORDER = ['platform', 'admin', 'manager', 'cashier', 'waiter', 'kitchen'];
// OFFA4: pages of the offline Android app only; the online version and the Shop PC never load them.
const PhoneBackupBanner = lazy(() => import('./phone/PhoneBackupBanner'));
const PhoneStaffPage = lazy(() => import('./phone/PhoneStaffPage'));
const PhoneLicencePage = lazy(() => import('./phone/PhoneLicencePage'));
const PhoneDataPage = lazy(() => import('./phone/PhoneDataPage'));
const PhoneKitchenPage = lazy(() => import('./phone/PhoneKitchenPage'));

export function HomeRedirect() {
  const { user, loading } = useAuth();
  const licenceRequired = useLicenceRequired();
  const capabilities = useCapabilities();
  if (loading) return null;
  if (user) {
    if (user.roles.includes('platform')) return <Navigate to="/platform" replace />;
    const kitchenOnly = user.roles.length === 1 && user.roles[0] === 'kitchen';
    // RTL06 (Mahesh, 15 Dec 2026): a grocery store (grocery billing on, no tables) opens the grocery counter.
    if (capabilities.loading) return null;
    const grocery = isGroceryOnly(capabilities);
    if (grocery && user.roles.some((r) => POS_ROLES.includes(r))) return <Navigate to="/retail/billing" replace />;
    return <Navigate to={kitchenOnly ? '/kitchen' : '/pos'} replace />;
  }
  // KDS3: the AllInOne POS app on an Android TV opens the kitchen screen pairing code when nobody is signed in.
  if (isTvApp()) return <Navigate to="/pair" replace />;
  if (licenceRequired === null) return null;
  if (licenceRequired) return <Navigate to="/login" replace />;
  return <FrontPage />;
}

// GROCUI6 (22 Dec 2026): a grocery-only store that opens the address of a food page (an old bookmark) gets its own counter.
export function GroceryGuard() {
  const { user } = useAuth();
  const capabilities = useCapabilities();
  const { pathname } = useLocation();
  const seller = (user?.roles ?? []).some((r) => POS_ROLES.includes(r));
  return seller && isFoodPage(pathname) && isGroceryOnly(capabilities) ? <Navigate to="/retail/billing" replace /> : null;
}

function AppHeader() {
  const { user, logout } = useAuth();
  const t = useT();
  const capabilities = useCapabilities();
  // FIX11: Licence is in the Admin menu only on a shop PC (the hook runs before the early return below).
  const licenceRequired = useLicenceRequired();
  // LAY1 (24 Dec 2026): on a phone the menu took a quarter of the screen; there it opens with a button and closes when a page is chosen.
  const { pathname } = useLocation();
  const [menuFor, setMenuFor] = useState(null);
  const menuOpen = menuFor === pathname;
  if (!user) return null;
  const can = (roles) => roles.some((r) => user.roles.includes(r));
  const mainRole = ROLE_ORDER.find((r) => user.roles.includes(r));
  // GROCUI1 (22 Dec 2026): a grocery-only store does not show the restaurant POS or Menu links.
  const groceryOnly = isGroceryOnly(capabilities);
  return (
    <>
    <header className={`pos-header${menuOpen ? ' is-open' : ''}`}>
      <HomeLink><StoreBrand /></HomeLink>
      <button type="button" className="btn btn-outline-secondary pos-menu-button" aria-expanded={menuOpen} onClick={() => setMenuFor(menuOpen ? null : pathname)}>
        <span aria-hidden="true" className="me-1">{menuOpen ? '✕' : '☰'}</span>{t('nav.menuButton')}
      </button>
      <nav className="pos-nav" aria-label="Main">
        {!groceryOnly && can(CAPTAIN_ROLES) && <NavLink to="/pos"><Icon name="cash-register" className="me-1" />{t('nav.pos')}</NavLink>}
        {/* TBL1 (Mahesh, 13 Dec 2026): Table view, only for a business with tables (NavGroup leaves it out otherwise). */}
        <NavGroup label={t('nav.tableView')} icon="chair" items={[navItem('/tables', can, t)].filter(Boolean)} />
        {/* RTL04 (Mahesh, 15 Dec 2026): the grocery counter, only for a shop with grocery billing switched on. */}
        <NavGroup label={t('nav.retailBilling')} icon="cash-register" items={[navItem('/retail/billing', can, t), navItem('/retail/khata', can, t), navItem('/retail/shifts', can, t), navItem('/retail/stock-take', can, t)].filter(Boolean)} />
        {/* Grouped so the menu fits on one line; a group with a single page for this user shows as a plain link. */}
        <NavGroup label={t(groceryOnly ? 'nav.group.shop' : 'nav.group.orders')} icon="receipt" items={[
          can(POS_ROLES) && { to: '/orders', label: t('nav.orders') },
          navItem('/reservations', can, t),
          navItem('/customers', can, t),
          can(POS_ROLES) && { to: '/day-close', label: t('nav.dayClose') },
          navItem('/expenses', can, t),
          navItem('/dues', can, t),
          can(POS_ROLES) && { to: '/printer', label: t('printer.nav') },
          navItem('/retail/scanner', can, t),
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.kitchen')} icon="utensils" items={[
          navItem('/kitchen', can, t),
          navItem('/tokens', can, t),
        ].filter(Boolean)} />
        <NavGroup label={t(groceryOnly ? 'nav.group.products' : 'nav.group.menu')} icon={groceryOnly ? 'tags' : 'book-open'} items={[
          !groceryOnly && can(MENU_ROLES) && { to: '/admin/menu', label: t('nav.menu') },
          navItem('/stock', can, t),
          navItem('/admin/tables', can, t),
          navItem('/admin/offers', can, t),
          navItem('/retail/products', can, t),
          navItem('/retail/discounts', can, t),
          navItem('/retail/offers', can, t),
          navItem('/retail/price-rules', can, t),
          navItem('/retail/stock', can, t),
          navItem('/retail/wastage', can, t),
          navItem('/retail/expiry', can, t),
          navItem('/retail/purchase-orders', can, t),
          navItem('/retail/purchases', can, t),
          navItem('/retail/returns', can, t),
          navItem('/retail/labels', can, t),
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.reports')} icon="chart-line" items={[
          can(MENU_ROLES) && { to: '/reports/day', label: t('nav.dayReport') },
          can(MENU_ROLES) && { to: '/admin/reports', label: t('nav.reports') },
          can(MENU_ROLES) && { to: '/admin/analysis', label: t('nav.analysis') },
          navItem('/retail/reports', can, t),
          navItem('/admin/feedback', can, t),
        ].filter(Boolean)} />
        <NavGroup label={t('nav.group.admin')} icon="gear" items={adminMenuItems(user.roles, t, licenceRequired)} />
        {can(PLATFORM_ROLES) && <NavLink to="/platform" end><Icon name="building" className="me-1" />{t('nav.platform')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/licences"><Icon name="key" className="me-1" />{t('nav.licences')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/support"><Icon name="headset" className="me-1" />{t('nav.support')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/diagnostics"><Icon name="chart-line" className="me-1" />{t('nav.diagnostics')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/feedback"><Icon name="pen-to-square" className="me-1" />{t('feed.nav')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/help"><Icon name="headset" className="me-1" />{t('nav.questions')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/platform/tests"><Icon name="circle-check" className="me-1" />{t('tests.title')}</NavLink>}
        {can(PLATFORM_ROLES) && <NavLink to="/account/security"><Icon name="key" className="me-1" />{t('nav.security')}</NavLink>}
      </nav>
      <div className="pos-user">
        {mainRole && <span className="pos-role" title={user.email}>{t(`role.${mainRole}`)}</span>}
        {can(PASSWORD_ROLES) && !can(MENU_ROLES) && !onPhoneAlone() && <NavLink to="/account/password" className="btn btn-outline-secondary btn-sm px-2" title={t('sec.changePassword')} aria-label={t('sec.changePassword')}><Icon name="key" /></NavLink>}
        <NavLink to="/about" className="btn btn-outline-secondary btn-sm px-2" title={t('about.title')} aria-label={t('about.title')}><Icon name="circle-question" /></NavLink>
        <HelpButton />
        <button type="button" className="btn btn-outline-secondary btn-sm px-2" title={t('pageKeys.gotoButton')} aria-label={t('pageKeys.gotoButton')} onClick={() => window.dispatchEvent(new Event('pos-goto'))}><Icon name="magnifying-glass" /></button>
        <button type="button" className="btn btn-outline-secondary btn-sm px-2 pos-alt-key" title={t('pageKeys.tipsButton')} aria-label={t('pageKeys.tipsButton')} onClick={() => window.dispatchEvent(new Event('pos-key-tips'))}><kbd aria-hidden="true">Alt</kbd></button>
        <ThemeSwitch />
        <LanguageSwitch />
        <button type="button" className="btn btn-outline-secondary btn-sm px-3 pos-signout" title={t('nav.signOut')} onClick={logout}><Icon name="right-from-bracket" className="me-1" /><span className="pos-signout-text">{t('nav.signOut')}</span></button>
      </div>
    </header>
    {can(POS_ROLES) && <OfflineBanner />}
    {!can(PLATFORM_ROLES) && <LicenceBanner />}
    {onPhoneAlone() && <Suspense fallback={null}><PhoneBackupBanner owner={can(ADMIN_ROLES)} /></Suspense>}
    {can(ADMIN_ROLES) && !onPhoneAlone() && <BackupBanner />}
    {can(ADMIN_ROLES) && <SubscriptionBanner />}
    <SupportBanner />
    {!can(PLATFORM_ROLES) && <WindowsEditionNote />}
    </>
  );
}

function Layout() {
  const { pathname } = useLocation();
  // /t/<token> (table QR), /feedback/<token> (bill QR) and /bill/<token> (WhatsApp bill) are guest pages: no staff header, footer or server watch.
  const guest = pathname.startsWith('/t/') || pathname.startsWith('/feedback/') || pathname.startsWith('/bill/');
  const hideHeader = guest || pathname === '/' || pathname.startsWith('/kitchen') || pathname.startsWith('/tokens') || pathname.startsWith('/login') || pathname.startsWith('/signup') || pathname === '/setup' || pathname.startsWith('/terms') || pathname.startsWith('/privacy') || pathname.startsWith('/pricing') || pathname === '/download' || pathname.startsWith('/print') || pathname.startsWith('/pair') || pathname.startsWith('/retail/display');
  // The kitchen screen and printouts stay clean; every other screen shows the support line at the bottom.
  // The POS screen fills the window (menu and order side by side), so the footer would push the order buttons off screen.
  const hideFooter = guest || pathname === '/' || pathname.startsWith('/kitchen') || pathname.startsWith('/tokens') || pathname.startsWith('/print') || pathname.startsWith('/pos') || pathname.startsWith('/pair') || pathname.startsWith('/retail/display');
  return (
    <>
      <ThemeOfPage />
      {!pathname.startsWith('/print') && !guest && <ServerWatch />}
      {/* KEY5: /print/ with its last sign, so the Printer page (/printer) has the keys too. */}
      {!pathname.startsWith('/print/') && !guest && <GlobalKeys />}
      {/* HELP1a: ready answers to questions about the software (Alt+H). /printer is a normal page. */}
      {!pathname.startsWith('/print/') && !guest && <HelpBox />}
      {!pathname.startsWith('/print/') && !guest && <KeyTips />}
      {/* GROCUI6: the Printer page (/printer) is not a printout: it keeps the menu, so there is a way out of it. */}
      {(!hideHeader || pathname === '/printer') && <AppHeader />}
      <GroceryGuard />
      <ErrorBoundary>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/support-day-login" element={<SupportDayLoginPage />} />
        <Route path="/pair" element={<PairScreen />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/setup" element={<ShopSetupPage />} />
        <Route path="/terms" element={<LegalPage kind="terms" />} />
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/download" element={<DownloadPage />} />
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/pos" element={<RequireRole roles={CAPTAIN_ROLES}><POSMenu /></RequireRole>} />
        <Route path="/orders" element={<RequireRole roles={POS_ROLES}><OrderHistory /></RequireRole>} />
        <Route path="/day-close" element={<RequireRole roles={POS_ROLES}><DayClosePage /></RequireRole>} />
        <Route path="/reports/day" element={<RequireRole roles={MENU_ROLES}><DayReportPage /></RequireRole>} />
        <Route path="/admin/reports" element={<RequireRole roles={MENU_ROLES}><ReportsPage /></RequireRole>} />
        <Route path="/admin/analysis" element={<RequireRole roles={MENU_ROLES}><AnalysisPage /></RequireRole>} />
        {/* M5: module pages come from the module registry and load only when opened with their capability on. */}
        {MODULE_ROUTES.map((r) => {
          const Page = lazyPage(r);
          return <Route key={r.path} path={r.path} element={<RequireRole roles={r.roles}><RequireCapability capability={r.capability}><Suspense fallback={<StateMessage kind="loading" />}><Page /></Suspense></RequireCapability></RequireRole>} />;
        })}
        <Route path="/admin/menu" element={<RequireRole roles={MENU_ROLES}><MenuPage /></RequireRole>} />
        <Route path="/admin/menu/scan" element={<RequireRole roles={MENU_ROLES}><MenuScanPage /></RequireRole>} />
        {onPhoneAlone() && <Route path="/phone/kitchen" element={<RequireRole roles={ADMIN_ROLES}><Suspense fallback={<StateMessage kind="loading" />}><PhoneKitchenPage /></Suspense></RequireRole>} />}
        {onPhoneAlone() && <Route path="/phone/licence" element={<RequireRole roles={ADMIN_ROLES}><Suspense fallback={<StateMessage kind="loading" />}><PhoneLicencePage /></Suspense></RequireRole>} />}
        {onPhoneAlone() && <Route path="/phone/data" element={<RequireRole roles={ADMIN_ROLES}><Suspense fallback={<StateMessage kind="loading" />}><PhoneDataPage /></Suspense></RequireRole>} />}
        <Route path="/admin/staff" element={<RequireRole roles={ADMIN_ROLES}>{onPhoneAlone() ? <Suspense fallback={<StateMessage kind="loading" />}><PhoneStaffPage /></Suspense> : <StaffPage />}</RequireRole>} />
        <Route path="/t/:token" element={<GuestOrderPage />} />
        <Route path="/feedback/:token" element={<FeedbackPage />} />
        <Route path="/bill/:token" element={<PublicBillPage />} />
        <Route path="/bill/shop/:token" element={<RetailPublicBillPage />} />
        <Route path="/bill/khata/:token" element={<PublicKhataPage />} />
        <Route path="/admin/store" element={<RequireRole roles={ADMIN_ROLES}><StorePage /></RequireRole>} />
        <Route path="/admin/setup" element={<RequireRole roles={ADMIN_ROLES}><SetupPage /></RequireRole>} />
        <Route path="/admin/settings" element={<RequireRole roles={ADMIN_ROLES}><SettingsPage /></RequireRole>} />
        <Route path="/admin/billing" element={<RequireRole roles={ADMIN_ROLES}><BillingSettingsPage /></RequireRole>} />
        <Route path="/admin/subscription" element={<RequireRole roles={MENU_ROLES}><SubscriptionPage /></RequireRole>} />
        <Route path="/admin/licence" element={<RequireRole roles={ADMIN_ROLES}><RequireLicence><LicencePage /></RequireLicence></RequireRole>} />
        <Route path="/admin/activity" element={<RequireRole roles={ADMIN_ROLES}><ActivityLogPage /></RequireRole>} />
        <Route path="/account/password" element={<RequireRole roles={PASSWORD_ROLES}><PasswordPage /></RequireRole>} />
        <Route path="/account/feedback" element={<RequireRole roles={FEEDBACK_ROLES}><SendFeedbackPage /></RequireRole>} />
        <Route path="/account/security" element={<RequireRole roles={[...MENU_ROLES, 'platform']}><SecurityPage /></RequireRole>} />
        <Route path="/platform" element={<RequireRole roles={PLATFORM_ROLES}><PlatformPage /></RequireRole>} />
        <Route path="/platform/licences" element={<RequireRole roles={PLATFORM_ROLES}><ShopLicencesPage /></RequireRole>} />
        <Route path="/platform/support" element={<RequireRole roles={PLATFORM_ROLES}><PlatformSupportPage /></RequireRole>} />
        <Route path="/platform/diagnostics" element={<RequireRole roles={PLATFORM_ROLES}><PlatformDiagnosticsPage /></RequireRole>} />
        <Route path="/platform/help" element={<RequireRole roles={PLATFORM_ROLES}><HelpAnswersPage /></RequireRole>} />
        <Route path="/platform/feedback" element={<RequireRole roles={PLATFORM_ROLES}><PlatformFeedbackPage /></RequireRole>} />
        <Route path="/platform/tests" element={<RequireRole roles={PLATFORM_ROLES}><ManualTestsPage /></RequireRole>} />
        <Route path="/platform/tenants/:id/activity" element={<RequireRole roles={PLATFORM_ROLES}><PlatformActivityLogPage /></RequireRole>} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/guide" element={<GuideRedirect />} />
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
