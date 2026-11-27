// Market data from YONEPSE (github.com/Shubhamnpk/yonepse): JSON files that scheduled
// GitHub Actions commit to the repo every 30 minutes in market hours. Read straight
// from raw.githubusercontent.com (5-minute CDN cache); the GitHub Pages mirror lags.
import { env } from './env.ts';
import { all, batch, getKv, setKv } from './db.ts';
import type { InValue } from '@libsql/client';

async function get<T>(path: string): Promise<T> {
	const res = await fetch(`${env.feedBase}/${path}`, { signal: AbortSignal.timeout(30_000) });
	if (!res.ok) throw new Error(`Feed ${path} returned ${res.status}`);
	return (await res.json()) as T;
}

interface LiveRow {
	symbol: string;
	ltp: number;
	previous_close: number;
	change: number;
	percent_change: number;
	high: number;
	low: number;
	volume: number;
	last_updated: string;
}

/** Latest traded prices for every listed scrip. Skips the write when nothing changed. */
export async function refreshQuotes(force = false): Promise<number> {
	const rows = await get<LiveRow[]>('nepse_data.json');
	const asOf = rows.reduce((m, r) => (r.last_updated > m ? r.last_updated : m), '');
	if (!force && asOf && asOf === (await getKv<string>('quotes_as_of'))) return 0;
	await batch(
		rows
			.filter((r) => r.symbol && r.ltp > 0)
			.map((r) => ({
				sql: `INSERT INTO quotes (symbol, ltp, prev_close, change, pct, high, low, volume, as_of)
				      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
				      ON CONFLICT(symbol) DO UPDATE SET ltp=excluded.ltp, prev_close=excluded.prev_close,
				      change=excluded.change, pct=excluded.pct, high=excluded.high, low=excluded.low,
				      volume=excluded.volume, as_of=excluded.as_of`,
				args: [r.symbol, r.ltp, r.previous_close, r.change, r.percent_change, r.high, r.low, r.volume, r.last_updated]
			}))
	);
	await setKv('quotes_as_of', asOf);
	return rows.length;
}

export async function marketOpen(): Promise<boolean | null> {
	try {
		return (await get<{ is_open: boolean }>('market/status.json')).is_open;
	} catch {
		return null;
	}
}

interface Security {
	symbol: string;
	securityName?: string;
	companyName?: string;
	sectorName?: string;
	instrumentType?: string;
}

export async function refreshSecurities(): Promise<void> {
	const rows = await get<Security[]>('other/securities.json');
	await batch(
		rows
			.filter((r) => r.symbol)
			.map((r) => ({
				sql: `INSERT INTO securities (symbol, name, sector, instrument) VALUES (?, ?, ?, ?)
				      ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, sector=excluded.sector, instrument=excluded.instrument`,
				args: [r.symbol, r.companyName ?? r.securityName ?? r.symbol, r.sectorName ?? 'Others', r.instrumentType ?? null]
			}))
	);
}

interface Financials {
	symbol: string;
	reports?: { fy?: string; quarter?: string; pe?: number; eps?: number; net_worth_per_share?: number }[];
}

const QUARTERS: Record<string, number> = { 'First Quarter': 1, 'Second Quarter': 2, 'Third Quarter': 3, 'Fourth Quarter': 4 };
function reportRank(r: { fy?: string; quarter?: string }): number {
	const year = Number((r.fy ?? '0').slice(0, 4)) || 0;
	return year * 10 + (r.quarter ? (QUARTERS[r.quarter] ?? 0) : 5);
}

/** Latest reported EPS, P/E and book value per share, for the symbols you hold. */
export async function refreshFundamentals(symbols: string[]): Promise<void> {
	if (!symbols.length) return;
	const want = new Set(symbols);
	const rows = await get<Financials[]>('company/financials.json');
	const stmts: { sql: string; args: InValue[] }[] = [];
	for (const r of rows) {
		if (!want.has(r.symbol) || !r.reports?.length) continue;
		const latest = [...r.reports].sort((a, b) => reportRank(b) - reportRank(a))[0];
		stmts.push({
			sql: `INSERT INTO fundamentals (symbol, eps, pe, bvps, period) VALUES (?, ?, ?, ?, ?)
			      ON CONFLICT(symbol) DO UPDATE SET eps=excluded.eps, pe=excluded.pe, bvps=excluded.bvps, period=excluded.period`,
			args: [r.symbol, latest.eps ?? null, latest.pe ?? null, latest.net_worth_per_share ?? null, [latest.quarter, latest.fy].filter(Boolean).join(', ')]
		});
	}
	await batch(stmts);
}

interface MonthFile {
	dates: string[];
	columns: string[];
	series: Record<string, number[][]>;
}

function lastMonths(n: number, from = new Date()): string[] {
	const out: string[] = [];
	const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
	for (let i = 0; i < n; i++) {
		out.push(d.toISOString().slice(0, 7));
		d.setUTCMonth(d.getUTCMonth() - 1);
	}
	return out;
}

/**
 * Daily closes for the given symbols. Each monthly file holds every scrip, so one
 * download covers the whole portfolio. Backfills `months` the first time, then
 * only refreshes the current and previous month.
 */
export async function refreshHistory(symbols: string[], months = 24): Promise<void> {
	if (!symbols.length) return;
	const manifest = await get<{ availableMonths: string[] }>('ltp/manifest.json');
	const available = new Set(manifest.availableMonths);
	const have = new Set(
		(await all<{ symbol: string }>('SELECT DISTINCT symbol FROM prices_daily')).map((r) => r.symbol)
	);
	const needsBackfill = symbols.some((s) => !have.has(s));
	const targets = (needsBackfill ? lastMonths(months) : lastMonths(2)).filter((m) => available.has(m));
	const want = new Set(symbols);

	for (const month of targets) {
		const file = await get<MonthFile>(`ltp/monthly/${month}.json`);
		const iLtp = file.columns.indexOf('ltp');
		const iVol = file.columns.indexOf('volume');
		const stmts: { sql: string; args: InValue[] }[] = [];
		for (const [symbol, points] of Object.entries(file.series)) {
			if (!want.has(symbol)) continue;
			// Skip months already stored for symbols that were backfilled before.
			if (needsBackfill && have.has(symbol) && month < lastMonths(2)[1]) continue;
			for (const p of points) {
				const date = file.dates[p[0]];
				if (!date || !(p[iLtp] > 0)) continue;
				stmts.push({
					sql: `INSERT INTO prices_daily (symbol, date, close, volume) VALUES (?, ?, ?, ?)
					      ON CONFLICT(symbol, date) DO UPDATE SET close=excluded.close, volume=excluded.volume`,
					args: [symbol, date, p[iLtp], iVol >= 0 ? p[iVol] : null]
				});
			}
		}
		await batch(stmts);
	}
}
