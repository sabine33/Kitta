import { fail, redirect } from '@sveltejs/kit';
import { all, getKv } from '#lib/server/db.ts';
import { capitals, MeroShareError } from '#lib/server/meroshare.ts';
import { disconnect, syncMeroShare, syncQuotes, type Profile } from '#lib/server/sync.ts';

export async function load() {
	const connected = Boolean(await getKv('ms_credentials'));
	return {
		connected,
		profile: (await getKv<Profile>('ms_profile')) ?? null,
		lastSync: (await getKv<string>('ms_last_sync')) ?? null,
		capitals: connected ? [] : await capitals(),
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
	disconnect: async () => {
		await disconnect();
		return { done: 'Disconnected. Your MeroShare password and synced data were deleted.' };
	},
	signout: async ({ cookies }) => {
		cookies.delete('kitta_session', { path: '/' });
		redirect(303, '/login');
	}
};
