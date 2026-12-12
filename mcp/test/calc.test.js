// Run: npm test   (pricing must match the LathePro app exactly)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcQuote, calcItem, quoteNoNum, normalizeWoodType, whatsappText } from '../lib/calc.js';

const rates = { wood: { Teak: 6000, Khair: 7000 }, lathe: 120 };

test('12×12×12 Teak, B2B 15% → ₹6,324 (same as the app)', () => {
  const q = calcQuote({ items: [{ woodType: 'Teak', length: 12, width: 12, thickness: 12, qty: 1 }], discountType: 'pct', discountVal: 15 }, rates);
  assert.equal(q.items[0]._cft, 1);
  assert.equal(q.subtotalWood, 6000);
  assert.equal(q.subtotalLathe, 1440); // (12/12) × 12 × 120
  assert.equal(q.discountAmount, 1116);
  assert.equal(q.grandTotal, 6324);
});

test('rate card defaults and per-item overrides', () => {
  assert.equal(calcItem({ woodType: 'Mango', length: 1, width: 1, thickness: 1 }, rates).woodRate, 5500); // not on card → default
  const it = calcItem({ woodType: 'Khair', length: 30, width: 4, thickness: 4, qty: 4, latheRate: 0 }, rates);
  assert.equal(it.woodRate, 7000);
  assert.equal(it.latheRate, 0); // an explicit 0 stays 0
  assert.ok(Math.abs(it._woodTotal - 7777.777777) < 1e-3);
});

test('discount limits: flat ≤ subtotal, percent ≤ 100, never negative', () => {
  const items = [{ woodType: 'Teak', length: 12, width: 12, thickness: 12 }];
  assert.equal(calcQuote({ items, discountType: 'flat', discountVal: 1e9 }, rates).grandTotal, 0);
  assert.equal(calcQuote({ items, discountType: 'pct', discountVal: 150 }, rates).grandTotal, 0);
  assert.equal(calcQuote({ items, discountType: 'flat', discountVal: -50 }, rates).grandTotal, 7440);
});

test('quote numbers and wood names', () => {
  assert.equal(quoteNoNum('LP-1000'), 1000);
  assert.equal(quoteNoNum('B2B-001'), 1);
  assert.equal(normalizeWoodType(' teak '), 'Teak');
  assert.equal(normalizeWoodType('oak'), null);
});

test('WhatsApp text', () => {
  const q = { quoteNo: 'LP-001', customerName: 'A', date: '2026-12-12', ...calcQuote({ items: [{ name: 'Leg', woodType: 'Teak', length: 12, width: 12, thickness: 12 }] }, rates) };
  const t = whatsappText(q);
  assert.match(t, /\*Grand Total: ₹7,440\*/);
  assert.match(t, /Teak · 12"×12"×12" × 1pcs/);
});
