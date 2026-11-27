import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjust, findSetup, flags, indicators, planHolding, rsi, score, size, snapshot, DEFAULT_SETTINGS, type Series } from '../src/lib/analysis.ts';

function series(closes: number[], turnover = 3e7): Series {
	const d0 = Date.UTC(2024, 0, 1);
	return { dates: closes.map((_, i) => new Date(d0 + i * 864e5).toISOString().slice(0, 10)), close: closes, turnover: closes.map(() => turnover) };
}
// Gentle uptrend with small wiggles.
const calm = Array.from({ length: 320 }, (_, i) => 200 + i * 0.15 + Math.sin(i / 3) * 1.5);

test('adjust removes a bonus-share drop beyond the 10% circuit', () => {
	const s = series([100, 101, 102, 82, 83]);
	const a = adjust(s);
	assert.equal(a.events.length, 1);
	assert.ok(Math.abs(a.close[2] - 82 / 1) < 0.01 || Math.abs(a.close[2] - 82) < 0.5);
	assert.ok(Math.abs(a.close[0] / a.close[3] - 100 / 102) < 0.01);
	assert.equal(a.close.at(-1), 83);
});

test('adjust leaves normal circuit-limit days alone', () => {
	assert.equal(adjust(series([100, 90.5, 81.5])).events.length, 0);
});

test('rsi stays within 0..100', () => {
	const r = rsi(calm).filter((x) => !isNaN(x));
	assert.ok(r.every((x) => x >= 0 && x <= 100));
});

test('size rounds to 10-unit lots and respects the allocation cap', () => {
	const s = size(1_000_000, 100, 90, { ...DEFAULT_SETTINGS, riskPct: 1, maxPositionPct: 15 });
	assert.equal(s.qty % 10, 0);
	assert.equal(s.qty, 1000); // 10k risk / 10 per share
	const capped = size(1_000_000, 100, 99, { ...DEFAULT_SETTINGS, riskPct: 1, maxPositionPct: 15 });
	assert.equal(capped.cappedBy, 'allocation');
	assert.equal(capped.qty, 1500);
});

test('a calm, cheap, profitable stock becomes an idea with a dip entry under the price', () => {
	const ind = indicators(series(calm));
	const snap = snapshot(ind, calm.length - 1);
	const f = { eps: 30, pe: 8, bvps: 200, epsGrowth: 0.2, period: null };
	const parts = score(snap, f, { sectorPe: 15 });
	const setup = findSetup(snap, f, parts, { sectorPe: 15 });
	assert.ok(setup, `expected a setup, score ${parts.total}`);
	assert.ok(setup.entryHigh < snap.price && setup.entryLow < setup.entryHigh);
	assert.ok(setup.stop < setup.entryLow && setup.target1 > snap.price);
	assert.equal(setup.kind, 'value');
});

test('loss-making companies are never ideas', () => {
	const ind = indicators(series(calm));
	const snap = snapshot(ind, calm.length - 1);
	const f = { eps: -5, pe: null, bvps: 100, epsGrowth: null, period: null };
	assert.equal(findSetup(snap, f, { value: 40, safety: 30, liquidity: 15, trend: 15, total: 100 }, { sectorPe: 15 }), null);
});

test('a stretched winner with a big gain gets a trim', () => {
	const run = Array.from({ length: 320 }, (_, i) => (i < 250 ? 100 + Math.sin(i) : 100 + (i - 250) * 1.2 + Math.sin(i) * 4));
	const ind = indicators(series(run));
	const snap = snapshot(ind, run.length - 1);
	assert.ok(flags(snap).danger, 'expected danger flags');
	const parts = score(snap, null, { sectorPe: null });
	const plan = planHolding({ qty: 100, ltp: snap.price, wacc: 100, cost: 10_000, pnlPct: 70, weight: 0.1, lots: [] }, snap, null, parts, null, null);
	assert.equal(plan.action, 'trim');
	assert.equal(plan.qty, 50);
});

test('a holding below its trailing stop is a sell', () => {
	const fall = Array.from({ length: 320 }, (_, i) => (i < 300 ? 200 + Math.sin(i / 2) : 200 - (i - 299) * 3));
	const ind = indicators(series(fall));
	const snap = snapshot(ind, fall.length - 1);
	const parts = score(snap, null, { sectorPe: null });
	const plan = planHolding({ qty: 100, ltp: snap.price, wacc: 210, cost: 21_000, pnlPct: -30, weight: 0.1, lots: [] }, snap, null, parts, null, null);
	assert.equal(plan.action, 'sell');
});

import { rsi as rsiOf, swingTrigger } from '../src/lib/analysis.ts';
test('swing trigger: closing at the trigger price takes RSI just under 30', () => {
	const c: number[] = [];
	let x = 100;
	for (let i = 0; i < 200; i++) c.push((x *= 1 + Math.sin(i / 3) * 0.02));
	const t = swingTrigger(c)!;
	const at = rsiOf([...c, t]).at(-1)!;
	const above = rsiOf([...c, t + 0.5]).at(-1)!;
	assert.ok(at < 30, `RSI at trigger ${at}`);
	assert.ok(above >= 29.5, `RSI just above trigger ${above}`);
});
