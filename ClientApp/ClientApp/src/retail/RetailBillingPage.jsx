import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import StateMessage from '../ui/StateMessage';
import FormDialog from '../ui/FormDialog';
import { send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import { onPhoneAlone } from '../phone/where';
import RetailReceipt from './RetailReceipt';
import RetailPaymentFix from './RetailPaymentFix';
import { autoPrintRetailBill, printRetailReceipt } from './printReceipt';
import RetailKeyBar from './RetailKeyBar';
import RetailScanBox from './RetailScanBox';
import RetailTillInfo from './RetailTillInfo';
import { counterKey, moveLine } from './retailKeys';
import { moveRow, stepQuantity } from './retailQuantity';
import { watchScanner } from './retailScanner';
import CameraScan, { cameraIsOpen } from './CameraScan';
import RetailCashNotes from './RetailCashNotes';
import { cashNotes } from './retailCash';
import RetailSplitter from './RetailSplitter';
import { readLayout, saveLayout } from './tillLayout';
import {
  addLine, addProblem, billTotals, isLoose, isQuote, lineTotal, linesFromBill, parseScan, paymentCheck, pricesFromQuote, quantityProblem, requestLines, restOnKhata,
} from './retailBill';
import { offersByProduct, withOffers } from './retailOffers';
import { billVoid, lineVoid, pinOf } from './retailVoids';
import { billMessage, idleMessage, openDisplayChannel, paidMessage, payMessage } from './customerDisplay';
import RetailEBill from './RetailEBill';
import { isScaleCode } from './retailScale';
import './retail.css';

// RTL04 (Mahesh, 15 Dec 2026): the grocery counter. The cashier scans (a USB or Bluetooth scanner types the code and
// presses Enter), types a short code, or types a name; "2*code" or "0.750*code" sets the quantity. The same product
// again adds to its line. Payment is cash and/or UPI only. A bill can be held while the next customer is served.
const KEEPERS = ['admin', 'manager'];

export default function RetailBillingPage() {
  const t = useT();
  const { showToast } = useToast();
  const auth = useAuth();
  const keeper = (auth?.user?.roles ?? []).some((r) => KEEPERS.includes(r));
  const scanRef = useRef(null);
  const [state, setState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [discounts, setDiscounts] = useState([]);
  const [store, setStore] = useState(null);
  const [scan, setScan] = useState('');
  const [lines, setLines] = useState([]);
  const [discountId, setDiscountId] = useState('');
  const [heldSaleId, setHeldSaleId] = useState(null);
  // GROCUI2: the line the keys work on (F3, Delete); the last scanned one until the arrow keys pick another.
  const [currentId, setCurrentId] = useState(null);
  const [message, setMessage] = useState('');
  const [heldCount, setHeldCount] = useState(0);
  const [heldList, setHeldList] = useState(null);
  const [payOpen, setPayOpen] = useState(false);
  const [cash, setCash] = useState('');
  const [upi, setUpi] = useState('');
  // RTL08e: khata customers, read when the pay dialog opens; an empty list means khata is off for this shop.
  const [khataCustomers, setKhataCustomers] = useState([]);
  const [khataFailed, setKhataFailed] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [khata, setKhata] = useState('');
  const [payError, setPayError] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
  // RTL11c: the offers that are on, by product id. Without them the counter shows full prices; the server prices the bill anyway.
  const [offers, setOffers] = useState({});
  // GAP01b: the total the server gave when Take payment was pressed (null: the counter's own total), a note when prices
  // moved since the items were scanned, and the optional name typed for a held bill.
  const [payTotal, setPayTotal] = useState(null);
  const [priceNote, setPriceNote] = useState('');
  const [holdName, setHoldName] = useState('');
  // P6-01b: { shiftsRequired, shift } of the signed-in cashier (null when it could not be read: the counter works as before).
  const [shiftInfo, setShiftInfo] = useState(null);
  // P6-02b: the counter settings (voidPinRequired: taking things off a bill needs a manager PIN from a cashier), and the
  // PIN window: { kind: 'line' | 'bill' | 'held', productId, heldId, title } while it is open.
  const [counterSettings, setCounterSettings] = useState(null);
  const [approval, setApproval] = useState(null);
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [approvalError, setApprovalError] = useState('');
  // P6-03b: the customer screen (another window on this computer) follows the bill; the last message is sent again when
  // that window opens. ebillPhone: a khata customer's number, filled in under the paid bill for the e-bill.
  const displayRef = useRef(null);
  const lastShownRef = useRef(null);
  const [ebillPhone, setEbillPhone] = useState('');

  const discount = discounts.find((d) => String(d.id) === discountId) ?? null;
  const priced = withOffers(lines, offers);
  const totals = billTotals(priced, discount);
  const toPay = payTotal ?? totals.total;
  const focusScan = () => setTimeout(() => { if (!cameraIsOpen()) scanRef.current?.focus(); }, 0);
  const voidPin = Boolean(counterSettings?.voidPinRequired);
  const shopName = store?.shopName || store?.outletName || '';
  let shown;
  if (payOpen) shown = payMessage(shopName, toPay, upi, Boolean(store?.upiReady));
  else if (lines.length > 0) shown = billMessage(priced, totals, shopName);
  else if (receipt) shown = paidMessage(shopName, receipt);
  else shown = idleMessage(shopName);
  const shownKey = JSON.stringify(shown);

  useEffect(() => {
    const channel = openDisplayChannel((message) => {
      if (message?.type === 'hello' && lastShownRef.current) channel?.send(lastShownRef.current);
    });
    displayRef.current = channel;
    return () => {
      displayRef.current = null;
      channel?.close();
    };
  }, []);

  useEffect(() => {
    const message = JSON.parse(shownKey);
    lastShownRef.current = message;
    displayRef.current?.send(message);
  }, [shownKey]);

  const openDisplay = () => {
    window.open('/retail/display', 'retail-customer-display', 'popup=yes,width=1024,height=768');
    focusScan();
  };
  const askPin = voidPin && !keeper;

  // KEY3b (23 Dec 2026): once the counter is on the screen the cursor is in the scan box. A timer alone came before the box
  // was drawn on a slow PC.
  useEffect(() => {
    if (state === 'ready') scanRef.current?.focus();
  }, [state]);

  const refreshHeld = useCallback(async () => {
    const res = await fetch('/api/retail/sales/held').catch(() => null);
    if (res?.ok) {
      const list = await res.json();
      setHeldCount(list.length);
      return list;
    }
    return null;
  }, []);

  const load = useCallback(async () => {
    try {
      const [discountRes, storeRes] = await Promise.all([fetch('/api/retail/discounts'), fetch('/api/retail/store')]);
      if (discountRes.status === 403) {
        const body = await discountRes.json().catch(() => null);
        setBlocked((body && body.message) || '');
        setState('blocked');
        return;
      }
      if (!discountRes.ok || !storeRes.ok) throw new Error('load');
      setDiscounts(await discountRes.json());
      setStore(await storeRes.json());
      const offerRes = await fetch('/api/retail/offers').catch(() => null);
      setOffers(offerRes?.ok ? offersByProduct(await offerRes.json()) : {});
      const shiftRes = await fetch('/api/retail/shifts/current').catch(() => null);
      setShiftInfo(shiftRes?.ok ? await shiftRes.json().catch(() => null) : null);
      const settingsRes = await fetch('/api/retail/settings').catch(() => null);
      setCounterSettings(settingsRes?.ok ? await settingsRes.json().catch(() => null) : null);
      await refreshHeld();
      setState('ready');
    } catch {
      setState('error');
    }
  }, [refreshHeld]);

  useEffect(() => {
    load();
  }, [load]);

  // GAP01b (Mahesh, 15 Dec 2026): the owner may change a discount or an offer while the counter is open. Reads both again
  // and returns the discounts the cashier can give now (the old list when the read fails).
  const refreshLists = async (pickedId) => {
    const [discountRes, offerRes] = await Promise.all([
      fetch('/api/retail/discounts').catch(() => null),
      fetch('/api/retail/offers').catch(() => null),
    ]);
    let list = discounts;
    const fresh = discountRes?.ok ? await discountRes.json().catch(() => null) : null;
    if (Array.isArray(fresh)) {
      list = fresh;
      setDiscounts(fresh);
      if (pickedId && !fresh.some((d) => String(d.id) === pickedId)) setDiscountId('');
    }
    const freshOffers = offerRes?.ok ? await offerRes.json().catch(() => null) : null;
    if (Array.isArray(freshOffers)) setOffers(offersByProduct(freshOffers));
    return list;
  };

  // GAP01b: the server prices the cart as it would be paid now. Answers { quote } with today's prices, { problem } with
  // the server's message (a product or discount that is gone), or {} when it can't be asked: then the counter goes on with
  // what it has, and the server prices the bill again when it is saved.
  const askQuote = async (cartLines, pickedId, heldId) => {
    try {
      const res = await send('/api/retail/sales/quote', 'POST', {
        lines: requestLines(cartLines), discountId: pickedId ? Number(pickedId) : null, heldSaleId: heldId,
      });
      const data = await res.json().catch(() => null);
      if (res.status === 400) return { problem: (data && data.message) || t('common.error') };
      return res.ok && isQuote(data) ? { quote: data } : {};
    } catch {
      return {};
    }
  };

  const add = (product, quantity) => {
    const problem = addProblem(lines, product, quantity);
    if (problem) {
      setMessage(t(problem, { name: product.name }));
      return;
    }
    setCurrentId(product.id);
    setLines((current) => addLine(current, product, quantity));
    focusScan();
  };

  // GROCUI5 (22 Dec 2026): a product picked from the list under the scan box.
  const pickFound = (product, quantity) => {
    setMessage('');
    add(product, quantity);
  };

  const onScan = (e) => {
    e.preventDefault();
    return lookUp(scan);
  };

  // GROCUI3: also called for a scan made while the cursor was somewhere else on the page.
  const lookUp = async (text) => {
    const { quantity, code } = parseScan(text);
    if (!code) return;
    setScan('');
    setMessage('');
    try {
      const res = await fetch(`/api/retail/products/code/${encodeURIComponent(code)}`);
      if (res.ok) {
        add(await res.json(), quantity);
        return;
      }
      if (res.status !== 404) throw new Error('scan');
      // P6-04b (Mahesh, 15 Dec 2026): a weighing scale's label gives the product by its PLU and the kg to bill.
      if (isScaleCode(code, counterSettings)) {
        const scaleRes = await fetch(`/api/retail/products/scale/${encodeURIComponent(code.trim())}`);
        const label = await scaleRes.json().catch(() => null);
        if (scaleRes.ok && label?.product) {
          add(label.product, Math.round(Number(label.quantity) * quantity * 1000) / 1000);
          return;
        }
        setMessage((label && label.message) || t('retail.billing.notFound', { code }));
        setScan('');
        focusScan();
        return;
      }
      const found = await fetch(`/api/retail/products?q=${encodeURIComponent(code)}`);
      const list = found.ok ? await found.json() : [];
      if (list.length === 1) add(list[0], quantity);
      else if (list.length > 1) {
        // Enter came before the list: the text goes back in the box, and the list opens under it.
        setScan((now) => (now === '' ? text : now));
        focusScan();
      }
      else {
        setMessage(t('retail.billing.notFound', { code }));
        focusScan();
      }
    } catch {
      setMessage(t('pos.networkError'));
    }
  };

  const setQuantity = (productId, text) => {
    const line = lines.find((l) => l.productId === productId);
    const quantity = Number(text);
    const problem = quantityProblem(line, quantity);
    if (problem) {
      setMessage(t(problem, { name: line.name }));
      return;
    }
    setMessage('');
    setLines((current) => current.map((l) => (l.productId === productId ? { ...l, quantity } : l)));
  };

  const dropLine = (productId) => {
    setLines((current) => current.filter((l) => l.productId !== productId));
    focusScan();
  };

  // P6-02b (Mahesh, 15 Dec 2026): when the owner asks for it, taking something off the bill is written down on the server;
  // a cashier types a manager PIN first. Answers { data } or { error } with the message to show.
  const takeOff = async (payload) => {
    const res = await send('/api/retail/voids', 'POST', payload).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (res?.ok) return { data };
    return { error: (data && data.message) || t(res ? 'common.error' : 'pos.networkError') };
  };

  const openApproval = (next) => {
    setPin('');
    setReason('');
    setApprovalError('');
    setApproval(next);
  };

  const closeApproval = () => {
    setApproval(null);
    focusScan();
  };

  const remove = async (productId) => {
    const line = priced.find((l) => l.productId === productId);
    if (voidPin && line) {
      if (askPin) {
        openApproval({ kind: 'line', productId, title: t('retail.voids.lineTitle', { name: line.name }) });
        return;
      }
      const done = await takeOff(lineVoid(line));
      if (done.error) {
        setMessage(done.error);
        return;
      }
    }
    dropLine(productId);
  };

  const clearBill = () => {
    setLines([]);
    setDiscountId('');
    setHeldSaleId(null);
    setHoldName('');
    setMessage('');
    focusScan();
  };

  // P6-02b: the Clear button. With the PIN rule on, clearing a bill with items is written down like a removed item.
  const clearPressed = async () => {
    if (voidPin && lines.length > 0) {
      if (askPin) {
        openApproval({ kind: 'bill', title: t('retail.voids.billTitle') });
        return;
      }
      const done = await takeOff(billVoid(lines, totals.total));
      if (done.error) {
        setMessage(done.error);
        return;
      }
    }
    clearBill();
  };

  const body = (extra) => ({ lines: requestLines(lines), discountId: discount ? discount.id : null, heldSaleId, ...extra });

  const hold = async () => {
    setBusy(true);
    try {
      const res = await send('/api/retail/sales', 'POST', body({ hold: true, holdName: holdName.trim() || null }));
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessage((data && data.message) || t('common.error'));
        return;
      }
      showToast(t('retail.billing.heldAs', { name: data.holdName }));
      clearBill();
      refreshHeld();
    } catch {
      setMessage(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const openHeld = async () => {
    const list = await refreshHeld();
    if (list) setHeldList(list);
    else setMessage(t('common.error'));
  };

  const resume = async (id) => {
    if (lines.length > 0) {
      setHeldList(null);
      setMessage(t('retail.billing.finishFirst'));
      return;
    }
    const res = await fetch(`/api/retail/sales/${id}`).catch(() => null);
    if (!res?.ok) {
      setMessage(t('common.error'));
      return;
    }
    const bill = await res.json();
    // GAP01b: the held bill opens with its discount (when it is still on) and at today's prices.
    let restored = linesFromBill(bill);
    const list = await refreshLists('');
    const notes = [];
    let picked = '';
    if (bill.discountId != null) {
      if (list.some((d) => d.id === bill.discountId)) picked = String(bill.discountId);
      else notes.push(t('retail.billing.heldDiscountGone'));
    }
    const answer = await askQuote(restored, picked, id);
    if (answer.problem) notes.push(answer.problem);
    if (answer.quote) {
      const fresh = pricesFromQuote(restored, answer.quote);
      restored = fresh.lines;
      if (fresh.changed) notes.push(t('retail.billing.heldPricesChanged'));
    }
    setLines(restored);
    setDiscountId(picked);
    setHeldSaleId(id);
    setHeldList(null);
    setMessage(notes.join(' '));
    focusScan();
  };

  const removeHeld = async (id) => {
    if (askPin) {
      const held = heldList?.find((h) => h.id === id);
      setHeldList(null);
      openApproval({ kind: 'held', heldId: id, title: t('retail.voids.heldTitle', { name: held?.holdName ?? '' }) });
      return;
    }
    const res = await send(`/api/retail/sales/${id}`, 'DELETE').catch(() => null);
    if (!res?.ok) {
      // GAP03b: the server's reason (for example the bill was paid at another counter), or the network message.
      const data = res ? await res.json().catch(() => null) : null;
      setMessage((data && data.message) || t(!res ? 'pos.networkError' : res.status === 404 ? 'retail.billing.heldGone' : 'common.error'));
      if (res?.status === 404 || res?.status === 409) setHeldList((await refreshHeld()) ?? []);
      return;
    }
    const list = await refreshHeld();
    setHeldList(list ?? []);
  };

  // P6-02b: the PIN window's Allow. A wrong PIN keeps the window open with the server's message.
  const approve = async () => {
    const typed = pinOf(pin);
    if (!typed) {
      setApprovalError(t('retail.voids.pinFormat'));
      return;
    }
    setBusy(true);
    setApprovalError('');
    try {
      if (approval.kind === 'held') {
        const res = await fetch(`/api/retail/sales/${approval.heldId}`, { method: 'DELETE', headers: { 'X-Manager-Pin': typed } }).catch(() => null);
        if (!res?.ok) {
          const data = res ? await res.json().catch(() => null) : null;
          const text = (data && data.message) || t(!res ? 'pos.networkError' : res.status === 404 ? 'retail.billing.heldGone' : 'common.error');
          if (res?.status === 403 || res?.status === 429 || !res) {
            setApprovalError(text);
            return;
          }
          setMessage(text);
        } else {
          showToast(t('retail.voids.heldRemoved'));
        }
        setApproval(null);
        setHeldList((await refreshHeld()) ?? []);
        return;
      }
      const line = approval.kind === 'line' ? priced.find((l) => l.productId === approval.productId) : null;
      if (approval.kind === 'line' && !line) {
        closeApproval();
        return;
      }
      const done = await takeOff(line ? lineVoid(line, typed, reason) : billVoid(lines, totals.total, typed, reason));
      if (done.error) {
        setApprovalError(done.error);
        return;
      }
      if (line) dropLine(line.productId);
      else clearBill();
      showToast(t('retail.voids.allowedBy', { name: done.data?.approvedBy ?? '' }));
      setApproval(null);
    } finally {
      setBusy(false);
    }
  };

  // GAP01b: before the pay window opens, the server prices the bill: the window asks for the server's total, and lines
  // whose price changed show today's rate. A product or discount that is gone keeps the window shut with the server's message.
  const openPay = async () => {
    setBusy(true);
    setMessage('');
    let answer;
    try {
      answer = await askQuote(lines, discountId, heldSaleId);
    } finally {
      setBusy(false);
    }
    if (answer.problem) {
      setMessage(answer.problem);
      await refreshLists(discountId);
      return;
    }
    let note = '';
    if (answer.quote) {
      const fresh = pricesFromQuote(lines, answer.quote);
      if (fresh.changed) {
        setLines(fresh.lines);
        note = t('retail.billing.pricesChanged');
      }
      await refreshLists(discountId);
    }
    setPayTotal(answer.quote ? answer.quote.total : null);
    setPriceNote(note);
    setCash('');
    setUpi('');
    setKhata('');
    setCustomerId('');
    setPayError('');
    setPayOpen(true);
    setKhataFailed(false);
    // GAP03b: a list that does not load says so in the pay window; a 404 means khata is not set up here.
    fetch('/api/retail/khata/customers')
      .then((res) => {
        if (res?.ok) return res.json();
        if (!res || res.status >= 500) setKhataFailed(true);
        return [];
      })
      .then((list) => setKhataCustomers(Array.isArray(list) ? list : []))
      .catch(() => {
        setKhataFailed(true);
        setKhataCustomers([]);
      });
  };

  const khataCustomer = khataCustomers.find((c) => String(c.id) === customerId) ?? null;
  const check = paymentCheck(toPay, cash, upi, khataCustomer ? khata : '', khataCustomer ? khataCustomer.available : 0);
  const checkText = check.problem ? t(check.problem, { amount: formatMoney(check.short ?? 0) }) : t('retail.billing.changeIs', { amount: formatMoney(check.change) });

  const pay = async () => {
    if (check.problem) {
      setPayError(checkText);
      return;
    }
    setBusy(true);
    try {
      const paid = { cash: check.cash, upi: check.upi };
      const res = await send('/api/retail/sales', 'POST', body(check.khata ? { ...paid, khata: check.khata, customerId: khataCustomer.id } : paid));
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPayError((data && data.message) || t('common.error'));
        return;
      }
      setPayOpen(false);
      setPayTotal(null);
      setEbillPhone(khataCustomer?.phone ?? '');
      setReceipt(data);
      clearBill();
      refreshHeld();
    } catch {
      setPayError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const print = () => { printRetailReceipt({ showToast, t, bill: true }); };

  // WIN1b: auto-print, as on the food POS, after the receipt is on the page.
  useEffect(() => {
    autoPrintRetailBill(receipt, auth?.user?.roles, { showToast, t });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt]);

  const newBill = () => {
    setReceipt(null);
    focusScan();
  };

  // GROCUI3: a scan reaches the bill wherever the cursor is. While a window is open (or a bill is being saved) nothing is
  // added and the cashier is told, so a barcode never becomes the cash amount.
  const scanAway = (code) => {
    if (!busy && document.querySelector('[aria-modal="true"]') === null) {
      lookUp(code);
      return;
    }
    if (payOpen && !busy) setPayError(t('retail.till.scanWait'));
    else showToast(t('retail.till.scanWait'), 'error');
  };
  const scanAwayRef = useRef(null);
  scanAwayRef.current = state === 'ready' ? scanAway : null;
  useEffect(() => watchScanner(window, { skip: (box) => box === scanRef.current, onScan: (code) => scanAwayRef.current?.(code) }), []);
  // KEY4 (23 Dec 2026): Shift+C or Shift+U in the pay window: the whole bill in cash or by UPI, and saved, in one key (the same
  // keys as on a restaurant bill). The amounts are set first; the bill is saved with them after the next draw.
  const [payWhole, setPayWhole] = useState(false);
  const payWholeRef = useRef(null);
  payWholeRef.current = payOpen && !busy ? (kind) => {
    giveCash(kind === 'c' ? toPay : '');
    if (kind === 'u') setUpi(String(toPay));
    setPayWhole(true);
  } : null;
  // GROCUI7: Shift+1 to Shift+4 take the amounts next to Customer gives; the change shows, and Enter saves.
  const payNoteRef = useRef(null);
  payNoteRef.current = payOpen && !busy ? (at) => {
    const amount = cashNotes(toPay)[at - 1];
    if (amount) giveCash(amount);
  } : null;
  useEffect(() => {
    const onKey = (e) => {
      const kind = e.key?.toLowerCase();
      const note = /^Digit([1-9])$/.exec(e.code ?? '')?.[1];
      if (!payWholeRef.current || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.repeat || (kind !== 'c' && kind !== 'u' && !note)) return;
      // In a box for words a capital C or U is a letter; an amount box never takes one.
      const box = e.target.closest?.('input, select, textarea');
      if (box && box.getAttribute('inputmode') !== 'decimal') return;
      e.preventDefault();
      if (note) payNoteRef.current(Number(note));
      else payWholeRef.current(kind);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!payWhole) return;
    setPayWhole(false);
    if (payOpen) pay();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per press, with the amounts of that press
  }, [payWhole]);

  // KEY4: Up and Down go through the held bills, Enter opens the one that is marked.
  const heldRef = useRef(null);
  const heldButtons = () => [...(heldRef.current?.querySelectorAll('li') ?? [])].map((row) => row.querySelector('button')).filter(Boolean);
  const heldOpen = heldList !== null && heldList.length > 0;
  useEffect(() => {
    if (heldOpen) heldButtons()[0]?.focus();
  }, [heldOpen]);
  const heldKeys = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...heldRef.current.querySelectorAll('li')];
    const buttons = heldButtons();
    buttons[moveRow(rows.findIndex((row) => row.contains(e.target)), buttons.length, e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  };

  const giveCash = (amount) => { setCash(String(amount)); setUpi(''); setKhata(''); setPayError(''); };

  // GROCUI7 (24 Dec 2026): the parts of the till can be made bigger or smaller; the sizes stay on this computer.
  const tillRef = useRef(null);
  const [layout, setLayout] = useState(readLayout);
  const resize = (kind, size) => {
    const next = { ...layout, [kind]: size };
    setLayout(next);
    saveLayout(next);
  };
  const measurePart = (kind) => () => {
    const till = tillRef.current;
    const part = till?.querySelector(kind === 'side' && lines.length > 0 ? '.retail-side' : receipt ? '.retail-last' : '.retail-side')?.getBoundingClientRect();
    if (!part) return null;
    const side = till.querySelector('.retail-side').getBoundingClientRect();
    return { right: part.right, bottom: part.bottom, width: part.width, height: part.height, totalWidth: till.getBoundingClientRect().width, totalHeight: part.bottom - side.top };
  };
  // The paid bill has the right side until the next customer's first item; then it is one line, and Send bill opens it again.
  const [sendOpen, setSendOpen] = useState(false);
  const paidOpen = lines.length === 0 || sendOpen;
  const paidId = receipt?.id ?? receipt?.number ?? null;
  useEffect(() => { setSendOpen(false); }, [paidId]);
  const openSend = () => {
    if (lines.length > 0) setSendOpen(true);
    setTimeout(() => document.getElementById('retail-ebill-phone')?.focus(), 0);
  };

  // GROCUI2 (22 Dec 2026): everything the key bar and the keys can do.
  const currentLine = lines.find((l) => l.productId === currentId) ?? lines[0] ?? null;
  const onBill = currentLine ? t('retail.camera.onBill', { name: currentLine.name, quantity: currentLine.quantity, total: formatMoney(toPay) }) : '';
  const cameraNote = message || onBill;
  // The marked line stays in sight when a long bill scrolls.
  const markLine = (step) => {
    const id = moveLine(lines, currentLine.productId, step);
    setCurrentId(id);
    document.querySelector(`[data-testid="retail-line-${id}"]`)?.scrollIntoView?.({ block: 'nearest' });
  };
  // KEY4: one more or one less of the marked line. The last one goes with Delete, which may need the manager PIN.
  const stepLine = (step) => {
    const next = stepQuantity(currentLine.unit, currentLine.quantity, step);
    if (step < 0 && next >= currentLine.quantity) setMessage(t('retail.till.lastOne', { name: currentLine.name }));
    else setQuantity(currentLine.productId, next);
  };
  const counter = {
    pay: () => openPay(),
    hold: () => hold(),
    held: () => openHeld(),
    reprint: () => print(),
    send: () => openSend(),
    next: () => newBill(),
    clear: () => clearPressed(),
    remove: () => remove(currentLine.productId),
    up: () => markLine(-1),
    down: () => markLine(1),
    more: () => stepLine(1),
    less: () => stepLine(-1),
    scan: () => focusScan(),
    discount: () => document.getElementById('retail-discount')?.focus(),
    quantity: () => {
      const box = document.querySelector(`[data-testid="retail-line-${currentLine.productId}"] .retail-qty`);
      box?.focus();
      box?.select();
    },
  };
  // The actions change every render, so the listener reads them from a ref. F10 empties the bill, so it asks for a second press.
  const keysRef = useRef(null);
  const clearAsked = useRef(false);
  keysRef.current = {
    counter,
    askClear: () => setMessage(t('retail.till.clearAgain')),
    state: { busy: busy || state !== 'ready', hasLines: lines.length > 0, hasDiscounts: discounts.length > 0, hasReceipt: receipt !== null, scanEmpty: scan === '' },
  };
  useEffect(() => {
    const onKey = (e) => {
      const asked = clearAsked.current;
      clearAsked.current = false;
      const keys = keysRef.current;
      const action = counterKey(e, {
        ...keys.state, windowOpen: document.querySelector('[aria-modal="true"]') !== null, inScan: e.target === scanRef.current,
      });
      if (!action) return;
      e.preventDefault();
      if (action === 'clear' && !asked) {
        clearAsked.current = true;
        keys.askClear();
        return;
      }
      keys.counter[action]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (state !== 'ready') {
    return (
      <main className="pos-page">
        <h1>{t('retail.billing.title')}</h1>
        {state === 'loading' && <StateMessage kind="loading" />}
        {state === 'error' && <StateMessage kind="error" onRetry={load} />}
        {state === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      </main>
    );
  }

  return (
    <main ref={tillRef} className={`pos-page retail-till${receipt && lines.length === 0 ? ' retail-till-paid' : ''}`}
      style={{ '--till-side': layout.side ? `${layout.side}px` : undefined, '--till-last': layout.last && paidOpen ? `${layout.last}px` : undefined }}>
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0">{t('retail.billing.title')}</h1>
        <RetailTillInfo />
        {heldSaleId && <span className="badge text-bg-warning">{t('retail.billing.resumed')}</span>}
        {!onPhoneAlone() && <button type="button" className="btn btn-outline-secondary btn-sm px-3 ms-auto" onClick={openDisplay}>{t('retail.display.open')}</button>}
      </div>

      {receipt && (
        <section className={`pos-card p-3 mb-3 retail-last${paidOpen ? '' : ' retail-last-small'}`} aria-label={t('retail.billing.lastBill')}>
          <div className="d-flex flex-wrap gap-2 align-items-center mb-2 retail-last-head">
            <strong>{t('retail.billing.paid', { number: receipt.number, amount: formatMoney(receipt.total) })}</strong>
            {Number(receipt.change) > 0 && <span className="retail-change">{t('retail.billing.changeIs', { amount: formatMoney(receipt.change) })}</span>}
            <button type="button" className="btn btn-outline-secondary px-3 ms-auto" aria-keyshortcuts="F9" onClick={print}>{t('retail.billing.print')}<kbd className="retail-key" aria-hidden="true">F9</kbd></button>
            {!paidOpen && <button type="button" className="btn btn-outline-secondary px-3" aria-keyshortcuts="Shift+F9" onClick={openSend}>{t('retail.till.sendBill')}<kbd className="retail-key" aria-hidden="true">Shift+F9</kbd></button>}
            <button type="button" className={`btn px-3 ${paidOpen ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={newBill}>{t('retail.billing.newBill')}{lines.length === 0 && <kbd className="retail-key" aria-hidden="true">Esc</kbd>}</button>
          </div>
          <RetailPaymentFix bill={receipt} onChanged={setReceipt} />
          <div hidden={!paidOpen}>
            <RetailEBill key={receipt.id ?? receipt.number} bill={receipt} store={store} phone={ebillPhone} />
          </div>
          <div className="retail-last-paper">
            <RetailReceipt bill={receipt} store={store} />
          </div>
        </section>
      )}
      <RetailSplitter kind="side" label={t('retail.till.resizeSide')} size={layout.side} onSize={(size) => resize('side', size)} measure={measurePart('side')} />
      {receipt && sendOpen && lines.length > 0 && <RetailSplitter kind="last" label={t('retail.till.resizeLast')} size={layout.last} onSize={(size) => resize('last', size)} measure={measurePart('last')} />}

      {shiftInfo?.shift && (
        <p className="pos-hint mb-2" data-testid="retail-shift-bar">
          {t('retail.shifts.openSince', { time: parseServerDate(shiftInfo.shift.openedAt)?.toLocaleTimeString('en-IN', { timeStyle: 'short' }) ?? '' })}{' '}
          <a href="/retail/shifts">{t('retail.shifts.toShift')}</a>
        </p>
      )}
      {shiftInfo?.shiftsRequired && !shiftInfo.shift && (
        <div className="alert alert-warning py-2" data-testid="retail-shift-needed">
          {t('retail.shifts.neededAtCounter')}{' '}
          <a href="/retail/shifts">{t('retail.shifts.open')}</a>
        </div>
      )}

      <div className="retail-counter">
        <section aria-label={t('retail.billing.linesTitle')}>
          <form className="retail-scan d-flex gap-2 mb-2" onSubmit={onScan}>
            <RetailScanBox inputRef={scanRef} value={scan} onChange={setScan} onPick={pickFound} />
            {/* SCAN2: a shop without a scanner uses the camera of the phone; each barcode goes on the bill like a scan. */}
            <CameraScan onScan={lookUp} note={cameraNote} />
            <button type="submit" className="btn btn-outline-secondary px-3">{t('retail.billing.add')}</button>
          </form>
          <p className="pos-hint">{t('retail.billing.scanHint')}</p>
          {message && <div className="alert alert-warning py-2" role="alert">{message}</div>}

          {/* GROCUI2: the table is always there. Line number and code are header cells of the row; the figures are its cells. */}
          <div className="pos-card table-responsive retail-lines-box">
              <table className="table align-middle retail-lines mb-0">
                <thead>
                  <tr>
                    <th className="retail-line-no" aria-label={t('retail.till.lineNo')}>#</th>
                    <th className="retail-line-code">{t('retail.till.code')}</th>
                    <th>{t('retail.billing.item')}</th>
                    <th className="num">{t('retail.billing.qty')}</th>
                    <th className="num">{t('retail.billing.mrp')}</th>
                    <th className="num">{t('retail.billing.rate')}</th>
                    <th className="num">{t('retail.billing.amount')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 && <tr className="retail-lines-empty"><td colSpan={8}>{t('retail.billing.empty')}</td></tr>}
                  {priced.map((line, index) => (
                    <tr key={line.productId} data-testid={`retail-line-${line.productId}`}
                      className={line.productId === currentLine?.productId ? 'retail-line-current' : undefined}
                      aria-current={line.productId === currentLine?.productId ? 'true' : undefined}>
                      <th scope="row" className="retail-line-no">{priced.length - index}</th>
                      <th scope="row" className="retail-line-code">{line.code ?? ''}</th>
                      <td>
                        {line.name}
                        {line.localName && <div className="pos-hint mb-0">{line.localName}</div>}
                        {line.offerSaving > 0 && (
                          <div className="retail-offer-tag" data-testid={`retail-offer-tag-${line.productId}`}>
                            {t('retail.billing.offerLine', { name: line.offerName, saving: formatMoney(line.offerSaving) })}
                          </div>
                        )}
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="form-control form-control-sm retail-qty d-inline-block"
                          aria-label={t('retail.billing.qtyOf', { name: line.name })}
                          min={isLoose(line.unit) ? 0.001 : 1}
                          step={isLoose(line.unit) ? 0.001 : 1}
                          value={line.quantity}
                          onChange={(e) => setQuantity(line.productId, e.target.value)}
                          onFocus={() => setCurrentId(line.productId)}
                          onKeyDown={(e) => { if (e.key === 'Enter') focusScan(); }}
                        />
                      </td>
                      <td className="num">{formatMoney(line.mrp)}</td>
                      <td className="num">{formatMoney(line.price)}</td>
                      <td className="num fw-semibold">{formatMoney(lineTotal(line))}</td>
                      <td className="text-end">
                        <button type="button" className="btn btn-outline-danger btn-sm px-2" aria-label={t('retail.billing.remove', { name: line.name })} onClick={() => remove(line.productId)}>×</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
          </div>
        </section>

        <aside className="retail-side pos-card p-3" aria-label={t('retail.billing.totalsTitle')}>
          <dl className="mb-2">
            <div><dt>{t('retail.billing.items')}</dt><dd>{totals.count}</dd></div>
            <div><dt>{t('retail.billing.mrpTotal')}</dt><dd>{formatMoney(totals.mrpTotal)}</dd></div>
            {totals.discount > 0 && <div><dt>{t('retail.billing.discount')}</dt><dd>-{formatMoney(totals.discount)}</dd></div>}
            {totals.roundOff !== 0 && <div><dt>{t('retail.billing.roundOff')}</dt><dd>{formatMoney(totals.roundOff)}</dd></div>}
          </dl>
          <div className="pos-hint mb-0 retail-to-pay">{t('retail.billing.toPay')}</div>
          <div className="retail-total" data-testid="retail-total">{formatMoney(totals.total)}</div>
          {totals.saving > 0 && <div className="retail-saving mb-2" data-testid="retail-saving">{t('retail.billing.saving', { amount: formatMoney(totals.saving) })}</div>}

          <label htmlFor="retail-discount" className="form-label mt-2">{t('retail.billing.discountPick')}</label>
          <select id="retail-discount" className="form-select mb-3" value={discountId} onChange={(e) => setDiscountId(e.target.value)} disabled={discounts.length === 0}>
            <option value="">{t('retail.billing.noDiscount')}</option>
            {discounts.map((d) => (
              <option key={d.id} value={String(d.id)}>{t('retail.billing.discountOption', { name: d.name, percent: Number(d.percent) })}</option>
            ))}
          </select>

          <label htmlFor="retail-hold-name" className="form-label">{t('retail.billing.holdName')}</label>
          <input
            id="retail-hold-name"
            className="form-control mb-3"
            maxLength={40}
            value={holdName}
            onChange={(e) => setHoldName(e.target.value)}
            autoComplete="off"
          />

          <div className="d-grid gap-2 retail-pay">
            <button type="button" className="btn btn-success btn-lg" aria-keyshortcuts="F2" disabled={lines.length === 0 || busy} onClick={openPay}>{t('retail.billing.pay')}<kbd className="retail-key" aria-hidden="true">F2</kbd></button>
          </div>
        </aside>
      </div>

      <RetailKeyBar label={t('retail.till.keys')} items={[
        { key: 'F3', label: t('retail.till.quantity'), onClick: counter.quantity, disabled: lines.length === 0, till: true },
        { key: 'F4', label: t('retail.billing.hold'), onClick: counter.hold, disabled: lines.length === 0 || busy },
        { key: 'F7', label: t('retail.till.discount'), onClick: counter.discount, disabled: discounts.length === 0, till: true },
        { key: 'F8', label: t('retail.billing.heldBills', { count: heldCount }), onClick: counter.held },
        { key: 'F9', label: t('retail.till.reprint'), onClick: counter.reprint, disabled: receipt === null, till: true },
        { key: 'F10', label: t('retail.billing.clear'), onClick: counter.clear, disabled: lines.length === 0 },
        { key: 'Delete', show: 'Del', label: t('retail.till.remove'), onClick: counter.remove, disabled: lines.length === 0, till: true },
      ]} />

      <FormDialog
        open={payOpen}
        title={t('retail.billing.payTitle', { amount: formatMoney(toPay) })}
        submitLabel={t('retail.billing.confirmPay')}
        busy={busy}
        error={payError || null}
        onCancel={() => { setPayOpen(false); setPayTotal(null); }}
        onSubmit={pay}
      >
        {priceNote && <p className="retail-price-note mb-2" data-testid="retail-price-note">{priceNote}</p>}
        <div className="row g-3">
          <div className="col-6">
            <label htmlFor="retail-cash" className="form-label">{t('retail.billing.cash')}</label>
            <input id="retail-cash" className="form-control" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} />
            <button type="button" className="btn btn-link px-0" onClick={() => { setCash(String(toPay)); setUpi(''); }}>{t('retail.billing.allCash')}<kbd className="retail-key" aria-hidden="true">Shift+C</kbd></button>
          </div>
          <div className="col-6">
            <label htmlFor="retail-upi" className="form-label">{t('retail.billing.upi')}</label>
            <input id="retail-upi" className="form-control" inputMode="decimal" value={upi} onChange={(e) => setUpi(e.target.value)} />
            <button type="button" className="btn btn-link px-0" onClick={() => { setUpi(String(toPay)); setCash(''); }}>{t('retail.billing.allUpi')}<kbd className="retail-key" aria-hidden="true">Shift+U</kbd></button>
          </div>
        </div>
        <RetailCashNotes total={toPay} onPick={giveCash} />
        {khataCustomers.length > 0 && (
          <div className="row g-3 mt-0">
            <div className="col-6">
              <label htmlFor="retail-khata-customer" className="form-label">{t('retail.billing.khataCustomer')}</label>
              <select id="retail-khata-customer" className="form-select" value={customerId} onChange={(e) => { setCustomerId(e.target.value); setKhata(''); }}>
                <option value="">{t('retail.billing.noKhata')}</option>
                {khataCustomers.map((c) => <option key={c.id} value={String(c.id)}>{t('retail.billing.khataOption', { name: c.name, amount: formatMoney(c.available) })}</option>)}
              </select>
            </div>
            {khataCustomer && (
              <div className="col-6">
                <label htmlFor="retail-khata-amount" className="form-label">{t('retail.billing.khataAmount')}</label>
                <input id="retail-khata-amount" className="form-control" inputMode="decimal" value={khata} onChange={(e) => setKhata(e.target.value)} />
                <button type="button" className="btn btn-link px-0" onClick={() => setKhata(String(restOnKhata(toPay, cash, upi, khataCustomer.available)))}>{t('retail.billing.restOnKhata')}</button>
              </div>
            )}
          </div>
        )}
        {khataFailed && <p className="text-warning-emphasis mt-2 mb-0" data-testid="retail-khata-failed">{t('retail.billing.khataNotLoaded')}</p>}
        <p className="mt-2 mb-0" data-testid="retail-pay-check">{checkText}</p>
        <p className="retail-keys-hint mb-0">{t('retail.till.payKeys')}</p>
      </FormDialog>

      <FormDialog
        open={heldList !== null}
        title={t('retail.billing.heldTitle')}
        submitLabel={t('retail.billing.close')}
        hideCancel
        onCancel={() => setHeldList(null)}
        onSubmit={() => setHeldList(null)}
      >
        {heldList && heldList.length === 0 && <StateMessage kind="empty" message={t('retail.billing.noHeld')} />}
        {heldList && heldList.length > 0 && (
          <ul className="list-unstyled mb-0" ref={heldRef} onKeyDown={heldKeys}>
            {heldList.map((h) => (
              <li key={h.id} className="d-flex align-items-center gap-2 py-1" data-testid={`retail-held-${h.id}`}>
                <span className="me-auto">{t('retail.billing.heldLine', { name: h.holdName ?? '', count: h.lines, amount: formatMoney(h.total) })}</span>
                <button type="button" className="btn btn-primary btn-sm px-3" onClick={() => resume(h.id)}>{t('retail.billing.resume')}</button>
                <button type="button" className="btn btn-outline-danger btn-sm px-3" onClick={() => removeHeld(h.id)}>{t('retail.billing.removeHeld')}</button>
              </li>
            ))}
          </ul>
        )}
      </FormDialog>

      <FormDialog
        open={approval !== null}
        title={approval?.title ?? ''}
        submitLabel={t('retail.voids.allow')}
        busy={busy}
        error={approvalError || null}
        onCancel={closeApproval}
        onSubmit={approve}
      >
        <p className="pos-hint">{t('retail.voids.why')}</p>
        <Field id="retail-void-pin" label={t('retail.voids.pin')}>
          <input id="retail-void-pin" type="password" className="form-control" inputMode="numeric" autoComplete="off" maxLength={6}
            value={pin} onChange={(e) => setPin(e.target.value)} />
        </Field>
        {approval?.kind !== 'held' && (
          <Field id="retail-void-reason" label={t('retail.voids.reason')}>
            <input id="retail-void-reason" className="form-control" maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </FormDialog>
    </main>
  );
}
