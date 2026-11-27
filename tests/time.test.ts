import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inTradingWindow } from '../src/lib/server/time.ts';

// NEPSE trades Monday to Friday, 11:00-15:00 Nepal time (UTC+5:45).
const npt = (iso: string) => new Date(new Date(iso + 'Z').getTime() - 345 * 60_000);

test('open on weekdays during market hours', () => {
	assert.equal(inTradingWindow(npt('2026-11-30T12:00:00')), true); // Monday
	assert.equal(inTradingWindow(npt('2026-11-27T14:00:00')), true); // Friday
});
test('closed on Sunday and Saturday, and outside hours', () => {
	assert.equal(inTradingWindow(npt('2026-11-29T12:00:00')), false); // Sunday
	assert.equal(inTradingWindow(npt('2026-11-28T12:00:00')), false); // Saturday
	assert.equal(inTradingWindow(npt('2026-11-30T09:00:00')), false);
	assert.equal(inTradingWindow(npt('2026-11-30T16:00:00')), false);
});
