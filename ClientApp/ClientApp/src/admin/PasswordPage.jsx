import React from 'react';
import { useT } from '../i18n/I18nContext';
import PasswordCard from './PasswordCard';
import QuickPinCard from './QuickPinCard';

// PASS1 (owner, 24 Dec 2026): a cashier or waiter changes the own password, without the owner.
export default function PasswordPage() {
  const t = useT();
  return (
    <main className="pos-page">
      <div className="pos-page-head"><h1>{t('sec.passwordTitle')}</h1></div>
      <PasswordCard />
      <QuickPinCard />
      <p className="pos-hint mt-3">{t('sec.forgotAsk')}</p>
    </main>
  );
}
