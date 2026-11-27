import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearFails, lockedFor, recordFail } from '../src/lib/server/ratelimit.ts';

test('five wrong passwords lock the address, then it unlocks', () => {
	const t = 1_000_000;
	for (let i = 0; i < 4; i++) recordFail('ip', t + i);
	assert.equal(lockedFor('ip', t + 10), 0);
	recordFail('ip', t + 5);
	assert.ok(lockedFor('ip', t + 10) > 0);
	assert.equal(lockedFor('ip', t + 16 * 60_000), 0);
	clearFails('ip');
	assert.equal(lockedFor('ip', t + 10), 0);
});
