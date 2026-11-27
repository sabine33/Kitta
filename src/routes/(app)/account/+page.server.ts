import { fail, redirect } from '@sveltejs/kit';
import { all, getKv } from '#lib/server/db.ts';
import { capitals, MeroShareError } from '#lib/server/meroshare.ts';
import { disconnect, syncMeroShare, syncQuotes, type Profile } from '#lib/server/sync.ts';
import { computeSignals, getSettings } from '#lib/server/market.ts';
import { testAlert } from '#lib/server/alerts.ts';
import { subscriptionCount } from '#lib/server/push.ts';
import { setKv } from '#lib/server/db.ts';

export async function load() {
	const connected = Boolean(await getKv('ms_credentials'));
	return {
		connected,
		profile: (await getKv<Profile>('ms_profile')) ?? null,
		lastSync: (await getKv<string>('ms_last_sync')) ?? null,
		capitals: connected ? [] : await capitals(),
		settings: await getSettings(),
		devices: await subscriptionCount(),
		log: await all<{ kind: string; ok: number; message: string; at: string }>(
			'SELECT kind, ok, message, at FROM sync_log ORDER BY id DESC LIMIT 8'
		)
	};
}

const message = (err: unknown) =>
	err instanceof MeroShareError ? err.message : `Sync failed: ${(err as Error).message}`;

export const actions = {
	connect: async ({ request }) => {
		const f = await request.formData();
		const capitalId = Number(f.get('capitalId'));
		const username = String(f.get('username') ?? '').trim();
		const password = String(f.get('password') ?? '');
		if (!capitalId || !username || !password) return fail(400, { error: 'Pick your DP and enter your username and password.' });
		const dp = (await capitals()).find((c) => c.id === capitalId);
		try {
			// Credentials are only stored once MeroShare accepts them.
			const r = await syncMeroShare({ capitalId, dpName: dp?.name ?? '', username, password });
			return { done: `Connected. Pulled ${r.holdings} holdings and ${r.transactions} transactions.` };
		} catch (err) {
			return fail(400, { error: message(err) });
		}
	},
	sync: async () => {
		try {
			const r = await syncMeroShare();
			return { done: `Synced ${r.holdings} holdings and ${r.transactions} transactions.` };
		} catch (err) {
			return fail(400, { error: message(err) });
		}
	},
	prices: async () => {
		try {
			const n = await syncQuotes(true);
			return { done: `Refreshed ${n} prices.` };
		} catch (err) {
			return fail(400, { error: `Price refresh failed: ${(err as Error).message}` });
		}
	},
	settings: async ({ request }) => {
		const f = await request.formData();
		const num = (k: string, lo: number, hi: number) => {
			const v = Number(f.get(k));
			return Number.isFinite(v) && v >= lo && v <= hi ? v : null;
		};
		const cur = await getSettings();
		const topic = String(f.get('ntfyTopic') ?? '').trim();
		if (topic && !/^[A-Za-z0-9_-]{6,64}$/.test(topic)) return fail(400, { error: 'Alert topic: 6–64 letters, numbers, - or _.' });
		const riskPct = num('riskPct', 0.25, 3);
		const maxPositionPct = num('maxPositionPct', 5, 50);
		const stopPct = num('stopPct', 5, 20);
		const cash = num('cash', 0, 1e10);
		if (riskPct === null) return fail(400, { error: 'Risk per trade must be between 0.25% and 3%. Most traders stay at 1–2%.' });
		if (maxPositionPct === null) return fail(400, { error: 'Max in one stock must be between 5% and 50%.' });
		if (stopPct === null) return fail(400, { error: 'Default stop must be between 5% and 20%.' });
		if (cash === null) return fail(400, { error: 'Cash must be a number, 0 or more.' });
		await setKv('settings', { ...cur, riskPct, maxPositionPct, stopPct, cash, ntfyTopic: topic });
		return { done: 'Rules saved.' };
	},
	testAlert: async () => {
		const { ntfyTopic } = await getSettings();
		return (await testAlert(ntfyTopic)) ? { done: 'Test notification sent.' } : fail(400, { error: 'No device received it. Turn on notifications first.' });
	},
	analyse: async () => {
		try {
			const m = await computeSignals();
			return { done: `Analysed ${m.universe} stocks. ${m.ideas} buy ideas today.` };
		} catch (err) {
			return fail(400, { error: `Analysis failed: ${(err as Error).message}` });
		}
	},
	disconnect: async () => {
		await disconnect();
		return { done: 'Disconnected. Your MeroShare password and synced data were deleted.' };
	},
	signout: async ({ cookies }) => {
		cookies.delete('kitta_session', { path: '/' });
		redirect(303, '/login');
	}
};
