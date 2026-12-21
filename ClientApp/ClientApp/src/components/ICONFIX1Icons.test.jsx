// @vitest-environment jsdom
import React from 'react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import Icon from '../ui/Icon';
import BillOffers from './BillOffers';

// ICONFIX1 (Mahesh, 21 Dec 2026): raw <i className="fa-solid ..."> tags render blank because no FA webfont is loaded.
const SRC_ROOT = resolve(__dirname, '..');

function walkJsx(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkJsx(full));
    else if (/\.(jsx|tsx|js)$/.test(name) && !name.includes('.test.')) out.push(full);
  }
  return out;
}

afterEach(cleanup);

describe('ICONFIX1 bundled icons', () => {
  it('draws a real SVG and tooltip on the Remove coupon and Remove group discount buttons', () => {
    render(
      <I18nProvider>
        <BillOffers orderId={1} showCoupon coupon={{ code: 'DIWALI10', discount: 80 }} onCoupon={() => {}} group={null} groupOn={false} onGroupOn={() => {}} />
      </I18nProvider>,
    );
    const removeCoupon = screen.getByRole('button', { name: 'Remove coupon' });
    expect(removeCoupon).toHaveAttribute('title', 'Remove coupon');
    expect(removeCoupon.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('coupon-chip').querySelector('svg')).not.toBeNull();
    cleanup();

    render(
      <I18nProvider>
        <BillOffers orderId={1} showCoupon={false} coupon={null} onCoupon={() => {}} group={{ groupId: 2, name: 'Staff', discountPercent: 10 }} groupOn onGroupOn={() => {}} />
      </I18nProvider>,
    );
    const removeGroup = screen.getByRole('button', { name: 'Remove group discount' });
    expect(removeGroup).toHaveAttribute('title', 'Remove group discount');
    expect(removeGroup.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('group-chip').querySelector('svg')).not.toBeNull();
  });

  it('bundles all newly added icon names and renders nothing for an unknown name (negative)', () => {
    const names = ['gift', 'pen-to-square', 'people-group', 'tags', 'ticket', 'user-group', 'book-open', 'print', 'xmark'];
    const { container } = render(<div>{names.map((n) => <Icon key={n} name={n} />)}<Icon name="does-not-exist" /></div>);
    expect(container.querySelectorAll('svg')).toHaveLength(names.length);
  });

  it('no source file under src/ uses raw fa-solid classes (negative)', () => {
    const offenders = walkJsx(SRC_ROOT).filter((file) => readFileSync(file, 'utf8').includes('fa-solid'));
    expect(offenders).toEqual([]);
  });
});
