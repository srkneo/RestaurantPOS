import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useAuth } from '../AuthContext';
import { useToast } from '../ui/ToastContext';
import Icon from '../ui/Icon';
import StateMessage from '../ui/StateMessage';
import PaymentFix from '../ui/PaymentFix';
import { formatMoney } from '../ui/format';
import './BillDialog.css';
import CreditNoteForm from './CreditNoteForm';
import BuyerGstForm from './BuyerGstForm';
import { billWhatsAppUrl, cleanIndianMobile, whatsAppNumber } from './billShare';
import LoyaltyPanel from './LoyaltyPanel';
import DialogHeader from '../ui/DialogHeader';
import { useCapabilities } from '../CapabilityContext';
import { printDocument } from '../print/directPrint';
import { autoPrintAllowed, claimBillAutoPrint } from '../print/autoPrint';
import { billKeyAction } from './dialogKeys';
import { hintsOn } from './posKeys';
import './posKeys.css';
import ComplimentaryPanel, { canComplimentary } from './ComplimentaryPanel';
import QuickAddItemsPanel from './QuickAddItemsPanel';
import { bogoIds, bogoFreeCount } from './buyOneGetOne';
import { billCategories, discountLabel } from './categoryDiscount';
import BillOffers from './BillOffers';
import SplitSharesPanel from './SplitSharesPanel';
import DueSection from './DueSection';
import OrderDoneButton from './OrderDoneButton';
import { focusFirst } from '../ui/windowFocus';
import { publicSite } from '../phone/where';

export const METHODS = ['Cash', 'Upi'];
// GST1a3b: the server's mixed-bill refusal (BillService.MixedGstMessage), shown in the cashier's language.
export const MIXED_GST_MESSAGE = 'Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill.';
const VOID_ROLES = ['manager', 'admin'];
const CASH_ROUND_STEPS = [10, 100, 500];
const CASH_NOTES = [10, 20, 50, 100, 200, 500, 1000, 2000];

// Quick cash buttons: next round steps and Indian currency notes strictly above amount (unique, max 3 notes).
export function quickCashNotes(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  const candidates = new Set();
  for (const step of CASH_ROUND_STEPS) {
    const next = Math.ceil(amount / step) * step;
    if (next > amount) candidates.add(next);
  }
  for (const note of CASH_NOTES) {
    if (note > amount) candidates.add(note);
  }
  return [...candidates].sort((a, b) => a - b).slice(0, 3);
}

// '₹1,250.50' -> 1250.5; empty or not a number -> NaN.
export function parseAmount(text) {
  const clean = String(text ?? '').replace(/[₹,\s]/g, '');
  if (clean === '') return NaN;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

const SHORT_ITEMS = 6;

// BILLUI3 (Mahesh, 20 Dec 2026): show the real items total above discounts, Buy 1 Get 1, charges and GST so Bill total sits at the bottom of the breakdown.
function BillSummary({ bill, due, t }) {
  const itemsTotal = Number(bill.itemsTotal ?? 0);
  const bogoVal = Number(bill.buyOneGetOneValue ?? 0);
  const discVal = Number(bill.discount ?? 0);
  const packVal = Number(bill.packingCharge ?? 0);
  const delVal = Number(bill.deliveryCharge ?? 0);
  const taxVal = Math.round((Number(bill.cgst ?? 0) + Number(bill.sgst ?? 0)) * 100) / 100;
  const roundVal = Number(bill.roundOff ?? 0);
  const showGst = !bill.pricesIncludeTax && taxVal > 0;
  const hasBreakdown = itemsTotal > 0 && (bogoVal > 0 || discVal > 0 || packVal > 0 || delVal > 0 || showGst);
  const roundText = roundVal > 0 ? `+${formatMoney(roundVal)}` : `-${formatMoney(Math.abs(roundVal))}`;
  const itemLines = (bill.lines ?? []).filter((l) => !l.chargeKind);
  // BILLUI6: a phone shows the first five lines of a long bill, the rest with one tap; a PC shows them all.
  const [allItems, setAllItems] = useState(false);
  const shortList = itemLines.length > SHORT_ITEMS && !allItems;
  return (
    <>
      {itemLines.length > 0 && (
        <ul className={`pos-bill-items${shortList ? ' is-short' : ''}`} data-testid="bill-items-list">
          {itemLines.map((l, idx) => (
            <li key={l.id ?? `${l.itemName}-${idx}`}>
              <span className="pos-bill-item-name">
                {l.itemName} <span className="text-muted">× {l.quantity}</span>
                {l.complimentary && <span className="badge text-bg-light border ms-1">{t('bill.freeItem')}</span>}
              </span>
              <span className="pos-bill-item-amount">{formatMoney(l.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {shortList && (
        <button type="button" className="btn btn-link btn-sm pos-bill-all-items" data-testid="bill-all-items" onClick={() => setAllItems(true)}>
          {t('bill.allItems', { count: itemLines.length })}
        </button>
      )}
      <div className="pos-bill-summary">
      {hasBreakdown && (
        <div data-testid="bill-items-total-line"><span>{t('bill.itemsTotal')}</span><span>{formatMoney(itemsTotal)}</span></div>
      )}
      {bogoVal > 0 && (
        <div data-testid="bill-bogo-line"><span>{t('bogo.line')}</span><span>-{formatMoney(bogoVal)}</span></div>
      )}
      {discVal > 0 && (
        <div data-testid="bill-discount-line"><span>{discountLabel(bill, t, 'bill.discountGiven')}</span><span>-{formatMoney(discVal)}</span></div>
      )}
      {packVal > 0 && (
        <div data-testid="bill-packing-line"><span>{t('print.chargePacking')}</span><span>{formatMoney(packVal)}</span></div>
      )}
      {delVal > 0 && (
        <div data-testid="bill-delivery-line"><span>{t('print.chargeDelivery')}</span><span>{formatMoney(delVal)}</span></div>
      )}
      {showGst && (
        <div data-testid="bill-gst-line"><span>{t('bill.gst')}</span><span>{formatMoney(taxVal)}</span></div>
      )}
      {hasBreakdown && roundVal !== 0 && (
        <div data-testid="bill-roundoff-line"><span>{t('print.roundOff')}</span><span>{roundText}</span></div>
      )}
      <div data-testid="bill-total-line"><span>{t('bill.total')}</span><strong>{formatMoney(bill.total)}</strong></div>
      {Number(bill.complimentaryValue) > 0 && (
        <div data-testid="bill-comp-line"><span>{t('bill.complimentaryLine', { amount: formatMoney(bill.complimentaryValue), reason: bill.complimentaryReason ?? '' })}</span><span /></div>
      )}
      <div><span>{t('bill.paidSoFar')}</span><span>{formatMoney(bill.amountPaid)}</span></div>
      <div><span>{t('bill.due')}</span><strong>{formatMoney(due)}</strong></div>
      </div>
    </>
  );
}

// Bill for one order: make it (with an optional discount), take cash / UPI (split allowed), print, void.
export default function BillDialog({ orderId, onClose, onChanged }) {
  const t = useT();
  const auth = useAuth();
  const { showToast } = useToast();
  // FIX9: the Tip section only for a business with the tips feature (C8 list; without a list everything shows).
  const { has } = useCapabilities();
  const roles = auth?.user?.roles ?? [];
  const isApprover = roles.some((r) => VOID_ROLES.includes(r));  // managers and the owner need no PIN

  const [stage, setStage] = useState('loading'); // loading | create | pay | error
  // COMP1b: the complimentary panel is open (before Make bill, or on an unpaid bill with no payment yet).
  const [comping, setComping] = useState(false);
  // ADDITEM1: inline quick-add panel for adding forgotten dishes on open orders or unpaid bills (0 payments).
  const [addingItems, setAddingItems] = useState(false);
  // BOGO1b: free pieces on the order (0 hides the Buy 1 Get 1 button) and whether it is pressed for this bill.
  const [bogoFree, setBogoFree] = useState(0);
  const [bogoOn, setBogoOn] = useState(true);
  const [bill, setBill] = useState(null);
  const [upiReady, setUpiReady] = useState(false);
  const [smallChangeLimit, setSmallChangeLimit] = useState(5);
  const [feedbackReady, setFeedbackReady] = useState(false);
  const [reprintNeedsPin, setReprintNeedsPin] = useState(true);
  const [feedbackLink, setFeedbackLink] = useState(null);
  const [discountMode, setDiscountMode] = useState('none'); // none | percent | amount
  // CPN1b2: a coupon or the guest's customer group discount replaces the cashier's own discount on this bill.
  const [coupon, setCoupon] = useState(null);
  const [guestGroup, setGuestGroup] = useState(null);
  const [groupOn, setGroupOn] = useState(false);
  const couponsOn = has('offers');
  const groupsOn = couponsOn && has('loyalty');
  const offerOn = !!coupon || (!!guestGroup && groupOn);
  const [discountValue, setDiscountValue] = useState('');
  // CATD1b: '' = whole bill, or the id of a category on this order; a category discount needs a reason.
  const [discountCats, setDiscountCats] = useState([]);
  const [discountOn, setDiscountOn] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [method, setMethod] = useState('Cash');
  const [amount, setAmount] = useState('');
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [pin, setPin] = useState('');
  const [askReprint, setAskReprint] = useState(false);
  const [discountPin, setDiscountPin] = useState(false);
  // CHG1b: the order type decides which charges can be changed before the bill is made (none on dine-in).
  const [orderType, setOrderType] = useState(null);
  const [packingCharge, setPackingCharge] = useState('');
  const [deliveryCharge, setDeliveryCharge] = useState('');
  const [crediting, setCrediting] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [tipAmount, setTipAmount] = useState('');
  const [tipMethod, setTipMethod] = useState('Cash');
  const [tipWaiter, setTipWaiter] = useState('');
  const [askWhatsApp, setAskWhatsApp] = useState(false);
  const [waPhone, setWaPhone] = useState('');
  const [waError, setWaError] = useState('');
  // KEY1b: the window itself (takes the focus when it opens), the key handler of this render, a box to focus next.
  const dialogRef = useRef(null);
  const keyRef = useRef(null);
  const [focusField, setFocusField] = useState(null);
  const [paysNow, setPaysNow] = useState(null); // DUE2: the bill on due that the guest pays now after all

  // PRN5b: a bill seen unpaid in this window and then paid in full prints by itself once (device setting, direct printer,
  // not for waiters); opening an already paid bill never prints it.
  const seenUnpaid = useRef(null);
  useEffect(() => {
    if (!bill) return;
    if (bill.status === 'Unpaid') {
      seenUnpaid.current = bill.id;
      return;
    }
    if (bill.status !== 'Paid' || seenUnpaid.current !== bill.id) return;
    if (!autoPrintAllowed('bill', roles) || !claimBillAutoPrint(bill.id)) return;
    printDocument({ kind: 'bill', id: bill.id, showToast, t });
  }, [bill, roles, showToast, t]);

  const showBill = useCallback((b) => {
    setBill(b);
    setStage('pay');
    setAmount(String(b.amountDue));
    setTendered('');
    setReference('');
    setVoiding(false);
    setAddingItems(false);
    setAskWhatsApp(false);
    setWaPhone('');
    setWaError('');
    setError('');
  }, []);

  const load = useCallback(async () => {
    setStage('loading');
    setError('');
    try {
      const [billRes, settingsRes] = await Promise.all([fetch(`/api/orders/${orderId}/bill`), fetch('/api/print-settings')]);
      const settings = settingsRes.ok ? await settingsRes.json() : {};
      setUpiReady(!!settings.upiReady);
      setSmallChangeLimit(Number(settings.smallChangeLimit ?? 5));
      setFeedbackReady(!!settings.feedbackReady);
      setReprintNeedsPin(settings.reprintNeedsPin !== false);
      if (billRes.status === 404) {
        setBill(null);
        let order = null;
        try {
          const orderRes = await fetch(`/api/orders/${orderId}`);
          if (orderRes?.ok) order = await orderRes.json();
        } catch {
          order = null;
        }
        setOrderType(order?.orderType ?? null);
        // CPN1b2: the guest's customer group, when the order has their mobile number; it is on until the cashier removes it.
        let foundGroup = null;
        if (groupsOn && order?.customerPhone) {
          try {
            const groupRes = await fetch(`/api/offers/guest-group?phone=${encodeURIComponent(order.customerPhone)}`);
            if (groupRes?.ok) foundGroup = await groupRes.json();
          } catch {
            foundGroup = null;
          }
        }
        const usableGroup = foundGroup && Number(foundGroup.discountPercent) > 0 ? foundGroup : null;
        setGuestGroup(usableGroup);
        setGroupOn(!!usableGroup);
        // BOGO1b: the dishes the owner marked come from the POS menu; a failed read only hides the button.
        let free = 0;
        let cats = [];
        if (Array.isArray(order?.items) && order.items.length > 0) {
          try {
            const menuRes = await fetch('/api/menuitems');
            if (menuRes?.ok) {
              const menu = await menuRes.json();
              free = bogoFreeCount(order.items, bogoIds(menu));
              cats = billCategories(order.items, menu);
            }
          } catch {
            free = 0;
          }
        }
        setBogoFree(free);
        setDiscountCats(cats);
        setBogoOn(free > 0);
        setStage('create');
      } else if (billRes.ok) {
        showBill(await billRes.json());
      } else {
        setStage('error');
      }
    } catch {
      setStage('error');
    }
  }, [orderId, showBill, groupsOn]);

  // The bill's feedback page, fetched ahead so the WhatsApp button opens at once (pop-up blockers stop a late window.open).
  const billId = bill?.id;
  useEffect(() => {
    setFeedbackLink(null);
    if (!feedbackReady || billId == null) return undefined;
    let alive = true;
    fetch(`/api/bills/${billId}/feedback-link`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (alive && data?.token) setFeedbackLink(`${publicSite()}/feedback/${data.token}`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [feedbackReady, billId]);

  useEffect(() => {
    if (orderId == null) return;
    setAddingItems(false);
    setDiscountMode('none');
    setCoupon(null);
    setGuestGroup(null);
    setGroupOn(false);
    setDiscountValue('');
    setMethod('Cash');
    load();
  }, [orderId, load]);

  // KEY1b: keys of the bill window (dialogKeys.js); keyRef is set on every render below, so it sees the current bill.
  useEffect(() => {
    if (orderId == null) return undefined;
    const onKey = (e) => keyRef.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [orderId]);

  // KEY1b: the window takes the keyboard focus when it opens, so Enter and the letter keys work at once.
  // FOCUS1: as soon as the bill is there the cursor is in its first box; for the payment in Cash received, or on Record payment
  // for UPI and card.
  useEffect(() => {
    const box = dialogRef.current;
    if (orderId == null || !box) return;
    if ((stage === 'create' || stage === 'pay') && focusFirst(box)) return;
    if (!box.contains(document.activeElement)) box.focus();
  }, [orderId, stage, method]);

  useEffect(() => {
    if (!focusField) return;
    document.getElementById(focusField)?.focus();
    setFocusField(null);
  }, [focusField]);

  if (orderId == null) return null;

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  // A tip for the waiter: saved apart from the bill, so the bill total and GST stay the same.
  const saveTip = () => {
    const value = parseAmount(tipAmount);
    if (Number.isNaN(value) || value <= 0) {
      setError(t('tips.badAmount'));
      return;
    }
    run(async () => {
      const { res, data } = await postJson(`/api/bills/${bill.id}/tips`, { method: tipMethod, amount: value, waiterName: tipWaiter.trim() || null });
      if (res.ok) {
        const name = data.waiterName === 'Shared' ? t('tips.shared') : data.waiterName;
        showToast(t('tips.saved', { amount: formatMoney(data.amount), name }));
        setTipOpen(false);
        setTipAmount('');
        setTipWaiter('');
        onChanged?.();
      } else {
        setError(data.message || t('common.error'));
      }
    });
  };

  const createBill = () => {
    let body = {};
    if (coupon) {
      body = { couponCode: coupon.code };
    } else if (guestGroup && groupOn) {
      body = { useGroupDiscount: true };
    } else if (discountMode !== 'none') {
      const value = parseAmount(discountValue);
      if (Number.isNaN(value) || value < 0) { setError(t('bill.badDiscount')); return; }
      body = discountMode === 'percent' ? { discountPercent: value } : { discountAmount: value };
      if (discountOn) {
        const reason = discountReason.trim();
        if (reason.length < 3 || reason.length > 100) { setError(t('catDisc.reasonNeeded')); return; }
        body = { ...body, discountCategoryId: Number(discountOn), discountReason: reason };
      }
    }
    if (discountPin && pin.trim()) body = { ...body, approverPin: pin.trim() };
    if (bogoFree > 0) body = { ...body, applyBuyOneGetOne: bogoOn };
    // CHG1b: an empty field keeps the outlet's usual charge; 0 removes it from this bill.
    const chargeFields = [];
    if (orderType === 'Takeaway' || orderType === 'Delivery') chargeFields.push(['packingCharge', packingCharge, 500]);
    if (orderType === 'Delivery') chargeFields.push(['deliveryCharge', deliveryCharge, 1000]);
    for (const [key, raw, max] of chargeFields) {
      if (raw.trim() === '') continue;
      const value = parseAmount(raw);
      if (Number.isNaN(value) || value < 0 || value > max) { setError(t('bill.badCharge')); return; }
      body = { ...body, [key]: value };
    }
    run(async () => {
      const { res, data } = await postJson(`/api/orders/${orderId}/bill`, body);
      if (res.ok) {
        showBill(data);
        onChanged?.();
      } else if (res.status === 409 && data.code === 'already-billed') {
        await load();
      } else if (res.status === 403 && (data.code === 'pin-required' || data.code === 'wrong-pin')) {
        // The discount is above what a cashier may give alone.
        setDiscountPin(true);
        setError(data.code === 'pin-required' ? t('approval.pinDiscount') : (data.message || t('common.error')));
      } else {
        setError(data.message === MIXED_GST_MESSAGE ? t('bill.mixedGst') : (data.message || t('common.error')));
      }
    });
  };

  const due = bill ? Number(bill.amountDue) : 0;
  // DUE2 (owner, 24 Dec 2026): after Put on due the window is finished. The payment shows again only when the guest pays now.
  const payLater = bill?.status === 'Unpaid' && due > 0 && Boolean(bill.dueCustomerId) && paysNow !== bill.id;
  const amountValue = parseAmount(amount);
  const tenderedValue = parseAmount(tendered);
  const hasValidAmount = !Number.isNaN(amountValue) && amountValue > 0;
  const cashGiven = method === 'Cash' && tendered.trim() !== '';
  const cashTooLow = method === 'Cash' && cashGiven && hasValidAmount && (Number.isNaN(tenderedValue) || tenderedValue < amountValue);
  const cashNotes = method === 'Cash' && hasValidAmount ? quickCashNotes(amountValue) : [];
  const change = method === 'Cash' && hasValidAmount
    ? (!cashGiven ? 0 : (!Number.isNaN(tenderedValue) && tenderedValue >= amountValue ? tenderedValue - amountValue : null))
    : null;

  const pay = () => {
    if (Number.isNaN(amountValue) || amountValue <= 0) { setError(t('bill.enterAmount')); return; }
    if (amountValue > due) { setError(t('bill.tooMuch', { due: formatMoney(due) })); return; }
    if (cashGiven && (Number.isNaN(tenderedValue) || tenderedValue < amountValue)) { setError(t('bill.cashTooLow')); return; }
    run(async () => {
      const { res, data } = await postJson(`/api/bills/${bill.id}/payments`, {
        method,
        amount: amountValue,
        tendered: method === 'Cash' ? (cashGiven ? tenderedValue : amountValue) : null,
        reference: method !== 'Cash' && reference.trim() ? reference.trim() : null,
        version: bill.version,
      });
      if (res.ok) {
        showBill(data);
        onChanged?.();
        if (data.status === 'Paid') showToast(t('bill.paidToast', { number: data.invoiceNumber }));
      } else if (res.status === 409) {
        setError(t('pos.conflict'));
        await load();
      } else {
        setError(data.message || t('common.error'));
      }
    });
  };

  // BILL2 (Mahesh, 13 Dec 2026): Shift+C / Shift+U or the Paid exactly buttons record the whole amount due in one step,
  // in cash (cash received = the amount, nothing to give back) or by UPI, with the same server checks as Record payment.
  // PAYFIX1: a payment taken as Cash was UPI, or the other way round. Answers the message to show, or nothing when it worked.
  const changeMethod = async (p, typed) => {
    const { res, data } = await postJson(`/api/bills/${bill.id}/payments/${p.id}/method`, { method: p.method === 'Cash' ? 'Upi' : 'Cash', version: bill.version, approverPin: typed });
    if (!res.ok) return data?.message || t('common.error');
    showBill(data);
    onChanged?.();
    showToast(t('payFix.done'));
    return '';
  };

  const payExact = (m) => {
    if (!bill || bill.status !== 'Unpaid' || !(due > 0)) return;
    run(async () => {
      const { res, data } = await postJson(`/api/bills/${bill.id}/payments`, {
        method: m,
        amount: due,
        tendered: m === 'Cash' ? due : null,
        reference: m !== 'Cash' && reference.trim() ? reference.trim() : null,
        version: bill.version,
      });
      if (res.ok) {
        showBill(data);
        onChanged?.();
        if (data.status === 'Paid') showToast(t('bill.paidToast', { number: data.invoiceNumber }));
      } else if (res.status === 409) {
        setError(t('pos.conflict'));
        await load();
      } else {
        setError(data.message || t('common.error'));
      }
    });
  };

  // Guest a few rupees short and no coins: close the bill by waiving what is left (the server checks the outlet's limit).
  const waive = () => run(async () => {
    const { res, data } = await postJson(`/api/bills/${bill.id}/payments`, { method: 'Waived', amount: due, tendered: null, reference: null, version: bill.version });
    if (res.ok) {
      showBill(data);
      onChanged?.();
      if (data.status === 'Paid') showToast(t('bill.paidToast', { number: data.invoiceNumber }));
    } else if (res.status === 409) {
      setError(t('pos.conflict'));
      await load();
    } else {
      setError(data.message || t('common.error'));
    }
  });

  // The guest pays part of the bill with loyalty points (rupees worth of whole points; the server checks the balance).
  const payWithPoints = (value) => run(async () => {
    const { res, data } = await postJson(`/api/bills/${bill.id}/payments`, { method: 'Points', amount: value, tendered: null, reference: null, version: bill.version });
    if (res.ok) {
      showBill(data);
      onChanged?.();
      if (data.status === 'Paid') showToast(t('bill.paidToast', { number: data.invoiceNumber }));
    } else if (res.status === 409) {
      setError(t('pos.conflict'));
      await load();
    } else {
      setError(data.message || t('common.error'));
    }
  });

  const confirmVoid = () => {
    if (!voidReason.trim()) { setError(t('bill.voidReasonRequired')); return; }
    if (!isApprover && !pin.trim()) { setError(t('approval.pinRequired')); return; }
    run(async () => {
      const { res, data } = await postJson(`/api/bills/${bill.id}/void`,
        { reason: voidReason.trim(), version: bill.version, ...(isApprover ? {} : { approverPin: pin.trim() }) });
      if (res.ok) {
        showToast(t('bill.voidedToast', { number: bill.invoiceNumber }));
        setBill(null);
        setVoiding(false);
        setVoidReason('');
        setPin('');
        setStage('create');
        onChanged?.();
      } else if (res.status === 409) {
        setError(t('pos.conflict'));
        await load();
      } else {
        setError(data.message || t('common.error'));
      }
    });
  };

  const openPrint = () => printDocument({ kind: 'bill', id: bill.id, showToast, t });

  // Printing a bill again needs a manager PIN when a cashier does it.
  const printBill = () => {
    if (Number(bill.printCount ?? 0) > 0 && !isApprover && reprintNeedsPin) { setAskReprint(true); setError(''); return; }
    openPrint();
  };

  const approveReprint = () => {
    if (!pin.trim()) { setError(t('approval.pinRequired')); return; }
    run(async () => {
      const { res, data } = await postJson('/api/approvals', { pin: pin.trim(), action: 'reprint', billId: bill.id });
      if (res.ok) {
        setAskReprint(false);
        setPin('');
        openPrint();
      } else {
        setError(data.message || t('common.error'));
      }
    });
  };

  const creditDone = (note) => {
    setCrediting(false);
    showToast(t('credit.createdToast', { number: note.number }));
    printDocument({ kind: 'credit-note', id: note.id, showToast, t });
    onChanged?.();
    load();
  };

  // GST1a2: the saved customer GST details come back as the whole bill.
  const buyerSaved = (saved) => {
    showBill(saved);
    showToast(t('bill.buyer.saved'));
    onChanged?.();
  };

  const openWhatsApp = (targetBill) => {
    const billLink = targetBill?.shareToken ? `${publicSite()}/bill/${targetBill.shareToken}` : null;
    window.open(billWhatsAppUrl(targetBill, t, feedbackLink, billLink), '_blank', 'noopener');
  };

  const handleWhatsAppClick = () => {
    if (whatsAppNumber(bill.customerPhone)) {
      openWhatsApp(bill);
      return;
    }
    setWaPhone('');
    setWaError('');
    setAskWhatsApp(true);
  };

  const sendWhatsAppWithNumber = async () => {
    const cleaned = cleanIndianMobile(waPhone);
    if (!cleaned) {
      setWaError(t('bill.badMobile'));
      return;
    }
    const updated = { ...bill, customerPhone: cleaned };
    openWhatsApp(updated);
    setBill(updated);
    setAskWhatsApp(false);
    try {
      const res = await fetch(`/api/bills/${bill.id}/customer-phone`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleaned }),
      });
      if (res.ok) {
        setBill(await res.json());
        onChanged?.();
      }
    } catch {
      // WhatsApp chat already opened; local bill keeps the cleaned number for this window.
    }
  };

  // KEY1b (Mahesh, 11 Dec): C Cash, U UPI, a digit starts Cash received, Enter = the main button of what is open, P Print,
  // W WhatsApp, D discount (before the bill is made), Esc closes. Each key runs the same function as its button and only
  // when that button is on screen; the WhatsApp number, void, reprint PIN and credit note parts take only Enter and Esc.
  const payOpen = stage === 'pay' && bill?.status === 'Unpaid' && due > 0 && !payLater;
  const hints = hintsOn();
  const mainKey = () => {
    if (askWhatsApp) { sendWhatsAppWithNumber(); return true; }
    if (askReprint && bill) { void approveReprint(); return true; }
    if (voiding) { confirmVoid(); return true; }
    if (stage === 'create') { createBill(); return true; }
    if (payOpen && !cashTooLow) { pay(); return true; }
    return false;
  };
  const billKeys = {
    main: mainKey,
    cash: () => { if (!payOpen) return false; setMethod('Cash'); return true; },
    upi: () => { if (!payOpen) return false; setMethod('Upi'); return true; },
    cashExact: () => { if (!payOpen) return false; payExact('Cash'); return true; },
    upiExact: () => { if (!payOpen) return false; payExact('Upi'); return true; },
    print: () => { if (stage !== 'pay' || !bill) return false; printBill(); return true; },
    whatsapp: () => { if (stage !== 'pay' || !bill || bill.status === 'Void') return false; handleWhatsAppClick(); return true; },
    discount: () => {
      if (stage !== 'create' || offerOn) return false;
      if (discountMode === 'none') setDiscountMode('amount');
      setFocusField('bill-discount');
      return true;
    },
  };
  const typeCash = (digit) => {
    const box = payOpen && method === 'Cash' ? document.getElementById('bill-tendered') : null;
    if (!box) return false;
    box.focus();
    setTendered(digit);
    setError('');
    return true;
  };
  keyRef.current = (e) => {
    // Enter held down after Make bill must not record the payment too.
    if (e.repeat && e.key === 'Enter') { e.preventDefault(); return; }
    const action = billKeyAction(e);
    if (!action) return;
    if (action === 'close') {
      if (askWhatsApp) setAskWhatsApp(false);
      else onClose?.();
      return;
    }
    if (busy || crediting) return;
    if ((askWhatsApp || voiding || askReprint) && action !== 'main') return;
    const done = action.startsWith('digit:') ? typeCash(action.slice('digit:'.length)) : billKeys[action]?.() === true;
    if (done) e.preventDefault();
  };

  return (
    <>
    <div className="pos-overlay">
      <div ref={dialogRef} tabIndex={-1} className="pos-dialog pos-bill-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="bill-title">
        <DialogHeader id="bill-title" title={bill ? t('bill.titleNumber', { number: bill.invoiceNumber }) : t('bill.title')} onClose={onClose} />

        {stage === 'loading' && <StateMessage kind="loading" />}
        {stage === 'error' && <StateMessage kind="error" onRetry={load} />}

        {stage === 'create' && (
          <>
            <BillOffers orderId={orderId} showCoupon={couponsOn} coupon={coupon} group={guestGroup} groupOn={groupOn}
              onCoupon={(c) => { setCoupon(c); if (c) { setGroupOn(false); setDiscountMode('none'); } }}
              onGroupOn={(on) => { setGroupOn(on); if (on) setDiscountMode('none'); }} />
            <fieldset>
              <legend className="form-label">{t('bill.discount')}</legend>
              <div className="pos-bill-choices">
                {(offerOn ? ['none'] : ['none', 'percent', 'amount']).map((mode) => (
                  <label key={mode} className="pos-bill-choice">
                    <input type="radio" name="bill-discount-mode" checked={discountMode === mode} onChange={() => setDiscountMode(mode)} />
                    {t(`bill.discount.${mode}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            {discountMode !== 'none' && !offerOn && (
              <div>
                <label htmlFor="bill-discount" className="form-label">{t(`bill.discountValue.${discountMode}`)}</label>
                <input id="bill-discount" className="form-control" inputMode="decimal" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
                {discountCats.length > 0 && (
                  <>
                    <label htmlFor="bill-discount-on" className="form-label mt-2">{t('catDisc.on')}</label>
                    <select id="bill-discount-on" className="form-select" value={discountOn} onChange={(e) => setDiscountOn(e.target.value)}>
                      <option value="">{t('catDisc.wholeBill')}</option>
                      {discountCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </>
                )}
                {discountOn && (
                  <>
                    <label htmlFor="bill-discount-reason" className="form-label mt-2">{t('catDisc.reason')}</label>
                    <input id="bill-discount-reason" className="form-control" maxLength={100} autoComplete="off" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
                  </>
                )}
              </div>
            )}
            {discountPin && (
              <div>
                <label htmlFor="bill-discount-pin" className="form-label">{t('approval.pin')}</label>
                <input id="bill-discount-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control"
                  style={{ WebkitTextSecurity: 'disc' }} data-lpignore="true" data-1p-ignore="true" value={pin} onChange={(e) => setPin(e.target.value)} />
              </div>
            )}
            {(orderType === 'Takeaway' || orderType === 'Delivery') && (
              <div>
                <div className="row g-2">
                  <div className="col">
                    <label htmlFor="bill-packing" className="form-label">{t('bill.packingCharge')}</label>
                    <input id="bill-packing" className="form-control" inputMode="decimal" placeholder={t('bill.usualCharge')}
                      value={packingCharge} onChange={(e) => setPackingCharge(e.target.value)} />
                  </div>
                  {orderType === 'Delivery' && (
                    <div className="col">
                      <label htmlFor="bill-delivery" className="form-label">{t('bill.deliveryCharge')}</label>
                      <input id="bill-delivery" className="form-control" inputMode="decimal" placeholder={t('bill.usualCharge')}
                        value={deliveryCharge} onChange={(e) => setDeliveryCharge(e.target.value)} />
                    </div>
                  )}
                </div>
                <div className="form-text">{t('bill.chargeHint')}</div>
              </div>
            )}
            {/* BOGO1b: the owner's offer in one tap; the server works out the free pieces again when it makes the bill */}
            {bogoFree > 0 && (
              <button type="button" className={`btn ${bogoOn ? 'btn-success' : 'btn-outline-success'} align-self-start`} data-testid="bill-bogo"
                aria-pressed={bogoOn} onClick={() => setBogoOn((on) => !on)}>
                <Icon name="tags" className="me-1" />{t('bogo.button', { count: bogoFree })}
              </button>
            )}
            {/* ADDITEM1 + COMP1b */}
            {!comping && !addingItems && (
              <div className="d-flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline-primary" data-testid="bill-add-items" onClick={() => setAddingItems(true)}>
                  <Icon name="plus" className="me-1" />{t('quickAdd.button')}
                </button>
                {canComplimentary(roles) && (
                  <button type="button" className="btn btn-outline-secondary" data-testid="bill-comp" onClick={() => setComping(true)}>
                    <Icon name="gift" className="me-1" />{t('comp.button')}
                  </button>
                )}
              </div>
            )}
            {addingItems && (
              <QuickAddItemsPanel orderId={orderId} onCancel={() => setAddingItems(false)}
                onDone={(_, count) => { setAddingItems(false); showToast(t('quickAdd.done', { count })); void load(); onChanged?.(); }} />
            )}
            {comping && (
              <ComplimentaryPanel orderId={orderId} needsPin={!isApprover} onCancel={() => setComping(false)}
                onDone={() => { setComping(false); showToast(t('comp.done')); void load(); onChanged?.(); }} />
            )}
            <button type="button" className="btn btn-primary pos-bill-main" disabled={busy || comping || addingItems} onClick={createBill}>{t('bill.make')}</button>
          </>
        )}

        {stage === 'pay' && bill && (
          // BILLUI6 (24 Dec 2026): the bill on the left and the payment on the right, from a tablet up. On a phone one column:
          // the bill, the payment, then the extra actions.
          <div className="pos-bill-cols">
            <div className="pos-bill-left">
            <BillSummary bill={bill} due={due} t={t} />

            {/* BILLUI1 (Mahesh, 19 Dec 2026): the bill window was cluttered. The extra actions (complimentary, split, tip,
                customer GST, pay later, waive) sit together as one row of small buttons; an opened form takes the full width. */}
            {bill.status !== 'Void' && (
              <div className="pos-bill-extras" data-testid="bill-extras">
                {bill.status === 'Unpaid' && !payLater && (bill.payments ?? []).length === 0 && (
                  <>
                    {!comping && !addingItems && (
                      <button type="button" className="btn btn-outline-primary align-self-start" data-testid="bill-add-items" onClick={() => setAddingItems(true)}>
                        <Icon name="plus" className="me-1" />{t('quickAdd.button')}
                      </button>
                    )}
                    {canComplimentary(roles) && !comping && !addingItems && (
                      <button type="button" className="btn btn-outline-secondary align-self-start" data-testid="bill-comp" onClick={() => setComping(true)}>
                        <Icon name="gift" className="me-1" />{t('comp.button')}
                      </button>
                    )}
                    {addingItems && (
                      <QuickAddItemsPanel orderId={orderId} onCancel={() => setAddingItems(false)}
                        onDone={(_, count) => { setAddingItems(false); showToast(t('quickAdd.done', { count })); void load(); onChanged?.(); }} />
                    )}
                    {comping && (
                      <ComplimentaryPanel orderId={orderId} needsPin={!isApprover} onCancel={() => setComping(false)}
                        onDone={() => { setComping(false); showToast(t('comp.done')); void load(); onChanged?.(); }} />
                    )}
                  </>
                )}
                {bill.status === 'Unpaid' && due > 0 && !payLater && (
                  <SplitSharesPanel key={`split-${bill.id}`} bill={bill} busy={busy} onConflict={load}
                    onPaid={(data) => { showBill(data); onChanged?.(); if (data.status === 'Paid') showToast(t('bill.paidToast', { number: data.invoiceNumber })); }} />
                )}
                {has('tips') && (tipOpen ? (
                  <div className="pos-bill-tip d-flex flex-column gap-2">
                    <div className="d-flex gap-2 flex-wrap">
                      <div className="flex-grow-1">
                        <label htmlFor="tip-amount" className="form-label">{t('tips.amount')}</label>
                        <input id="tip-amount" className="form-control" inputMode="decimal" autoComplete="off" value={tipAmount} onChange={(e) => setTipAmount(e.target.value)} />
                      </div>
                      <div className="flex-grow-1">
                        <label htmlFor="tip-method" className="form-label">{t('tips.method')}</label>
                        <select id="tip-method" className="form-select" value={tipMethod} onChange={(e) => setTipMethod(e.target.value)}>
                          {METHODS.map((m) => <option key={m} value={m}>{t(`bill.method.${m}`)}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="tip-waiter" className="form-label">{t('tips.waiter')}</label>
                      <input id="tip-waiter" className="form-control" maxLength={100} autoComplete="off" placeholder={t('tips.waiterHint')}
                        value={tipWaiter} onChange={(e) => setTipWaiter(e.target.value)} />
                    </div>
                    <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={saveTip}>{t('tips.save')}</button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-outline-secondary" onClick={() => setTipOpen(true)}>{t('tips.add')}</button>
                ))}
                <BuyerGstForm key={`gst-${bill.id}`} bill={bill} busy={busy} onSaved={buyerSaved} />
                {/* DUE1b: pay later for a regular guest */}
                <DueSection bill={bill} due={due} isApprover={isApprover}
                  onDone={(data) => { showBill(data); onChanged?.(); showToast(t('due.done')); }} />
                {bill.status === 'Unpaid' && due > 0 && due <= smallChangeLimit && (bill.payments ?? []).some((p) => p.method !== 'Waived') && (
                  <button type="button" className="btn btn-outline-secondary align-self-start" disabled={busy} onClick={waive}>
                    {t('bill.waive', { amount: formatMoney(due) })}
                  </button>
                )}
              </div>
            )}
            </div>
            <div className="pos-bill-right">
            {(bill.payments ?? []).length > 0 && (
              <ul className="pos-bill-payments">
                {bill.payments.map((p) => (
                  <li key={p.id}>{t(`bill.method.${p.method}`)} {formatMoney(p.amount)}{p.change ? ` (${t('bill.changeGiven', { amount: formatMoney(p.change) })})` : ''}
                    {bill.status !== 'Void' && ['Cash', 'Upi'].includes(p.method) && <PaymentFix amount={p.amount} to={p.method === 'Cash' ? 'Upi' : 'Cash'} save={(typed) => changeMethod(p, typed)} />}</li>
                ))}
              </ul>
            )}

            {bill.status === 'Paid' && <p className="pos-bill-paid" role="status">{t('bill.paid')}</p>}
            {/* DONE1: finish a paid order here, printed or not */}
            {bill.status === 'Paid' && <OrderDoneButton orderId={orderId} onDone={() => { onChanged?.(); onClose?.(); }} />}
            {bill.status !== 'Void' && bill.customerPhone && (
              <LoyaltyPanel phone={bill.customerPhone} name={bill.customerName} due={due} canUse={bill.status === 'Unpaid' && due > 0 && !payLater}
                busy={busy} refreshKey={bill.version} onUse={payWithPoints} />
            )}
            {payLater && (
              <div className="pos-bill-later" data-testid="bill-pay-later">
                <p className="pos-bill-later-title mb-0" role="status">{t('due.laterTitle', { amount: formatMoney(due) })}</p>
                <p className="mb-0">{t('due.laterText')}</p>
                <OrderDoneButton orderId={orderId} onDone={() => { onChanged?.(); onClose?.(); }} />
                <button type="button" className="btn btn-outline-secondary" onClick={() => setPaysNow(bill.id)}>{t('due.paysNow')}</button>
              </div>
            )}
            {/* BILLUI1: taking the payment in one box: method, one-tap exact amount, amount and cash side by side. */}
            {bill.status === 'Unpaid' && due > 0 && !payLater && (
              <div className="pos-bill-pay" data-testid="bill-pay">
                <div className="pos-bill-choices pos-bill-methods" role="group" aria-label={t('bill.method')}>
                  {METHODS.map((m) => (
                    <button key={m} type="button" className="pos-chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{t(`bill.method.${m}`)}</button>
                  ))}
                </div>
                <div className="pos-bill-choices pos-bill-exact" role="group" aria-label={t('bill.exactGroup')}>
                  <button type="button" className="btn btn-outline-success btn-sm bill-exact-cash" disabled={busy} onClick={() => payExact('Cash')}>
                    {t('bill.exactCash', { amount: formatMoney(due) })}
                    {hints && <kbd className="pos-key-hint" aria-hidden="true">Shift+C</kbd>}
                  </button>
                  <button type="button" className="btn btn-outline-success btn-sm bill-exact-upi" disabled={busy} onClick={() => payExact('Upi')}>
                    {t('bill.exactUpi', { amount: formatMoney(due) })}
                    {hints && <kbd className="pos-key-hint" aria-hidden="true">Shift+U</kbd>}
                  </button>
                </div>
                <div className="pos-bill-amounts">
                  <div>
                    <label htmlFor="bill-amount" className="form-label">{t('bill.amount')}</label>
                    <input id="bill-amount" className="form-control" autoComplete="off" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </div>
                  {method === 'Cash' && (
                    <div>
                      <label htmlFor="bill-tendered" className="form-label">{t('bill.tendered')}</label>
                      <input
                        id="bill-tendered"
                        data-first=""
                        className="form-control"
                        autoComplete="off"
                        inputMode="decimal"
                        placeholder={t('bill.exactAmount')}
                        value={tendered}
                        onChange={(e) => { setTendered(e.target.value); setError(''); }}
                      />
                    </div>
                  )}
                </div>
                {method === 'Cash' && hasValidAmount && (
                  <div className="pos-bill-choices pos-bill-notes" role="group" aria-label={t('bill.quickCash')}>
                    <button
                      type="button"
                      className="pos-chip"
                      aria-pressed={cashGiven && tenderedValue === amountValue}
                      onClick={() => { setTendered(String(amountValue)); setError(''); }}
                    >
                      {t('bill.exact')}
                    </button>
                    {cashNotes.map((note) => (
                      <button
                        key={note}
                        type="button"
                        className="pos-chip"
                        aria-pressed={cashGiven && tenderedValue === note}
                        onClick={() => { setTendered(String(note)); setError(''); }}
                      >
                        {`₹${note.toLocaleString('en-IN')}`}
                      </button>
                    ))}
                  </div>
                )}
                {method === 'Cash' && cashTooLow && <p className="text-danger mb-0" role="alert">{t('bill.cashTooLow')}</p>}
                {method === 'Cash' && change !== null && <p className="pos-bill-change mb-0">{t('bill.change', { amount: formatMoney(change) })}</p>}
                {method === 'Upi' && (upiReady
                  ? <img className="pos-bill-qr" src={`/api/bills/${bill.id}/upi-qr.svg?due=${due}`} alt={t('bill.scanQr')} />
                  : <p className="pos-hint mb-0">{t('bill.noUpi')}</p>)}
                {method !== 'Cash' && (
                  <div>
                    <label htmlFor="bill-reference" className="form-label">{t('bill.reference')}</label>
                    <input id="bill-reference" className="form-control" autoComplete="off" maxLength={40} value={reference} onChange={(e) => setReference(e.target.value)} />
                  </div>
                )}
                <button type="button" className="btn btn-primary pos-bill-main" data-first="" disabled={busy || cashTooLow} onClick={pay}>{t('bill.record')}</button>
              </div>
            )}

            {voiding && (
              <div>
                <label htmlFor="bill-void-reason" className="form-label">{t('bill.voidReason')}</label>
                <input id="bill-void-reason" className="form-control" autoComplete="off" maxLength={200} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
                {!isApprover && (
                  <>
                    <label htmlFor="bill-void-pin" className="form-label mt-2">{t('approval.pin')}</label>
                    <input id="bill-void-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control" style={{ WebkitTextSecurity: 'disc' }} data-lpignore="true" data-1p-ignore="true"
                      value={pin} onChange={(e) => setPin(e.target.value)} />
                  </>
                )}
                <button type="button" className="btn btn-danger mt-2" disabled={busy} onClick={confirmVoid}>{t('bill.voidConfirm')}</button>
              </div>
            )}
            </div>
          </div>
        )}

        {askReprint && bill && (
          <div>
            <label htmlFor="bill-reprint-pin" className="form-label">{t('approval.pinReprint')}</label>
            <input id="bill-reprint-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control" style={{ WebkitTextSecurity: 'disc' }} data-lpignore="true" data-1p-ignore="true"
              value={pin} onChange={(e) => setPin(e.target.value)} />
            <button type="button" className="btn btn-primary mt-2" disabled={busy} onClick={approveReprint}>{t('approval.approve')}</button>
          </div>
        )}
        {crediting && bill && <CreditNoteForm bill={bill} needPin={!isApprover} onDone={creditDone} onCancel={() => setCrediting(false)} />}

        {error && <p className="text-danger mb-0" role="alert">{error}</p>}

        <div className="pos-dialog-actions mt-0">
          {stage === 'pay' && bill && !bill.creditedAt && !voiding && (
            <button type="button" className="btn btn-outline-danger" onClick={() => { setVoiding(true); setError(''); }}>{t('bill.void')}</button>
          )}
          {stage === 'pay' && bill && <button type="button" className="btn btn-outline-primary" data-first={payOpen ? undefined : ''} onClick={printBill}>{t('bill.print')}</button>}
          {stage === 'pay' && bill && bill.status !== 'Void' && (
            <button type="button" className="btn btn-outline-success" onClick={handleWhatsAppClick}>{t('bill.whatsapp')}</button>
          )}
          {stage === 'pay' && bill && !bill.creditedAt && !crediting && has('credit-notes') && (
            <button type="button" className="btn btn-outline-secondary" onClick={() => { setCrediting(true); setError(''); }}>{t('credit.button')}</button>
          )}
          <button type="button" className="btn btn-outline-secondary" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>
    {askWhatsApp && (
      <div className="pos-overlay">
        <div className="pos-dialog pos-bill-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="wa-phone-title">
          <DialogHeader id="wa-phone-title" title={t('bill.whatsappNumberTitle')} onClose={() => setAskWhatsApp(false)} />
          <div>
            <label htmlFor="wa-phone-input" className="form-label">{t('bill.whatsappNumberTitle')}</label>
            <input
              id="wa-phone-input"
              className="form-control"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder={t('bill.whatsappNumberHint')}
              value={waPhone}
              onChange={(e) => { setWaPhone(e.target.value); setWaError(''); }}
            />
            <p className="pos-hint mt-2 mb-0">{t('share.pressSend')}</p>
            {waError && <p className="text-danger mt-2 mb-0" role="alert">{waError}</p>}
          </div>
          <div className="pos-dialog-actions mt-0">
            <button type="button" className="btn btn-success" onClick={sendWhatsAppWithNumber}>{t('bill.whatsappSend')}</button>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setAskWhatsApp(false)}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
