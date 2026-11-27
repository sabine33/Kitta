import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commission, estimateSell, breakEvenPrice } from '../src/lib/fees.ts';

const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('commission slabs', () => {
	near(commission(50_000), 180);
	near(commission(450_000), 1485);
	near(commission(560_000), 1736);
	near(commission(1_000), 10); // minimum
});

test('ShareHub worked example: buy 1000 @ 450, sell @ 560 within a year', () => {
	const cost = 451_552.5; // purchase value + buy charges
	const s = estimateSell(1000, 560, cost, [{ qty: 1000, date: '2026-06-01' }], new Date('2026-11-27T06:00:00Z'));
	near(s.commission + s.sebon + s.dp, 1845);
	near(s.cgt, 5330.13);
	assert.equal(s.shortTermQty, 1000);
	assert.ok(s.daysToLongTerm! > 0);
});

test('long-term units get the lower rate', () => {
	const s = estimateSell(1000, 560, 451_552.5, [{ qty: 1000, date: '2024-01-01' }], new Date('2026-11-27T06:00:00Z'));
	near(s.cgt, 106_602.5 * 0.0375);
	assert.equal(s.daysToLongTerm, null);
});

test('FIFO split across lots', () => {
	const s = estimateSell(100, 600, 40_000, [
		{ qty: 60, date: '2024-01-01' },
		{ qty: 40, date: '2026-10-01' }
	], new Date('2026-11-27T06:00:00Z'));
	assert.equal(s.longTermQty, 60);
	assert.equal(s.shortTermQty, 40);
});

test('no tax on a loss; break-even sits above cost per share', () => {
	const s = estimateSell(100, 300, 40_000);
	assert.equal(s.cgt, 0);
	const be = breakEvenPrice(100, 40_000);
	assert.ok(be > 400 && be < 403, String(be));
});
