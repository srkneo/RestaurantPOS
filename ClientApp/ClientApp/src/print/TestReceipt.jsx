import React from 'react';
import { useT } from '../i18n/I18nContext';
import './print.css';

export default function TestReceipt({ businessName = 'AllInOne POS', width = 80 }) {
  const t = useT();
  const stamp = new Date().toLocaleString('en-IN');

  return (
    <div className={`receipt receipt-${width}`} data-testid="test-receipt">
      <div className="receipt-center">
        <div className="receipt-big">{businessName}</div>
        <div className="receipt-title">{t('printer.testTitle')}</div>
        <div>{stamp}</div>
      </div>
      <div className="receipt-line" />
      <div className="receipt-center">
        <div>નમસ્તે</div>
        <div>नमस्ते</div>
        <div
          data-testid="test-calibration-box"
          style={{ width: '20mm', height: '20mm', border: '2px solid #000', margin: '8px auto' }}
        />
      </div>
    </div>
  );
}
