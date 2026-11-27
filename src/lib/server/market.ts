// Market-wide signals. Once a day: download 4 years of daily closes for every scrip
// (one JSON file per month from YONEPSE), run the analysis engine on each equity, and
// store one compact row per symbol. Pages only read the stored rows.
import { env } from './env.ts';
import { all, batch, getKv, log, one, run, setKv } from './db.ts';
import {
	adjust,
	backtest,
	DEFAULT_SETTINGS,
	findSetup,
	flags,
	indicators,
	isSwingBuy,
	swingTrigger,
	swingBacktest,
	MIN_IDEA_SCORE,
	MIN_TURNOVER,
	mood,
	peOf,
	planHolding,
	score,
	size,
	snapshot,
	stats,
	zoneStatus,
	type BacktestStats,
	type Flags,
	type Fundamentals,
	type HoldingPlan,
	type IdeaKind,
	type Mood,
	type ScoreParts,
	type Series,
	type Settings,
	type Setup,
	type Snapshot
} from '../analysis.ts';
import type { Holding } from '../types.ts';
import type { InValue } from '@libsql/client';

const MONTHS = 60;
const SERIES_KEEP = 520; // ~2 years of sessions kept per symbol for charts

async function get<T>(path: string): Promise<T> {
	const res = await fetch(`${env.feedBase}/${path}`, { signal: AbortSignal.timeout(60_000) });
	if (!res.ok) throw new Error(`Feed ${path} returned ${res.status}`);
	return (await res.json()) as T;
}

interface MonthFile {
	dates: string[];
	columns: string[];
	series: Record<string, number[][]>;
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(n, items.length) }, async () => {
			while (next < items.length) {
				const i = next++;
				out[i] = await fn(items[i]);
			}
		})
	);
	return out;
}

type Hist = Map<string, Series>;

/** Everything stored so far, oldest first. One row per scrip. */
export async function loadHistory(): Promise<Hist> {
	const rows = await all<{ symbol: string; d: string; c: string; t: string }>('SELECT symbol, d, c, t FROM history');
	const map: Hist = new Map();
	for (const r of rows) map.set(r.symbol, { dates: JSON.parse(r.d), close: JSON.parse(r.c), turnover: JSON.parse(r.t) });
	return map;
}

/**
 * Extends the stored history from the source. The first run downloads everything
 * (about 60 monthly files); after that only the current month's file is fetched.
 * The last week is replaced each time so late corrections from the source are picked
 * up. If the source is down, nothing is lost: analysis runs on what is stored.
 */
export async function syncHistory(hist: Hist): Promise<{ backfilled: boolean; fetched: number; to: string }> {
	const manifest = await get<{ availableMonths: string[] }>('ltp/manifest.json');
	const months = [...manifest.availableMonths].sort();
	const backfill = hist.size === 0;
	let last = '';
	for (const s of hist.values()) if (s.dates.length && s.dates.at(-1)! > last) last = s.dates.at(-1)!;
	const cutoff = last ? new Date(new Date(last).getTime() - 7 * 864e5).toISOString().slice(0, 10) : '';
	const targets = backfill ? months.slice(-MONTHS) : months.filter((m) => m >= cutoff.slice(0, 7));
	if (!targets.length) return { backfilled: false, fetched: 0, to: last };

	const files = await pool(targets, 6, (m) => get<MonthFile>(`ltp/monthly/${m}.json`));
	const changed = new Set<string>();
	for (const file of files) {
		const iL = file.columns.indexOf('ltp');
		const iT = file.columns.indexOf('turnover');
		for (const [symbol, points] of Object.entries(file.series)) {
			let s = hist.get(symbol);
			if (!s) hist.set(symbol, (s = { dates: [], close: [], turnover: [] }));
			if (cutoff && !changed.has(symbol)) {
				// Drop the stored tail that the fresh file will replace.
				let n = s.dates.length;
				while (n > 0 && s.dates[n - 1] >= cutoff) n--;
				if (n < s.dates.length) {
					s.dates.length = s.close.length = s.turnover.length = n;
				}
			}
			for (const p of [...points].sort((a, b) => a[0] - b[0])) {
				const d = file.dates[p[0]];
				if (!d || !(p[iL] > 0)) continue;
				if (s.dates.length && d <= s.dates.at(-1)!) continue;
				s.dates.push(d);
				s.close.push(p[iL]);
				s.turnover.push(iT >= 0 ? Math.round(p[iT] || 0) : 0);
				changed.add(symbol);
			}
		}
	}
	const stmts = [...changed].map((symbol) => {
		const s = hist.get(symbol)!;
		return {
			sql: `INSERT INTO history (symbol, d, c, t, last) VALUES (?, ?, ?, ?, ?)
			      ON CONFLICT(symbol) DO UPDATE SET d=excluded.d, c=excluded.c, t=excluded.t, last=excluded.last`,
			args: [symbol, JSON.stringify(s.dates), JSON.stringify(s.close), JSON.stringify(s.turnover), s.dates.at(-1)!] as InValue[]
		};
	});
	// Rows are large on a backfill, so write in small batches.
	for (let i = 0; i < stmts.length; i += 20) await batch(stmts.slice(i, i + 20));
	let to = '';
	for (const s of hist.values()) if (s.dates.length && s.dates.at(-1)! > to) to = s.dates.at(-1)!;
	return { backfilled: backfill, fetched: files.length, to };
}

interface Report {
	fy?: string;
	quarter?: string;
	pe?: number;
	eps?: number;
	net_worth_per_share?: number;
}
const Q: Record<string, number> = { 'First Quarter': 1, 'Second Quarter': 2, 'Third Quarter': 3, 'Fourth Quarter': 4 };
const fyYear = (r: Report) => Number((r.fy ?? '0').slice(0, 4)) || 0;
const rank = (r: Report) => fyYear(r) * 10 + (r.quarter ? (Q[r.quarter] ?? 0) : 5);

export async function loadAllFundamentals(): Promise<Map<string, Fundamentals>> {
	const rows = await get<{ symbol: string; reports?: Report[] }[]>('company/financials.json');
	const map = new Map<string, Fundamentals>();
	for (const r of rows) {
		if (!r.reports?.length) continue;
		const sorted = [...r.reports].sort((a, b) => rank(b) - rank(a));
		const latest = sorted[0];
		const prior = sorted.find((x) => x.quarter === latest.quarter && fyYear(x) === fyYear(latest) - 1);
		const growth =
			latest.eps !== undefined && prior?.eps && prior.eps > 0 ? latest.eps / prior.eps - 1 : null;
		map.set(r.symbol, {
			eps: latest.eps ?? null,
			pe: latest.pe ?? null,
			bvps: latest.net_worth_per_share ?? null,
			epsGrowth: growth,
			period: [latest.quarter, latest.fy].filter(Boolean).join(', ') || null
		});
	}
	return map;
}

export interface SignalData {
	snap: Snapshot;
	flags: Flags;
	setup: Setup | null;
	parts: ScoreParts;
	/** Kitta's dip entry replayed on this stock, and buying at the close instead. */
	bt: BacktestStats;
	btClose: BacktestStats;
	/** Why a well-scored stock isn't a buy right now. */
	blocked: string | null;
	f: Fundamentals | null;
	pe: number | null;
	sectorPe: number | null;
	adjustments: { date: string; ratio: number }[];
	asOf: string;
	/** Oversold swing: buy signal today, and the rule replayed on this stock. */
	swing: { buy: boolean; bt: BacktestStats; trigger?: number | null };
	/** Sessions in the stored series, for counting swing hold time. */
	dates?: string[];
}

export interface Evidence {
	dip: BacktestStats;
	atClose: BacktestStats;
	danger: BacktestStats;
	normal: BacktestStats;
	random: BacktestStats;
	swing: BacktestStats & { days: number };
	swingBase: BacktestStats;
	from: string;
	to: string;
}

export interface Meta {
	computedAt: string;
	asOf: string;
	universe: number;
	ideas: number;
	mood: Mood;
	evidence: Evidence;
}

const median = (v: number[]) => {
	if (!v.length) return null;
	const s = [...v].sort((a, b) => a - b);
	return s[Math.floor(s.length / 2)];
};

function blockedReason(fl: Flags, s: Snapshot, f: Fundamentals | null, parts: ScoreParts): string | null {
	if (parts.total < MIN_IDEA_SCORE) return null;
	if (f && (f.eps ?? 0) <= 0) return 'Reporting a loss';
	if (s.turnover20 < MIN_TURNOVER) return 'Too thinly traded';
	if (fl.falling) return `Down ${Math.abs(s.ret5d * 100).toFixed(0)}% this week. Wait for it to settle`;
	if (fl.danger) return 'Overextended. Wait for a cool-off';
	if (fl.volatile) return 'Swinging too much day to day';
	return null;
}

let computing: Promise<Meta> | null = null;

/** Recomputes signals for every listed equity. Takes ~10–30 s, mostly downloading. */
export function computeSignals(): Promise<Meta> {
	computing ??= (async () => {
		const t0 = Date.now();
		try {
			const seriesMap = await loadHistory();
			try {
				const r = await syncHistory(seriesMap);
				if (r.fetched) await log('history', true, r.backfilled ? `Stored ${seriesMap.size} scrips back to ${MONTHS} months, to ${r.to}` : `Extended to ${r.to}`);
			} catch (err) {
				// Source unreachable: carry on with what is stored.
				await log('history', false, `Source unavailable, using stored prices. ${(err as Error).message}`);
				if (!seriesMap.size) throw err;
			}
			const [funds, set] = await Promise.all([loadAllFundamentals().catch(() => new Map<string, Fundamentals>()), getSettings()]);
			const secs = await all<{ symbol: string; name: string; sector: string; instrument: string | null }>(
				'SELECT symbol, name, sector, instrument FROM securities'
			);
			const equities = secs.filter((s) => !s.instrument || s.instrument === 'Equity');
			const latest = [...seriesMap.values()].reduce((m, s) => (s.dates.at(-1)! > m ? s.dates.at(-1)! : m), '');
			const earliest = [...seriesMap.values()].reduce((m, s) => (s.dates[0] < m ? s.dates[0] : m), latest);
			const cutoff = new Date(new Date(latest).getTime() - 14 * 864e5).toISOString().slice(0, 10);

			type Work = { sec: (typeof equities)[number]; s: Series; ind: ReturnType<typeof indicators>; snap: Snapshot; events: { date: string; ratio: number }[] };
			const work: Work[] = [];
			for (const sec of equities) {
				const raw = seriesMap.get(sec.symbol);
				if (!raw || raw.close.length < 80 || raw.dates.at(-1)! < cutoff) continue;
				const adj = adjust(raw);
				const ind = indicators(adj);
				work.push({ sec, s: adj, ind, snap: snapshot(ind, adj.close.length - 1), events: adj.events });
			}

			const sectorPes = new Map<string, number[]>();
			for (const w of work) {
				const pe = peOf(w.snap.price, funds.get(w.sec.symbol) ?? null);
				if (pe && pe < 300) sectorPes.set(w.sec.sector, [...(sectorPes.get(w.sec.sector) ?? []), pe]);
			}

			const ev = { dip: [] as number[], atClose: [] as number[], danger: [] as number[], normal: [] as number[], random: [] as number[], swing: [] as number[], swingBase: [] as number[], swingDays: 0 };
			const stmts: { sql: string; args: InValue[] }[] = [];
			let ideas = 0;
			for (const w of work) {
				const f = funds.get(w.sec.symbol) ?? null;
				const i = w.s.close.length - 1;
				const ctx = { sectorPe: median(sectorPes.get(w.sec.sector) ?? []) };
				const parts = score(w.snap, f, ctx);
				const setup = findSetup(w.snap, f, parts, ctx, set);
				if (setup) ideas++;
				const bt = backtest(w.s, w.ind);
				ev.dip.push(...bt.dip);
				ev.atClose.push(...bt.atClose);
				ev.danger.push(...bt.danger);
				ev.normal.push(...bt.normal);
				ev.random.push(...bt.random);
				const sw = swingBacktest(w.s, w.ind);
				ev.swing.push(...sw.trades);
				ev.swingBase.push(...sw.baseline);
				ev.swingDays += sw.days;
				const fl = flags(w.snap);
				const data: SignalData = {
					snap: w.snap,
					flags: fl,
					setup,
					parts,
					bt: stats(bt.dip),
					btClose: stats(bt.atClose),
					blocked: setup ? null : blockedReason(fl, w.snap, f, parts),
					f,
					pe: peOf(w.snap.price, f),
					sectorPe: ctx.sectorPe,
					adjustments: w.events.slice(0, 5),
					asOf: w.s.dates[i],
					swing: { buy: isSwingBuy(w.snap, f), bt: stats(sw.trades), trigger: swingTrigger(w.ind.close) }
				};
				const from = Math.max(0, w.s.close.length - SERIES_KEEP);
				const series = { d: w.s.dates.slice(from), c: w.s.close.slice(from).map((x) => Math.round(x * 100) / 100) };
				stmts.push({
					sql: `INSERT INTO signals (symbol, name, sector, score, kind, data, series, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
					      ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, sector=excluded.sector, score=excluded.score,
					      kind=excluded.kind, data=excluded.data, series=excluded.series, updated_at=excluded.updated_at`,
					args: [w.sec.symbol, w.sec.name, w.sec.sector, parts.total, setup?.kind ?? null, JSON.stringify(data), JSON.stringify(series), data.asOf]
				});
			}
			await batch(stmts);
			await run('DELETE FROM signals WHERE updated_at < ?', [cutoff]);

			const meta: Meta = {
				computedAt: new Date().toISOString(),
				asOf: latest,
				universe: work.length,
				ideas,
				mood: mood(work.map((w) => w.snap)),
				evidence: { dip: stats(ev.dip), atClose: stats(ev.atClose), danger: stats(ev.danger), normal: stats(ev.normal), random: stats(ev.random), swing: { ...stats(ev.swing), days: ev.swing.length ? ev.swingDays / ev.swing.length : 0 }, swingBase: stats(ev.swingBase), from: earliest, to: latest }
			};
			await setKv('signals_meta', meta);
			await log('signals', true, `${work.length} stocks analysed, ${ideas} buy ideas, in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
			return meta;
		} catch (err) {
			await log('signals', false, (err as Error).message);
			throw err;
		} finally {
			computing = null;
		}
	})();
	return computing;
}

// ---------- reads for pages ----------

export async function getSettings(): Promise<Settings> {
	return { ...DEFAULT_SETTINGS, ...((await getKv<Partial<Settings>>('settings')) ?? {}) };
}

export const getMeta = () => getKv<Meta>('signals_meta');

export interface Idea {
	symbol: string;
	name: string;
	sector: string;
	score: number;
	kind: IdeaKind | null;
	data: SignalData;
	ltp: number;
	pct: number | null;
	zone: 'in' | 'above' | 'below' | null;
	watched: boolean;
	held: boolean;
}

async function rows(where = '', args: InValue[] = []) {
	const r = await all<{ symbol: string; name: string; sector: string; score: number; kind: string | null; data: string; ltp: number | null; pct: number | null; watched: number | null; held: number | null }>(
		`SELECT s.symbol, s.name, s.sector, s.score, s.kind, s.data, q.ltp, q.pct,
		        (SELECT 1 FROM watchlist w WHERE w.symbol = s.symbol) AS watched,
		        (SELECT 1 FROM holdings h WHERE h.symbol = s.symbol) AS held
		 FROM signals s LEFT JOIN quotes q ON q.symbol = s.symbol ${where}`,
		args
	);
	return r.map((x): Idea => {
		const data = JSON.parse(x.data) as SignalData;
		const ltp = Number(x.ltp ?? data.snap.price);
		return {
			symbol: x.symbol,
			name: x.name,
			sector: x.sector,
			score: Number(x.score),
			kind: (x.kind as IdeaKind) ?? null,
			data,
			ltp,
			pct: x.pct === null ? null : Number(x.pct),
			zone: data.setup ? zoneStatus(ltp, data.setup.entryLow, data.setup.entryHigh) : null,
			watched: Boolean(x.watched),
			held: Boolean(x.held)
		};
	});
}

export const getIdeas = () => rows();

export async function getIdea(symbol: string) {
	const [idea] = await rows('WHERE s.symbol = ?', [symbol]);
	if (!idea) return null;
	const s = await one<{ series: string }>('SELECT series FROM signals WHERE symbol = ?', [symbol]);
	const series = s ? (JSON.parse(s.series) as { d: string[]; c: number[] }) : { d: [], c: [] };
	return { idea, points: series.d.map((d, i) => ({ date: d, close: series.c[i] })) };
}

/** Capital the sizing rules work from: portfolio value plus any cash you've entered. */
export const capitalOf = (portfolioValue: number, set: Settings) => portfolioValue + (set.cash || 0);

/** `portfolioValue` must be the whole portfolio, even when planning a single holding. */
export async function getPlans(holdings: Holding[], portfolioValue = holdings.reduce((a, h) => a + h.value, 0)): Promise<Map<string, HoldingPlan>> {
	const out = new Map<string, HoldingPlan>();
	if (!holdings.length) return out;
	const [set, meta, ideas, lotRows] = await Promise.all([
		getSettings(),
		getMeta(),
		rows(`WHERE s.symbol IN (${holdings.map(() => '?').join(',')})`, holdings.map((h) => h.symbol)),
		all<{ symbol: string; qty: number; date: string | null }>('SELECT symbol, qty, date FROM lots')
	]);
	const capital = capitalOf(portfolioValue, set);
	const bySym = new Map(ideas.map((i) => [i.symbol, i]));
	for (const h of holdings) {
		const idea = bySym.get(h.symbol);
		if (!idea) continue;
		const { snap, setup, parts, f } = idea.data;
		const sizing = setup ? size(capital, (setup.entryLow + setup.entryHigh) / 2, setup.stop, set, meta?.mood.sizeFactor ?? 1, h.value) : null;
		const lots = lotRows.filter((l) => l.symbol === h.symbol).map((l) => ({ qty: Number(l.qty), date: l.date }));
		out.set(
			h.symbol,
			planHolding({ qty: h.qty, ltp: h.ltp, wacc: h.wacc, cost: h.cost, pnlPct: h.pnlPct, weight: h.weight, lots }, { ...snap, price: h.ltp || snap.price }, f, parts, setup, sizing, set)
		);
	}
	return out;
}

export async function toggleWatch(symbol: string): Promise<boolean> {
	const had = await one('SELECT 1 FROM watchlist WHERE symbol = ?', [symbol]);
	if (had) await run('DELETE FROM watchlist WHERE symbol = ?', [symbol]);
	else await run(`INSERT INTO watchlist (symbol, added_at) VALUES (?, datetime('now'))`, [symbol]);
	return !had;
}

/** Signals are stale if they predate the latest daily close we know about. */
export async function signalsStale(): Promise<boolean> {
	const meta = await getMeta();
	if (!meta) return true;
	return Date.now() - new Date(meta.computedAt).getTime() > 20 * 3600_000;
}

// ---------- swing tracking ----------

export interface Swing {
	symbol: string;
	entryDate: string;
	entryPrice: number;
	qty: number | null;
	ltp: number;
	rsi: number;
	sessions: number;
	exit: 'rsi' | 'time' | null;
}

export async function getSwings(): Promise<Swing[]> {
	const { isSwingExit } = await import('../analysis.ts');
	const rows = await all<{ symbol: string; entry_date: string; entry_price: number; qty: number | null; data: string | null; series: string | null; ltp: number | null }>(
		`SELECT w.symbol, w.entry_date, w.entry_price, w.qty, s.data, s.series, q.ltp
		 FROM swings w LEFT JOIN signals s ON s.symbol = w.symbol LEFT JOIN quotes q ON q.symbol = w.symbol`
	);
	return rows.map((r) => {
		const data = r.data ? (JSON.parse(r.data) as SignalData) : null;
		const d = r.series ? (JSON.parse(r.series) as { d: string[] }).d : [];
		const sessions = d.filter((x) => x > r.entry_date).length;
		const rsi = data?.snap.rsi ?? 50;
		return {
			symbol: r.symbol,
			entryDate: r.entry_date,
			entryPrice: Number(r.entry_price),
			qty: r.qty === null ? null : Number(r.qty),
			ltp: Number(r.ltp ?? data?.snap.price ?? r.entry_price),
			rsi,
			sessions,
			exit: isSwingExit(rsi, sessions)
		};
	});
}

export async function trackSwing(symbol: string, price: number, qty: number | null, date: string): Promise<void> {
	await run(
		`INSERT INTO swings (symbol, entry_date, entry_price, qty) VALUES (?, ?, ?, ?)
		 ON CONFLICT(symbol) DO UPDATE SET entry_date=excluded.entry_date, entry_price=excluded.entry_price, qty=excluded.qty`,
		[symbol, date, price, qty]
	);
}

export const untrackSwing = (symbol: string) => run('DELETE FROM swings WHERE symbol = ?', [symbol]);
