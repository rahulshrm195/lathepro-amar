// LathePro pricing — a pure copy of the formulas in index.html (calcItem / recalcTotals).
// Keep the two in step: test/calc.test.js checks known results (npm test).

export const WOOD_TYPES = ['Teak', 'Khair', 'Sagwan', 'Mango', 'Sheesham', 'Other'];
export const DEFAULT_WOOD_RATE = 5500; // ₹ per CFT, used when the rate card has no value
export const DEFAULT_LATHE_RATE = 100; // ₹ per (length in ft × width in inches)
export const DEFAULT_TERMS =
  '1. GST will be charged extra as applicable.\n' +
  '2. 50% advance required before work commencement.\n' +
  '3. Balance 50% to be paid before dispatch from factory.\n' +
  '4. Delivery subject to material availability.\n' +
  '5. Prices valid for 15 days from quote date.';

/** Map any spelling ("teak", " TEAK ") to the app's wood type, or null. */
export function normalizeWoodType(w) {
  const k = String(w || '').trim().toLowerCase();
  return WOOD_TYPES.find((t) => t.toLowerCase() === k) || null;
}

export function rateFor(rates, woodType) {
  const r = rates && rates.wood && rates.wood[woodType];
  return typeof r === 'number' ? r : DEFAULT_WOOD_RATE;
}
export function latheRate(rates) {
  return rates && typeof rates.lathe === 'number' ? rates.lathe : DEFAULT_LATHE_RATE;
}

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * One item, in the exact shape the app stores in Firestore.
 * input: { name, woodType, length, width, thickness, qty, woodRate?, latheRate?, notes?, internalNotes?, photos? }
 * Rates left out come from the rate card, like a new item in the app.
 */
export function calcItem(input, rates, id = 1) {
  const woodType = normalizeWoodType(input.woodType) || 'Teak';
  const L = num(input.length), W = num(input.width), T = num(input.thickness);
  const qty = parseInt(input.qty, 10) || 1;
  const wR = input.woodRate === undefined || input.woodRate === null || input.woodRate === '' ? rateFor(rates, woodType) : num(input.woodRate);
  const lR = input.latheRate === undefined || input.latheRate === null || input.latheRate === '' ? latheRate(rates) : num(input.latheRate);
  // CFT = L(in)×W(in)×T(in)÷1728 ; Lathe = (L÷12)(ft) × W(in) × Rate
  const cft = (L * W * T) / 1728;
  const woodPerPc = cft * wR, lathePerPc = (L / 12) * W * lR;
  const woodTotal = woodPerPc * qty, latheTotal = lathePerPc * qty;
  return {
    id,
    name: String(input.name || ''),
    woodType,
    length: L, width: W, thickness: T, qty,
    woodRate: wR, latheRate: lR,
    notes: String(input.notes || ''),
    internalNotes: String(input.internalNotes || ''),
    photos: Array.isArray(input.photos) ? input.photos : [],
    _cft: cft, _woodPerPc: woodPerPc, _lathePerPc: lathePerPc,
    _woodTotal: woodTotal, _latheTotal: latheTotal, _itemTotal: woodTotal + latheTotal,
  };
}

/** Totals and discount, same rules as the app: flat ≤ subtotal, percent ≤ 100, never negative. */
export function calcTotals(items, discountType = 'flat', discountVal = 0) {
  const type = discountType === 'pct' ? 'pct' : 'flat';
  const sW = items.reduce((a, i) => a + (i._woodTotal || 0), 0);
  const sL = items.reduce((a, i) => a + (i._latheTotal || 0), 0);
  const sub = sW + sL;
  const dv = Math.max(0, num(discountVal));
  const da = type === 'flat' ? Math.min(dv, sub) : (sub * Math.min(dv, 100)) / 100;
  return {
    discountType: type, discountVal: dv, discountAmount: da,
    subtotalWood: sW, subtotalLathe: sL, subtotal: sub,
    grandTotal: Math.max(0, sub - da),
  };
}

export function calcQuote({ items = [], discountType, discountVal }, rates) {
  const calcd = items.map((it, i) => calcItem(it, rates, i + 1));
  return { items: calcd, ...calcTotals(calcd, discountType, discountVal) };
}

/** Indian number format, like the app's fmt(). */
export function fmt(n) {
  return Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
export function formatDate(str) {
  if (!str) return '';
  try {
    return new Date(str).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  } catch {
    return str;
  }
}
/** Today's date in India (the app uses the phone's local date). */
export function todayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/** Quote numbers: trailing digits only, so 'B2B-001' → 1 and 'LP-1000' → 1000. */
export function quoteNoNum(no) {
  const m = String(no || '').match(/(\d+)\s*$/);
  return m ? parseInt(m[1], 10) : 0;
}
export function formatQuoteNo(n) {
  return 'LP-' + String(n).padStart(3, '0');
}

/** The same WhatsApp text as the app's 📱 WhatsApp button. */
export function whatsappText(q) {
  const items = (q.items || [])
    .map((it, i) => `*Item ${i + 1}: ${it.name || 'Item'}*\n  • ${it.woodType} · ${it.length}"×${it.width}"×${it.thickness}" × ${it.qty}pcs\n  • Wood: ₹${fmt(it._woodTotal || 0)} | Lathe: ₹${fmt(it._latheTotal || 0)}`)
    .join('\n');
  const disc = q.discountAmount > 0
    ? `*${q.vendorUid ? 'B2B ' : ''}Discount${q.discountType === 'pct' ? ' (' + q.discountVal + '%)' : ''}:* −₹${fmt(q.discountAmount)}\n`
    : '';
  return `*${q.vendorUid ? 'B2B Rate Quote' : 'LathePro Quote'} — Amar Furniture*${q.vendorName ? '\n*B2B:* ' + q.vendorName : ''}\n━━━━━━━━━━━━━━━━\n*Quote:* ${q.quoteNo}\n*Customer:* ${q.customerName}\n*Date:* ${formatDate(q.date)}${q.deliveryDate ? '\n*Delivery:* ' + formatDate(q.deliveryDate) : ''}\n\n${items}\n\n━━━━━━━━━━━━━━━━\n*Wood Total:* ₹${fmt(q.subtotalWood || 0)}\n*Lathe Total:* ₹${fmt(q.subtotalLathe || 0)}\n${disc}*Grand Total: ₹${fmt(q.grandTotal || 0)}*\n\nGST will be charged extra as applicable.\n_Amar Furniture, Nashik_`;
}
