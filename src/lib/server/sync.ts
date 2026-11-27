import { all, batch, delKv, getKv, log, run, setKv } from './db.ts';
import { decrypt, encrypt } from './crypto.ts';
import * as ms from './meroshare.ts';
import { refreshFundamentals, refreshHistory, refreshQuotes, refreshSecurities } from './feed.ts';
import { computeSignals } from './market.ts';
import { pushEveningAlerts } from './alerts.ts';
import { npt } from './time.ts';
import { createHash } from 'node:crypto';
import type { InValue } from '@libsql/client';

export interface Credentials {
	capitalId: number;
	dpName: string;
	username: string;
	password: string;
}

export interface Profile {
	name: string;
	demat: string;
	dpName: string;
	username: string;
}

export async function saveCredentials(c: Credentials): Promise<void> {
	await setKv('ms_credentials', encrypt(JSON.stringify(c)));
}

async function loadCredentials(): Promise<Credentials | undefined> {
	const blob = await getKv<string>('ms_credentials');
	return blob ? (JSON.parse(decrypt(blob)) as Credentials) : undefined;
}

export async function disconnect(): Promise<void> {
	await delKv('ms_credentials');
	await delKv('ms_profile');
	await delKv('ms_last_sync');
	await run('DELETE FROM holdings');
	await run('DELETE FROM lots');
	await run('DELETE FROM transactions');
}

let running: Promise<void> | null = null;

/** One job at a time: MeroShare is rate-limited and Turso writes are batched. */
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
	const next = (running ?? Promise.resolve()).then(fn);
	// The queue tail must never reject, or a failed job would surface as an
	// unhandled rejection and take the server down. Callers still see the error via `next`.
	const tail = next.then(
		() => undefined,
		() => undefined
	);
	running = tail;
	void tail.then(() => {
		if (running === tail) running = null;
	});
	return next;
}

export function syncMeroShare(override?: Credentials): Promise<{ holdings: number; transactions: number }> {
	return exclusive(async () => {
		const creds = override ?? (await loadCredentials());
		if (!creds) throw new ms.MeroShareError('Connect MeroShare first.', 400);
		let session: ms.Session | undefined;
		try {
			session = await ms.login(creds.capitalId, creds.username, creds.password);
			const s = session;
			const [rows, wacc, txs] = await Promise.all([ms.portfolio(s), ms.waccReport(s), ms.transactions(s)]);

			// Purchase lots per scrip, three at a time to stay polite.
			const lots = new Map<string, ms.PurchaseLot[]>();
			for (let i = 0; i < rows.length; i += 3) {
				const chunk = rows.slice(i, i + 3);
				const res = await Promise.allSettled(chunk.map((r) => ms.purchaseLots(s, r.symbol)));
				res.forEach((r, j) => lots.set(chunk[j].symbol, r.status === 'fulfilled' ? r.value : []));
			}

			const waccBy = new Map(wacc.rows.map((w) => [w.symbol, w]));
			const now = new Date().toISOString();
			const stmts: { sql: string; args: InValue[] }[] = [
				{ sql: 'DELETE FROM holdings', args: [] },
				{ sql: 'DELETE FROM lots', args: [] }
			];
			for (const r of rows) {
				const w = waccBy.get(r.symbol);
				const symbolLots = lots.get(r.symbol) ?? [];
				let rate = w?.rate ?? 0;
				let status = w && rate > 0 ? 'calculated' : 'missing';
				if (!rate && symbolLots.length) {
					const q = symbolLots.reduce((a, l) => a + l.qty, 0);
					const c = symbolLots.reduce((a, l) => a + l.cost, 0);
					if (q > 0 && c > 0) {
						rate = c / q;
						status = 'estimated';
					}
				}
				stmts.push({
					sql: `INSERT INTO holdings (symbol, name, qty, wacc, cost, wacc_status, ms_ltp, ms_prev_close, updated_at)
					      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					args: [r.symbol, r.name, r.qty, rate || null, rate ? rate * r.qty : null, status, r.ltp, r.prevClose, now]
				});
				for (const l of symbolLots) {
					stmts.push({
						sql: 'INSERT INTO lots (symbol, qty, rate, cost, date, source) VALUES (?, ?, ?, ?, ?, ?)',
						args: [r.symbol, l.qty, l.rate, l.cost, l.date, l.source]
					});
				}
			}
			// MeroShare returns the full history each time, so replace rather than accumulate.
			if (txs.length) stmts.push({ sql: 'DELETE FROM transactions', args: [] });
			for (const t of txs) {
				const id = createHash('sha1')
					.update([t.symbol, t.date, t.description, t.credit, t.debit, t.balance].join('|'))
					.digest('hex')
					.slice(0, 20);
				stmts.push({
					sql: `INSERT INTO transactions (id, symbol, date, description, credit, debit, balance)
					      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
					args: [id, t.symbol, t.date, t.description, t.credit, t.debit, t.balance]
				});
			}
			await batch(stmts);

			const profile: Profile = { name: s.name, demat: s.demat, dpName: creds.dpName, username: creds.username };
			await setKv('ms_profile', profile);
			await setKv('ms_last_sync', now);
			if (override) await saveCredentials(override);
			await log('meroshare', true, `${rows.length} holdings, ${txs.length} transactions`);

			// Market data for what you hold. Failures here shouldn't fail the sync.
			const symbols = rows.map((r) => r.symbol);
			await Promise.allSettled([refreshHistory(symbols), refreshFundamentals(symbols)]);
			return { holdings: rows.length, transactions: txs.length };
		} catch (err) {
			await log('meroshare', false, (err as Error).message);
			throw err;
		} finally {
			if (session) await ms.logout(session);
		}
	});
}

export function syncQuotes(force = false) {
	return exclusive(async () => {
		try {
			const n = await refreshQuotes(force);
			if (n) await log('quotes', true, `${n} prices`);
			return n;
		} catch (err) {
			await log('quotes', false, (err as Error).message);
			throw err;
		}
	});
}

/** After-close job: reference data, history for held scrips, then a MeroShare refresh. */
export async function dailyJob(): Promise<void> {
	const today = npt().date;
	await exclusive(async () => {
		try {
			await refreshSecurities();
			await refreshQuotes(true);
			const symbols = (await all<{ symbol: string }>('SELECT symbol FROM holdings')).map((r) => r.symbol);
			await refreshHistory(symbols);
			await refreshFundamentals(symbols);
			await log('daily', true, 'Reference data and history updated');
		} catch (err) {
			await log('daily', false, (err as Error).message);
		}
	});
	if (await getKv('ms_credentials')) await syncMeroShare().catch(() => undefined);
	await computeSignals()
		.then(() => pushEveningAlerts())
		.catch((err) => console.error('[signals]', (err as Error).message));
	await setKv('daily_done', today);
}
