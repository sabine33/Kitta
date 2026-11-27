import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOrders, ticketLine } from '../src/lib/orders.ts';
import { DEFAULT_SETTINGS, type HoldingPlan } from '../src/lib/analysis.ts';

const plan = (o: Partial<HoldingPlan>): HoldingPlan => ({ action: 'hold', headline: 'h', reasons: [], stop: 90, target: 130, qty: 0, price: null, priceHigh: null, netAtStop: null, netAtTarget: null, newWacc: null, taxNote: null, urgency: 1, ...o });
const base = { ideas: [], swings: [], set: { ...DEFAULT_SETTINGS }, capital: 1_000_000, sizeFactor: 1 };

test('stop-hit holding becomes a sell just under the last price', () => {
	const r = buildOrders({ ...base, holdings: [{ symbol: 'ABC', qty: 100, ltp: 100 }], plans: new Map([['ABC', plan({ action: 'sell', qty: 100 })]]) });
	assert.equal(r.sells.length, 1);
	assert.equal(ticketLine(r.sells[0]), 'SELL ABC 100 @ 99.5');
});

test('sell on bounce is a resting order at the bounce price', () => {
	const r = buildOrders({ ...base, holdings: [{ symbol: 'MEN', qty: 50, ltp: 560 }], plans: new Map([['MEN', plan({ action: 'sell-on-bounce', qty: 50, price: 601 })]]) });
	assert.equal(r.sells[0].timing, 'wait');
	assert.equal(r.sells[0].limit, 601);
});

test('hold produces no order; add produces a buy inside the zone within cash', () => {
	const plans = new Map([['H', plan({})], ['A', plan({ action: 'add', qty: 100, price: 98, priceHigh: 102 })]]);
	const r = buildOrders({ ...base, holdings: [{ symbol: 'H', qty: 10, ltp: 100 }, { symbol: 'A', qty: 10, ltp: 100 }], plans, set: { ...DEFAULT_SETTINGS, cash: 5000 } });
	assert.equal(r.sells.length, 0);
	assert.equal(r.buys.length, 0); // 100 x ~100 = Rs 10,000 > Rs 5,000 cash
	const r2 = buildOrders({ ...base, holdings: [{ symbol: 'A', qty: 10, ltp: 100 }], plans: new Map([['A', plan({ action: 'add', qty: 100, price: 98, priceHigh: 102 })]]), set: { ...DEFAULT_SETTINGS, cash: 50000 } });
	assert.equal(r2.buys[0].limit, 100);
	assert.equal(r2.buys[0].qty, 100);
});

test('swing exit is skipped when the holding already has a sell', () => {
	const sw = { symbol: 'ABC', entryDate: '2026-11-01', entryPrice: 90, qty: 100, ltp: 100, rsi: 55, sessions: 5, exit: 'rsi' as const };
	const r = buildOrders({ ...base, holdings: [{ symbol: 'ABC', qty: 100, ltp: 100 }], plans: new Map([['ABC', plan({ action: 'sell', qty: 100 })]]), swings: [sw] });
	assert.equal(r.sells.length, 1);
	const r2 = buildOrders({ ...base, holdings: [{ symbol: 'ABC', qty: 100, ltp: 100 }], plans: new Map(), swings: [sw] });
	assert.equal(r2.sells[0].kind, 'swing-exit');
});

test('with limited cash the higher-scored idea is bought before an add on a holding', () => {
	const idea = (symbol: string, score: number) => ({ symbol, name: symbol, sector: '', score, kind: 'value', ltp: 100, pct: 0, zone: 'in', watched: false, held: false, data: { setup: { entryLow: 98, entryHigh: 101, stop: 90, target1: 120 }, swing: { buy: false } } }) as never;
	const r = buildOrders({ ...base, holdings: [{ symbol: 'OWN', qty: 10, ltp: 100 }], plans: new Map([['OWN', plan({ action: 'add', qty: 100, price: 98, priceHigh: 102 })]]), ideas: [idea('OWN', 90), idea('NEW', 100)], set: { ...DEFAULT_SETTINGS, cash: 10500 } });
	assert.equal(r.buys[0].symbol, 'NEW');
	assert.deepEqual(r.left, ['OWN']);
});
