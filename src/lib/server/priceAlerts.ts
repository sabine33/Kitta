// Your own price alerts: "tell me when NABIL goes above 900 / below 780".
// Each fires once, then waits in the list (re-arm it, or delete it).
import { all, one, run } from './db.ts';
import { deliver } from './alerts.ts';
import { getSettings } from './market.ts';

export interface PriceAlert {
	id: number;
	symbol: string;
	dir: 'above' | 'below';
	price: number;
	note: string;
	ltp: number | null;
	createdAt: string;
	firedAt: string | null;
	firedPrice: number | null;
}

export async function listPriceAlerts(): Promise<PriceAlert[]> {
	const rows = await all<{ id: number; symbol: string; dir: string; price: number; note: string | null; created_at: string; fired_at: string | null; fired_price: number | null; ltp: number | null }>(
		`SELECT a.id, a.symbol, a.dir, a.price, a.note, a.created_at, a.fired_at, a.fired_price, q.ltp
		 FROM price_alerts a LEFT JOIN quotes q ON q.symbol = a.symbol ORDER BY a.fired_at IS NOT NULL, a.id DESC`
	);
	return rows.map((r) => ({ id: Number(r.id), symbol: r.symbol, dir: r.dir === 'below' ? 'below' : 'above', price: Number(r.price), note: r.note ?? '', ltp: r.ltp === null ? null : Number(r.ltp), createdAt: r.created_at, firedAt: r.fired_at, firedPrice: r.fired_price === null ? null : Number(r.fired_price) }));
}

export class AlertError extends Error {}

export async function addPriceAlert(symbolRaw: string, dir: string, price: number, note: string): Promise<void> {
	const symbol = symbolRaw.trim().toUpperCase();
	if (!/^[A-Z0-9]{2,12}$/.test(symbol)) throw new AlertError('Enter a stock symbol, like NABIL.');
	if (dir !== 'above' && dir !== 'below') throw new AlertError('Choose above or below.');
	if (!Number.isFinite(price) || price <= 0) throw new AlertError('Enter a price above zero.');
	const q = await one<{ ltp: number }>('SELECT ltp FROM quotes WHERE symbol = ?', [symbol]);
	if (!q) throw new AlertError(`${symbol} isn’t a listed stock Kitta has a price for.`);
	const ltp = Number(q.ltp);
	if (dir === 'above' && price <= ltp) throw new AlertError(`${symbol} is already at ${ltp.toFixed(1)}. Pick a price above that.`);
	if (dir === 'below' && price >= ltp) throw new AlertError(`${symbol} is already at ${ltp.toFixed(1)}. Pick a price below that.`);
	const n = await one<{ n: number }>('SELECT COUNT(*) AS n FROM price_alerts WHERE fired_at IS NULL');
	if (Number(n?.n ?? 0) >= 100) throw new AlertError('You have 100 active alerts. Delete some first.');
	await run(`INSERT INTO price_alerts (symbol, dir, price, note, created_at) VALUES (?, ?, ?, ?, datetime('now'))`, [symbol, dir, Math.round(price * 10) / 10, note.trim().slice(0, 80)]);
}

export const removePriceAlert = (id: number) => run('DELETE FROM price_alerts WHERE id = ?', [id]);
export const rearmPriceAlert = (id: number) => run('UPDATE price_alerts SET fired_at = NULL, fired_price = NULL WHERE id = ?', [id]);

/** Compare live quotes with your alerts. Called every 10 minutes during market hours. */
export async function checkPriceAlerts(): Promise<number> {
	const hit = (await listPriceAlerts()).filter((a) => !a.firedAt && a.ltp !== null && (a.dir === 'above' ? a.ltp >= a.price : a.ltp <= a.price));
	if (!hit.length) return 0;
	const { ntfyTopic } = await getSettings();
	let n = 0;
	for (const a of hit) {
		const ok = await deliver(
			{ key: `price:${a.id}`, symbol: a.symbol, url: `/ideas/${a.symbol}`, tone: a.dir === 'above' ? 'up' : 'down', title: `${a.symbol} is ${a.dir} ${a.price}`, body: `Now ${a.ltp!.toFixed(1)}.${a.note ? ` ${a.note}` : ''}` },
			ntfyTopic
		);
		// If nothing could deliver it, leave it armed so it tries again next tick.
		if (ok) {
			await run(`UPDATE price_alerts SET fired_at = datetime('now'), fired_price = ? WHERE id = ?`, [a.ltp, a.id]);
			n++;
		}
	}
	return n;
}
