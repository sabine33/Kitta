import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOrders, clamp, ticketLine, type OrderInput } from '../src/lib/orders.ts';
import { DEFAULT_SETTINGS, type HoldingPlan } from '../src/lib/analysis.ts';

const plan = (o: Partial<HoldingPlan>): HoldingPlan => ({ action: 'hold', headline: 'h', reasons: [], stop: 90, target: 130, qty: 0, price: null, priceHigh: null, netAtStop: null, netAtTarget: null, newWacc: null, taxNote: null, urgency: 1, ...o });
const hold = (symbol: string, o: Partial<OrderInput['holdings'][0]> = {}) => ({ symbol, sector: 'Hydro', qty: 100, ltp: 100, prevClose: 100, value: 10000, ...o });
const idea = (symbol: string, score: number, sector: string, o: { zone?: string; swing?: boolean; rsi?: number; trigger?: number; ltp?: number } = {}) =>
	({ symbol, name: symbol, sector, score, kind: 'value', ltp: o.ltp ?? 100, pct: 0, zone: o.zone ?? 'in', watched: false, held: false, data: { setup: { entryLow: 98, entryHigh: 101, stop: 90, target1: 120 }, swing: { buy: Boolean(o.swing), trigger: o.trigger ?? null }, snap: { vol: 0.02, rsi: o.rsi ?? (o.swing ? 25 : 45), turnover20: 3e7 }, f: null } }) as never;
const base: OrderInput = { holdings: [], plans: new Map(), ideas: [], swings: [], set: { ...DEFAULT_SETTINGS }, capital: 1_000_000, portfolioValue: 1_000_000, budget: 100_000, sizeFactor: 1, mood: 'mixed' };
const opt = (r: ReturnType<typeof buildOrders>, id: string) => r.options.find((o) => o.id === id)!;

test('stop-hit holding becomes a sell just under the last price', () => {
	const r = buildOrders({ ...base, holdings: [hold('ABC')], plans: new Map([['ABC', plan({ action: 'sell', qty: 100 })]]) });
	assert.equal(ticketLine(r.sells[0]), 'SELL ABC 100 @ 99.5');
	assert.equal(r.sells[0].key, 'sell:ABC');
});

test('sell on bounce is a resting order at the bounce price', () => {
	const r = buildOrders({ ...base, holdings: [hold('MEN', { ltp: 560, prevClose: 560 })], plans: new Map([['MEN', plan({ action: 'sell-on-bounce', qty: 50, price: 601 })]]) });
	assert.equal(r.sells[0].timing, 'wait');
	assert.equal(r.sells[0].limit, 601);
});

test('limits stay inside the 10% daily circuit', () => {
	assert.equal(clamp(120, 100), 110);
	assert.equal(clamp(80, 100), 90);
	assert.equal(clamp(105.04, 100), 105);
	const r = buildOrders({ ...base, holdings: [hold('AAA', { ltp: 50, prevClose: 100 })], plans: new Map([['AAA', plan({ action: 'sell-on-bounce', qty: 10, price: 300 })]]) });
	assert.equal(r.sells[0].limit, 110);
});

test('hold produces no order; swing exit is skipped when the holding already has a sell', () => {
	const sw = { symbol: 'ABC', entryDate: '2026-11-01', entryPrice: 90, qty: 100, ltp: 100, rsi: 55, sessions: 5, exit: 'rsi' as const };
	const a = buildOrders({ ...base, holdings: [hold('ABC')], plans: new Map([['ABC', plan({ action: 'sell', qty: 100 })]]), swings: [sw] });
	assert.equal(a.sells.length, 1);
	const b = buildOrders({ ...base, holdings: [hold('ABC'), hold('H')], plans: new Map([['H', plan({})]]), swings: [sw] });
	assert.equal(b.sells.length, 1);
	assert.equal(b.sells[0].kind, 'swing-exit');
});

test('spread plan uses different sectors and stays within the budget', () => {
	const ideas = [idea('A', 100, 'Bank'), idea('B', 99, 'Bank'), idea('C', 90, 'Hydro'), idea('D', 85, 'Life')];
	const r = buildOrders({ ...base, ideas });
	const s = opt(r, 'spread');
	assert.deepEqual(s.buys.map((b) => b.symbol), ['A', 'C', 'D']);
	assert.ok(s.spend <= 100_000);
	assert.ok(opt(r, 'spread-keep').spend <= 60_000);
	assert.equal(opt(r, 'focus').buys.length, 1);
	assert.equal(opt(r, 'wait').buys.length, 0);
});

test('a sector you already hold 30%+ of is ranked below other sectors', () => {
	const ideas = [idea('BANK1', 100, 'Bank'), idea('HYD1', 90, 'Hydro')];
	const r = buildOrders({ ...base, ideas, holdings: [hold('X', { sector: 'Bank', value: 400_000 })] });
	assert.equal(opt(r, 'focus').buys[0].symbol, 'HYD1');
	assert.deepEqual(r.crowdedSkipped, ['BANK1']);
});

test('no budget means no buys, only sells', () => {
	const r = buildOrders({ ...base, budget: 0, ideas: [idea('A', 100, 'Bank')] });
	assert.ok(r.options.every((o) => o.buys.length === 0));
});

test('6-slot plan: only oversold stocks, most oversold first, at most two per sector, no stop', () => {
	const ideas = [
		idea('B1', 90, 'Bank', { swing: true, rsi: 20 }), idea('B2', 90, 'Bank', { swing: true, rsi: 21 }), idea('B3', 99, 'Bank', { swing: true, rsi: 22 }),
		idea('H1', 80, 'Hydro', { swing: true, rsi: 28 }), idea('TOP', 100, 'Life')
	];
	const r = buildOrders({ ...base, budget: 60_000, ideas });
	const six = opt(r, 'six');
	assert.deepEqual(six.buys.map((t) => t.symbol), ['B1', 'B2', 'H1']);
	assert.ok(six.buys.every((t) => t.kind === 'swing' && t.stop === null && t.qty === 100));
	assert.ok(six.spend <= 60_000);
	assert.ok(six.tested && six.recommended);
});

test('swings you already track use up slots', () => {
	const ideas = ['A', 'B', 'C', 'D', 'E', 'F'].map((s, k) => idea(s, 80, 'S' + k, { swing: true }));
	const tracked = [1, 2, 3, 4].map((k) => ({ symbol: 'T' + k, entryDate: '2026-11-01', entryPrice: 1, qty: 10, ltp: 1, rsi: 40, sessions: 3, exit: null }));
	const r = buildOrders({ ...base, ideas, swings: tracked });
	assert.equal(opt(r, 'six').buys.length, 2);
	assert.equal(r.slotsFree, 2);
});

test('next up fills empty slots with the stocks closest to their buy price', () => {
	const ideas = [
		idea('NOW', 80, 'Bank', { swing: true }),
		idea('FAR', 80, 'Hydro', { trigger: 80 }), idea('NEAR', 80, 'Hydro', { trigger: 97 }), idea('MID', 80, 'Life', { trigger: 92 }),
		idea('NONE', 80, 'Life')
	];
	const r = buildOrders({ ...base, ideas });
	assert.deepEqual(r.nextUp.map((n) => n.symbol), ['NEAR', 'MID', 'FAR']);
	assert.equal(Math.round(r.nextUp[0].away), -3);
});

test('no budget suggests waiting', () => {
	const r = buildOrders({ ...base, budget: 0, ideas: [idea('A', 100, 'Bank', { swing: true })] });
	assert.equal(r.options.find((o) => o.recommended)!.id, 'wait');
	assert.ok(r.options.every((o) => o.buys.length === 0));
});
