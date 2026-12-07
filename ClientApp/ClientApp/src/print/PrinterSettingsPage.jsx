import React from 'react';
import { useT } from '../i18n/I18nContext';
import PrinterSettingsCard from './PrinterSettingsCard';

export default function PrinterSettingsPage() {
  const t = useT();
  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('printer.nav')}</h1>
      </div>
      <PrinterSettingsCard />
    </main>
  );
}
