#!/usr/bin/env node
// LathePro MCP server — lets an AI agent (e.g. Hermes) price, create and look up
// LathePro quotes directly in Firestore, with the same maths as the app. Runs over stdio.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  WOOD_TYPES, DEFAULT_TERMS, calcQuote, calcTotals, calcItem, normalizeWoodType, rateFor, latheRate, whatsappText,
} from './lib/calc.js';
import * as store from './lib/store.js';
import { quotePdf, jobSheetPdf } from './lib/pdf.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const VERSION = '1.1.1';
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ── Shapes the agent sends and gets back ──
const itemSchema = z.object({
  name: z.string().describe('Item description, e.g. "Sofa legs"'),
  wood_type: z.string().describe(`One of: ${WOOD_TYPES.join(', ')} (case-insensitive)`),
  length_in: z.number().nonnegative().describe('Length in inches'),
  width_in: z.number().nonnegative().describe('Width in inches'),
  thickness_in: z.number().nonnegative().describe('Thickness in inches'),
  qty: z.number().int().positive().default(1).describe('Number of pieces'),
  wood_rate: z.number().nonnegative().optional().describe('Override wood ₹/CFT. Leave out to use the rate card'),
  lathe_rate: z.number().nonnegative().optional().describe('Override lathe ₹ per (ft × in). Leave out to use the rate card'),
  notes: z.string().optional().describe('Note shown on the quote'),
  internal_notes: z.string().optional().describe('Workshop-only note (job sheet, never shown to the customer)'),
});
const discountFields = {
  discount_type: z.enum(['flat', 'pct']).default('flat').describe("'flat' = rupees off, 'pct' = percent off. B2B customers get 'pct' 15 unless told otherwise"),
  discount_value: z.number().nonnegative().default(0).describe('Rupees (flat) or percent (pct)'),
};

function toCalcInput(it) {
  const woodType = normalizeWoodType(it.wood_type);
  if (!woodType) throw new Error(`Unknown wood type "${it.wood_type}". Use one of: ${WOOD_TYPES.join(', ')}`);
  return {
    name: it.name, woodType, length: it.length_in, width: it.width_in, thickness: it.thickness_in, qty: it.qty ?? 1,
    woodRate: it.wood_rate, latheRate: it.lathe_rate, notes: it.notes, internalNotes: it.internal_notes,
  };
}

function summarize(q) {
  const out = {
    ...(q.quoteNo ? { quote_no: q.quoteNo } : {}),
    ...(q.id ? { id: q.id } : {}),
    ...(q.customerName !== undefined ? { customer: q.customerName, phone: q.phone || '', address: q.address || '', date: q.date, delivery_date: q.deliveryDate || '' } : {}),
    items: (q.items || []).map((it, i) => ({
      no: i + 1, name: it.name, wood_type: it.woodType,
      size_in: `${it.length}×${it.width}×${it.thickness}`, qty: it.qty,
      cft_per_pc: Math.round((it._cft || 0) * 10000) / 10000,
      wood_rate: it.woodRate, lathe_rate: it.latheRate,
      wood_per_pc: r2(it._woodPerPc), lathe_per_pc: r2(it._lathePerPc),
      wood_total: r2(it._woodTotal), lathe_total: r2(it._latheTotal), item_total: r2(it._itemTotal),
      ...(it.notes ? { notes: it.notes } : {}),
      ...(it.photos && it.photos.length ? { photos: it.photos.length } : {}),
    })),
    wood_subtotal: r2(q.subtotalWood), lathe_subtotal: r2(q.subtotalLathe), subtotal: r2(q.subtotal),
    discount: q.discountAmount > 0 ? { type: q.discountType, value: q.discountVal, amount: r2(q.discountAmount) } : null,
    grand_total: r2(q.grandTotal),
    currency: 'INR (GST extra)',
  };
  return out;
}

const ok = (obj, lead) => ({ content: [{ type: 'text', text: (lead ? lead + '\n' : '') + JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: (e instanceof store.AccessError ? 'Access problem: ' : 'Error: ') + (e.message || String(e)) }] });
const wrap = (fn) => async (args) => { try { return await fn(args); } catch (e) { return fail(e); } };

const server = new McpServer({ name: 'lathepro', version: VERSION }, {
  instructions:
    'LathePro (Amar Furniture, Nashik) lathe-work quotes. Prices: wood = CFT (L×W×T in inches ÷ 1728) × wood ₹/CFT; ' +
    'lathe = (L in inches ÷ 12) × W in inches × lathe rate; both × qty. Rates come from the shop rate card (get_rates) ' +
    'unless overridden per item. Use calculate_quote to price without saving, create_quote to save a quote the owner will see in ' +
    'the LathePro app, quote_message for WhatsApp-ready text and quote_pdf for the PDF (send it with the MEDIA: line it returns). All amounts are INR, GST extra.',
});

server.registerTool('get_rates', {
  title: 'Get rate card',
  description: 'Current default rates: wood ₹/CFT for each wood type and the lathe rate (₹ per ft×in). These are what new quotes use.',
  inputSchema: {},
}, wrap(async () => {
  const rates = await store.getRates();
  const wood = Object.fromEntries(WOOD_TYPES.map((w) => [w, rateFor(rates, w)]));
  return ok({ wood_rate_per_cft: wood, lathe_rate: latheRate(rates), updated_at: rates.updatedAt });
}));

server.registerTool('calculate_quote', {
  title: 'Calculate a quote (no save)',
  description: 'Price lathe items exactly like the LathePro app, without saving anything. Use this for "what would it cost" questions.',
  inputSchema: { items: z.array(itemSchema).min(1), ...discountFields },
}, wrap(async ({ items, discount_type, discount_value }) => {
  const rates = await store.getRates();
  const q = calcQuote({ items: items.map(toCalcInput), discountType: discount_type, discountVal: discount_value }, rates);
  return ok(summarize(q), 'Calculated (not saved):');
}));

server.registerTool('create_quote', {
  title: 'Create and save a quote',
  description: 'Save a new quote in LathePro (it appears in the app with the next LP- number) and add/update the customer. Returns the quote number and full breakdown.',
  inputSchema: {
    customer_name: z.string().min(1),
    phone: z.string().optional(),
    address: z.string().optional().describe('Customer address or project notes'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD, default today (India)'),
    delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD'),
    items: z.array(itemSchema).min(1),
    ...discountFields,
    terms: z.string().optional().describe('Terms & conditions; default is the shop standard text'),
  },
}, wrap(async (a) => {
  const rates = await store.getRates();
  const calc = calcQuote({ items: a.items.map(toCalcInput), discountType: a.discount_type, discountVal: a.discount_value }, rates);
  const q = await store.createQuote({
    customerName: a.customer_name, phone: a.phone, address: a.address, date: a.date, deliveryDate: a.delivery_date,
    terms: a.terms || DEFAULT_TERMS, ...calc,
  });
  return ok(summarize(q), `Saved as ${q.quoteNo}.`);
}));

server.registerTool('list_quotes', {
  title: 'List / search quotes',
  description: 'Most recent quotes, or search by quote number, customer name or phone.',
  inputSchema: {
    search: z.string().optional(),
    limit: z.number().int().min(1).max(50).default(10),
  },
}, wrap(async ({ search, limit }) => {
  const list = await store.listQuotes({ search: search || '', limit });
  return ok(list.map((q) => ({
    quote_no: q.quoteNo, id: q.id, customer: q.customerName, phone: q.phone || '', date: q.date,
    items: (q.items || []).length, grand_total: r2(q.grandTotal),
  })), `${list.length} quote(s):`);
}));

server.registerTool('get_quote', {
  title: 'Get a quote',
  description: 'Full breakdown of one quote, by quote number (e.g. "LP-012" or "12") or id.',
  inputSchema: { quote: z.string().describe('Quote number like LP-012, or the quote id') },
}, wrap(async ({ quote }) => {
  const q = await store.getQuote(quote);
  if (!q) throw new Error(`No quote found for "${quote}"`);
  return ok(summarize(q));
}));

server.registerTool('update_quote', {
  title: 'Update a quote',
  description: 'Change customer details, dates, discount, terms or items of a saved quote; totals are recalculated. ' +
    'If items are given they replace all items (item N keeps the photos of the old item N). Items left out keep their saved rates.',
  inputSchema: {
    quote: z.string().describe('Quote number like LP-012, or the quote id'),
    customer_name: z.string().min(1).optional(),
    phone: z.string().optional(),
    address: z.string().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    items: z.array(itemSchema).min(1).optional(),
    discount_type: z.enum(['flat', 'pct']).optional(),
    discount_value: z.number().nonnegative().optional(),
    terms: z.string().optional(),
  },
}, wrap(async (a) => {
  const q = await store.getQuote(a.quote);
  if (!q) throw new Error(`No quote found for "${a.quote}"`);
  if (q.vendorUid) throw new Error('That is a B2B vendor quote; it can only be changed by the vendor.');
  const rates = await store.getRates();
  let items;
  if (a.items) {
    items = a.items.map((it, i) => calcItem({ ...toCalcInput(it), photos: (q.items && q.items[i] && q.items[i].photos) || [] }, rates, i + 1));
  } else {
    items = (q.items || []).map((it, i) => calcItem(it, rates, i + 1)); // saved rates are kept
  }
  const totals = calcTotals(items, a.discount_type ?? q.discountType, a.discount_value ?? q.discountVal);
  const patch = {
    items, ...totals,
    ...(a.customer_name !== undefined ? { customerName: a.customer_name.trim() } : {}),
    ...(a.phone !== undefined ? { phone: a.phone.trim() } : {}),
    ...(a.address !== undefined ? { address: a.address.trim() } : {}),
    ...(a.date !== undefined ? { date: a.date } : {}),
    ...(a.delivery_date !== undefined ? { deliveryDate: a.delivery_date } : {}),
    ...(a.terms !== undefined ? { terms: a.terms } : {}),
  };
  const updated = await store.updateQuote(q.id, patch);
  return ok(summarize(updated), `Updated ${updated.quoteNo}.`);
}));

server.registerTool('quote_message', {
  title: 'WhatsApp text for a quote',
  description: 'The same ready-to-send WhatsApp message as the app\'s 📱 WhatsApp button.',
  inputSchema: { quote: z.string().describe('Quote number like LP-012, or the quote id') },
}, wrap(async ({ quote }) => {
  const q = await store.getQuote(quote);
  if (!q) throw new Error(`No quote found for "${quote}"`);
  return { content: [{ type: 'text', text: whatsappText(q) }] };
}));

server.registerTool('quote_pdf', {
  title: 'Quote / job sheet PDF',
  description: 'Make the same PDF as the app: the customer quote, or the workshop job sheet (with internal notes, no prices). ' +
    'Saves it on this machine and returns its path as a MEDIA: tag — put that MEDIA: line in your reply to send the PDF as an attachment.',
  inputSchema: {
    quote: z.string().describe('Quote number like LP-012, or the quote id'),
    type: z.enum(['quote', 'job_sheet']).default('quote').describe("'quote' for the customer, 'job_sheet' for the workshop"),
  },
}, wrap(async ({ quote, type }) => {
  const q = await store.getQuote(quote);
  if (!q) throw new Error(`No quote found for "${quote}"`);
  const buf = type === 'job_sheet' ? await jobSheetPdf(q) : await quotePdf(q);
  const dir = process.env.LATHEPRO_PDF_DIR || path.join(os.homedir(), 'lathepro-pdfs');
  await fs.mkdir(dir, { recursive: true });
  const safe = (s) => String(s || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  // Same file names as the app's downloads
  const name = type === 'job_sheet' ? `${safe(q.quoteNo)}_JobSheet.pdf` : `${safe(q.quoteNo)}_${safe(q.customerName)}_Quote.pdf`;
  const file = path.join(dir, name);
  await fs.writeFile(file, buf);
  const photos = (q.items || []).reduce((a, it) => a + Math.min((it.photos || []).length, 3), 0);
  return { content: [{ type: 'text', text:
    `${type === 'job_sheet' ? 'Job sheet' : 'Quote'} PDF for ${q.quoteNo} (${q.customerName}) saved, ${Math.round(buf.length / 1024)} KB` +
    `${photos ? `, ${photos} photo(s)` : ''}.\nMEDIA:${file}` }] };
}));

server.registerTool('find_customers', {
  title: 'Find customers',
  description: 'Search saved customers by name, phone or address (to reuse their details in a new quote).',
  inputSchema: { query: z.string().optional(), limit: z.number().int().min(1).max(50).default(10) },
}, wrap(async ({ query, limit }) => {
  const list = await store.findCustomers(query || '', limit);
  return ok(list.map((c) => ({ name: c.name, phone: c.phone || '', address: c.address || '' })), `${list.length} customer(s):`);
}));

// `node server.js --check`: sign in, read the rate card and exit (used by setup.sh)
if (process.argv.includes('--check')) {
  try {
    const rates = await store.getRates();
    console.log(`OK: signed in as ${process.env.LATHEPRO_EMAIL}; rate card has ${Object.keys(rates.wood).length} wood rates, lathe ${latheRate(rates)}.`);
    process.exit(0);
  } catch (e) {
    console.log('FAILED: ' + (e.message || e));
    process.exit(1);
  }
}

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`LathePro MCP ${VERSION} ready (stdio)`);
