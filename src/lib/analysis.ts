// Signals engine. Pure functions over daily closes and fundamentals: indicators, a
// 0–100 score, buy ideas with entry/stop/targets, a backtest and a plan for each
// holding. No I/O here, so it runs the same in the daily job and in tests.
//
// The rules follow what held up on NEPSE data (2022–2026, liquid equities, after
// fees and CGT), not textbook setups. Momentum, breakout and pullback-to-average
// rules all lost money there. What helped:
//   - buying on a dip with a limit ~1 ATR under the close instead of at the close;
//   - avoiding very volatile or overextended stocks and ones still falling hard
//     this week (they lagged the market over the next quarter).
// Caveat: the filters did not beat a random liquid stock on average (0.3% vs 1.4% over 90
// sessions); the dip entry only beat buying at the close on the same days. See the README.
// Stops cut the worst losses roughly in half but lower the average return, so they
// are presented as insurance. Fundamentals drive which stock; price drives when.
//
// Inputs are close-only (YONEPSE has no intraday high/low), so "ATR" is the
// 14-day average absolute close-to-close move.

import { estimateSell, FEES, type Lot } from './fees.ts';

export interface Series {
	dates: string[];
	close: number[];
	turnover: number[];
}

export interface Fundamentals {
	eps: number | null;
	pe: number | null;
	bvps: number | null;
	/** Year-on-year EPS change for the same quarter, as a fraction. */
	epsGrowth: number | null;
	period: string | null;
}

// ---------- corporate actions ----------

/** NEPSE's daily circuit is ±10%, so a bigger one-day drop is a bonus/right adjustment. */
export const ADJUST_THRESHOLD = 0.885;

/** Back-adjusts closes so bonus and right share price drops don't look like crashes. */
export function adjust(s: Series): Series & { events: { date: string; ratio: number }[] } {
	const n = s.close.length;
	const close = new Array<number>(n);
	const events: { date: string; ratio: number }[] = [];
	if (!n) return { ...s, close: [], events };
	let f = 1;
	close[n - 1] = s.close[n - 1];
	for (let i = n - 2; i >= 0; i--) {
		const r = s.close[i + 1] / s.close[i];
		if (r < ADJUST_THRESHOLD && r > 0.2) {
			f *= r;
			events.push({ date: s.dates[i + 1], ratio: r });
		}
		close[i] = s.close[i] * f;
	}
	return { dates: s.dates, close, turnover: s.turnover, events };
}

// ---------- indicators ----------

export function sma(v: number[], n: number): number[] {
	const out = new Array<number>(v.length).fill(NaN);
	let sum = 0;
	for (let i = 0; i < v.length; i++) {
		sum += v[i];
		if (i >= n) sum -= v[i - n];
		if (i >= n - 1) out[i] = sum / n;
	}
	return out;
}

export function ema(v: number[], n: number): number[] {
	const out = new Array<number>(v.length).fill(NaN);
	const k = 2 / (n + 1);
	let prev = NaN;
	for (let i = 0; i < v.length; i++) {
		prev = i === 0 ? v[0] : v[i] * k + prev * (1 - k);
		if (i >= n - 1) out[i] = prev;
	}
	return out;
}

/** Wilder's RSI. */
export function rsi(v: number[], n = 14): number[] {
	const out = new Array<number>(v.length).fill(NaN);
	let gain = 0;
	let loss = 0;
	for (let i = 1; i < v.length; i++) {
		const d = v[i] - v[i - 1];
		const g = Math.max(d, 0);
		const l = Math.max(-d, 0);
		if (i <= n) {
			gain += g / n;
			loss += l / n;
		} else {
			gain = (gain * (n - 1) + g) / n;
			loss = (loss * (n - 1) + l) / n;
		}
		if (i >= n) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
	}
	return out;
}

/** Average absolute daily move, a close-only stand-in for ATR. */
export function atr(v: number[], n = 14): number[] {
	const moves = v.map((x, i) => (i ? Math.abs(x - v[i - 1]) : 0));
	const out = new Array<number>(v.length).fill(NaN);
	let a = NaN;
	for (let i = 1; i < v.length; i++) {
		a = i <= n ? (isNaN(a) ? moves[i] : a + (moves[i] - a) / i) : (a * (n - 1) + moves[i]) / n;
		if (i >= n) out[i] = a;
	}
	return out;
}

function windowMax(v: number[], from: number, to: number): number {
	let m = -Infinity;
	for (let i = Math.max(0, from); i <= to; i++) if (v[i] > m) m = v[i];
	return m;
}
function windowMin(v: number[], from: number, to: number): number {
	let m = Infinity;
	for (let i = Math.max(0, from); i <= to; i++) if (v[i] < m) m = v[i];
	return m;
}
function windowAvg(v: number[], from: number, to: number): number {
	let s = 0;
	let c = 0;
	for (let i = Math.max(0, from); i <= to; i++) {
		s += v[i] || 0;
		c++;
	}
	return c ? s / c : 0;
}

export interface Indicators {
	close: number[];
	sma20: number[];
	sma50: number[];
	sma200: number[];
	rsi: number[];
	atr: number[];
	macdHist: number[];
	turnover: number[];
}

export function indicators(s: Series): Indicators {
	const c = s.close;
	const e12 = ema(c, 12);
	const e26 = ema(c, 26);
	const macd = c.map((_, i) => e12[i] - e26[i]);
	const signal = ema(macd.map((x) => (isNaN(x) ? 0 : x)), 9);
	return {
		close: c,
		sma20: sma(c, 20),
		sma50: sma(c, 50),
		sma200: sma(c, 200),
		rsi: rsi(c),
		atr: atr(c),
		macdHist: macd.map((x, i) => x - signal[i]),
		turnover: s.turnover
	};
}

export interface Snapshot {
	price: number;
	sma20: number;
	sma50: number;
	sma200: number | null;
	rsi: number;
	atr: number;
	high20: number;
	high60: number;
	low20: number;
	high52: number;
	low52: number;
	/** 0 at the 52-week low, 1 at the high. */
	pos52: number;
	ret1m: number;
	ret3m: number;
	ret6m: number;
	/** Average daily turnover over 20 sessions, in rupees. */
	turnover20: number;
	/** Last 5 sessions' turnover relative to the 50-session average. */
	turnoverRatio: number;
	trend: 'up' | 'down' | 'sideways';
	sma50Rising: boolean;
	/** ATR as a share of price. */
	vol: number;
	/** Distance above the 200-day average (or 50-day if not enough history). */
	stretch: number;
	ret5d: number;
	low60: number;
}

export function snapshot(ind: Indicators, i: number): Snapshot {
	const c = ind.close;
	const p = c[i];
	const s200 = isNaN(ind.sma200[i]) ? null : ind.sma200[i];
	const s50 = ind.sma50[i];
	const rising = i >= 10 && s50 > ind.sma50[i - 10];
	const falling = i >= 10 && s50 < ind.sma50[i - 10];
	const ref = s200 ?? s50;
	let trend: Snapshot['trend'] = 'sideways';
	if (p > ref && s50 >= ref && rising) trend = 'up';
	else if (p < ref && s50 <= ref && falling) trend = 'down';
	const high52 = windowMax(c, i - 245, i);
	const low52 = windowMin(c, i - 245, i);
	const ago = (n: number) => (i >= n ? c[i - n] : c[0]);
	const t50 = windowAvg(ind.turnover, i - 49, i);
	return {
		price: p,
		sma20: ind.sma20[i],
		sma50: s50,
		sma200: s200,
		rsi: ind.rsi[i],
		atr: Math.max(ind.atr[i] || 0, p * 0.01),
		high20: windowMax(c, i - 19, i),
		high60: windowMax(c, i - 59, i),
		low20: windowMin(c, i - 19, i),
		high52,
		low52,
		pos52: high52 > low52 ? (p - low52) / (high52 - low52) : 0.5,
		ret1m: p / ago(21) - 1,
		ret3m: p / ago(63) - 1,
		ret6m: p / ago(126) - 1,
		turnover20: windowAvg(ind.turnover, i - 19, i),
		turnoverRatio: t50 ? windowAvg(ind.turnover, i - 4, i) / t50 : 1,
		trend,
		sma50Rising: rising,
		vol: (ind.atr[i] || 0) / p,
		stretch: p / ref - 1,
		ret5d: p / ago(5) - 1,
		low60: windowMin(c, i - 59, i)
	};
}

// ---------- risk flags ----------

export interface Flags {
	volatile: boolean;
	stretched: boolean;
	ranUp: boolean;
	falling: boolean;
	/** Two or more of volatile / stretched / ran up: historically lagged the market. */
	danger: boolean;
}

export function flags(s: Snapshot): Flags {
	const volatile = s.vol >= 0.03;
	const stretched = s.stretch >= 0.3;
	const ranUp = s.ret3m > 0.35;
	return { volatile, stretched, ranUp, falling: s.ret5d < -0.06, danger: +volatile + +stretched + +ranUp >= 2 };
}

/** Minimum average daily turnover (Rs 50 lakh) to suggest a stock at all. */
export const MIN_TURNOVER = 5e6;

// ---------- score ----------

export interface ScoreParts {
	value: number; // of 40
	safety: number; // of 30
	liquidity: number; // of 15
	trend: number; // of 15
	total: number;
}

export interface ScoreContext {
	/** Median P/E of the stock's sector. */
	sectorPe: number | null;
}

export function peOf(price: number, f: Fundamentals | null): number | null {
	if (!f) return null;
	if (f.pe && f.pe > 0) return f.pe;
	return f.eps && f.eps > 0 ? price / f.eps : null;
}

export function score(s: Snapshot, f: Fundamentals | null, ctx: ScoreContext): ScoreParts {
	// Value and quality: what you're buying. Not backtested (no point-in-time history).
	let value = 14; // unknown fundamentals: neutral
	if (f && f.eps !== null) {
		value = 0;
		if (f.eps > 0) {
			value += 7;
			const pe = peOf(s.price, f)!;
			if (ctx.sectorPe) value += pe < ctx.sectorPe * 0.75 ? 15 : pe < ctx.sectorPe ? 10 : pe < ctx.sectorPe * 1.4 ? 4 : 0;
			else value += pe < 18 ? 12 : pe < 30 ? 6 : 0;
			value += f.epsGrowth === null ? 4 : f.epsGrowth > 0.15 ? 10 : f.epsGrowth > 0 ? 6 : f.epsGrowth > -0.15 ? 2 : 0;
			if (f.bvps && f.bvps > 0) {
				const pb = s.price / f.bvps;
				value += pb < 1.5 ? 8 : pb < 2.5 ? 5 : pb < 4 ? 2 : 0;
			}
		}
	}

	// Safety: the price conditions that lagged the market on NEPSE.
	const fl = flags(s);
	let safety = 0;
	safety += s.vol < 0.015 ? 12 : s.vol < 0.022 ? 9 : s.vol < 0.03 ? 5 : 0;
	safety += fl.stretched ? 0 : s.stretch > 0.15 ? 5 : 10;
	if (fl.ranUp) safety -= 3;
	safety += fl.falling ? 0 : 8;
	safety = Math.max(0, safety);

	const liquidity = s.turnover20 >= 5e7 ? 15 : s.turnover20 >= 2e7 ? 12 : s.turnover20 >= MIN_TURNOVER ? 8 : s.turnover20 >= 2e6 ? 3 : 0;

	let trend = 0;
	if (s.sma200 === null || s.price > s.sma200 * 0.9) trend += 6;
	if (s.sma50Rising) trend += 5;
	if (s.rsi >= 40 && s.rsi <= 70) trend += 4;

	const total = Math.round(Math.max(0, Math.min(100, value + safety + liquidity + trend)));
	return { value, safety, liquidity, trend, total };
}

// ---------- buy ideas ----------

export type IdeaKind = 'value' | 'growth' | 'steady';

export const KIND_LABEL: Record<IdeaKind, string> = {
	value: 'Cheap for its sector',
	growth: 'Earnings growing',
	steady: 'Steady and reasonably priced'
};

export interface Setup {
	kind: IdeaKind;
	/** Limit-order zone: 0.5 to 1.5 ATR under the last close. */
	entryLow: number;
	entryHigh: number;
	stop: number;
	/** Take-profit to review: sell half here. */
	target1: number;
	/** Stretch line: above this the stock is in the zone that historically lagged. */
	target2: number;
	rr: number;
	reasons: string[];
	cautions: string[];
}

export const MIN_IDEA_SCORE = 75;

export function stopPctFor(s: Snapshot, set: Pick<Settings, 'stopPct'>): number {
	const base = set.stopPct > 0 ? set.stopPct / 100 : 0.1;
	return Math.min(0.2, Math.max(base, 2.5 * s.vol));
}

/** A buy idea if the stock passes the filters and scores well enough; otherwise null. */
export function findSetup(s: Snapshot, f: Fundamentals | null, sc: ScoreParts, ctx: ScoreContext, set: Pick<Settings, 'stopPct'> = DEFAULT_SETTINGS): Setup | null {
	const fl = flags(s);
	if (sc.total < MIN_IDEA_SCORE || fl.danger || fl.falling || fl.volatile) return null;
	if (s.turnover20 < MIN_TURNOVER) return null;
	if (f && (f.eps ?? 0) <= 0) return null;

	const pe = peOf(s.price, f);
	const kind: IdeaKind =
		pe && ctx.sectorPe && pe < ctx.sectorPe * 0.85 ? 'value' : f?.epsGrowth !== null && f?.epsGrowth !== undefined && f.epsGrowth > 0.15 ? 'growth' : 'steady';

	const a = s.atr;
	const entryHigh = s.price - 0.5 * a;
	const entryLow = s.price - 1.5 * a;
	const mid = s.price - a;
	const stop = mid * (1 - stopPctFor(s, set));
	const risk = mid - stop;
	const target1 = mid + 2 * risk;
	const line = (s.sma200 ?? s.sma50) * 1.3;
	const target2 = Math.max(target1 * 1.05, line);

	const reasons: string[] = [];
	if (pe && ctx.sectorPe) reasons.push(`P/E ${pe.toFixed(1)} against a sector median of ${ctx.sectorPe.toFixed(1)}`);
	else if (pe) reasons.push(`P/E ${pe.toFixed(1)}`);
	if (f?.epsGrowth !== null && f?.epsGrowth !== undefined) reasons.push(`EPS ${f.epsGrowth >= 0 ? 'up' : 'down'} ${Math.abs(f.epsGrowth * 100).toFixed(0)}% on the same quarter last year`);
	if (f?.bvps && f.bvps > 0) reasons.push(`Price is ${(s.price / f.bvps).toFixed(1)}× book value`);
	reasons.push(s.vol < 0.015 ? 'Calm price action, one of the steadier stocks' : 'Normal volatility, not overextended');
	if (!f) reasons.push('No financials on file; scored on price behaviour only');

	const cautions: string[] = [];
	if (s.trend === 'down') cautions.push('Still in a downtrend; the dip may run further');
	if (s.stretch > 0.15) cautions.push(`Already ${(s.stretch * 100).toFixed(0)}% above its long-term average`);
	if (s.turnover20 < 2e7) cautions.push('Thinly traded; use limit orders only');

	return { kind, entryLow, entryHigh, stop, target1, target2, rr: (target1 - mid) / risk, reasons, cautions };
}

// ---------- backtest ----------

export interface BacktestStats {
	trades: number;
	winRate: number;
	avgReturn: number;
	/** Bottom 5% of trade returns. */
	worst: number;
}

const ROUND_TRIP = 0.0036 * 2 + 0.00015 * 2 + 0.001;
const netReturn = (gross: number) => {
	const r = gross - ROUND_TRIP;
	return r > 0 ? r * (1 - FEES.cgtShortTerm) : r;
};

export function stats(r: number[]): BacktestStats {
	if (!r.length) return { trades: 0, winRate: 0, avgReturn: 0, worst: 0 };
	const sorted = [...r].sort((a, b) => a - b);
	return {
		trades: r.length,
		winRate: r.filter((x) => x > 0).length / r.length,
		avgReturn: r.reduce((a, b) => a + b, 0) / r.length,
		worst: sorted[Math.floor(r.length * 0.05)]
	};
}

export interface Backtest {
	/** Kitta's entry: limit ~1 ATR under the close, filled within 10 sessions. */
	dip: number[];
	/** Same occasions, buying at the close instead. */
	atClose: number[];
	/** 3-month returns from days the stock was in the danger zone vs otherwise. */
	danger: number[];
	normal: number[];
	/** Baseline: buy any liquid stock at the close on a regular schedule, hold 90 sessions. */
	random: number[];
}

const HOLD = 90;

/** Price-only replay of the entry rule on one stock (fundamentals have no history). */
export function backtest(s: Series, ind: Indicators, start = 260): Backtest {
	const out: Backtest = { dip: [], atClose: [], danger: [], normal: [], random: [] };
	const c = ind.close;
	for (let k = start; k + 63 < c.length; k += 10) {
		const snap = snapshot(ind, k);
		if (snap.turnover20 >= MIN_TURNOVER) (flags(snap).danger ? out.danger : out.normal).push(c[k + 63] / c[k] - 1);
		if (snap.turnover20 >= MIN_TURNOVER && k + HOLD < c.length) out.random.push(netReturn(c[k + HOLD] / c[k] - 1));
	}
	let i = start;
	while (i < c.length - 20) {
		const snap = snapshot(ind, i);
		const fl = flags(snap);
		if (snap.turnover20 < MIN_TURNOVER || fl.danger || fl.falling || fl.volatile) {
			i++;
			continue;
		}
		const limit = c[i] - snap.atr;
		let fill = -1;
		for (let j = i + 1; j <= i + 10 && j < c.length; j++) if (c[j] <= limit) { fill = j; break; }
		if (fill < 0) {
			i += 10;
			continue;
		}
		const exit = Math.min(c.length - 1, fill + HOLD);
		out.dip.push(netReturn(c[exit] / limit - 1));
		out.atClose.push(netReturn(c[Math.min(c.length - 1, i + HOLD)] / c[i] - 1));
		i = exit + 1;
	}
	return out;
}

// ---------- market mood ----------

export interface Mood {
	/** Share of equities above their 50-day average. */
	breadth50: number;
	breadth200: number;
	level: 'strong' | 'mixed' | 'weak';
	/** Multiplier applied to suggested position sizes. */
	sizeFactor: number;
}

export function mood(snaps: Snapshot[]): Mood {
	const n = snaps.length || 1;
	const b50 = snaps.filter((s) => s.price > s.sma50).length / n;
	const with200 = snaps.filter((s) => s.sma200 !== null);
	const b200 = with200.filter((s) => s.price > (s.sma200 as number)).length / (with200.length || 1);
	const level = b50 >= 0.6 ? 'strong' : b50 >= 0.4 ? 'mixed' : 'weak';
	return { breadth50: b50, breadth200: b200, level, sizeFactor: level === 'strong' ? 1 : level === 'mixed' ? 0.75 : 0.5 };
}

// ---------- sizing ----------

export interface Sizing {
	qty: number;
	amount: number;
	/** Rupees lost if the stop is hit, before fees. */
	risk: number;
	cappedBy: 'risk' | 'allocation' | 'cash' | null;
}

export interface Settings {
	/** Percent of capital to risk on one trade. */
	riskPct: number;
	/** Max share of capital in one stock, percent. */
	maxPositionPct: number;
	/** Cash available for new buys; 0 means "don't cap by cash". */
	cash: number;
	/** Protective stop below entry, percent; widened for volatile stocks. */
	stopPct: number;
	ntfyTopic: string;
}

export const DEFAULT_SETTINGS: Settings = { riskPct: 1, maxPositionPct: 15, cash: 0, stopPct: 10, ntfyTopic: '' };

/** Kitta to buy, rounded down to NEPSE's 10-unit board lot. */
export function size(capital: number, entry: number, stop: number, set: Settings, factor = 1, alreadyHeld = 0): Sizing {
	const perShare = entry - stop;
	if (!(perShare > 0) || !(capital > 0)) return { qty: 0, amount: 0, risk: 0, cappedBy: null };
	let qty = (capital * (set.riskPct / 100) * factor) / perShare;
	let cappedBy: Sizing['cappedBy'] = 'risk';
	const maxByAlloc = Math.max(0, (capital * (set.maxPositionPct / 100) - alreadyHeld) / entry);
	if (maxByAlloc < qty) {
		qty = maxByAlloc;
		cappedBy = 'allocation';
	}
	if (set.cash > 0 && set.cash / entry < qty) {
		qty = set.cash / entry;
		cappedBy = 'cash';
	}
	qty = Math.floor(qty / 10) * 10;
	return { qty, amount: qty * entry, risk: qty * perShare, cappedBy };
}

// ---------- plan for a holding ----------

export type Action = 'add' | 'hold' | 'trim' | 'sell' | 'sell-on-bounce';

export const ACTION_LABEL: Record<Action, string> = {
	add: 'Add',
	hold: 'Hold',
	trim: 'Trim',
	sell: 'Sell',
	'sell-on-bounce': 'Sell on bounce'
};

export interface HoldingInput {
	qty: number;
	ltp: number;
	wacc: number | null;
	cost: number | null;
	pnlPct: number | null;
	weight: number;
	lots: Lot[];
}

export interface HoldingPlan {
	action: Action;
	headline: string;
	reasons: string[];
	stop: number;
	target: number;
	/** Units the action applies to (sell/trim/add). */
	qty: number;
	/** For add: buy zone. For sell-on-bounce: the exit price to wait for. */
	price: number | null;
	priceHigh: number | null;
	/** Net profit (after fees and CGT) of selling everything at stop and at target. */
	netAtStop: number | null;
	netAtTarget: number | null;
	/** For add: WACC after buying `qty` at the zone's middle. */
	newWacc: number | null;
	taxNote: string | null;
	urgency: number;
}

const r0 = (n: number) => Math.round(n).toLocaleString('en-IN');
const r1 = (n: number) => n.toFixed(1);

export function planHolding(
	h: HoldingInput,
	s: Snapshot,
	f: Fundamentals | null,
	sc: ScoreParts,
	setup: Setup | null,
	sizing: Sizing | null,
	set: Pick<Settings, 'stopPct'> = DEFAULT_SETTINGS
): HoldingPlan {
	const p = h.ltp || s.price;
	const fl = flags(s);
	const reasons: string[] = [];

	// Trailing protective stop from the highest close of the last 60 sessions.
	const stop = s.high60 * (1 - stopPctFor(s, set));
	// Target: the stretch line where stocks historically started lagging, or the yearly high.
	const line = (s.sma200 ?? s.sma50) * 1.3;
	const target = [s.high52, line].filter((x) => x > p * 1.05).sort((a, b) => a - b)[0] ?? p * 1.15;

	const net = (price: number) => (h.cost === null ? null : estimateSell(h.qty, price, h.cost, h.lots).profit);
	const sell = estimateSell(h.qty, p, h.cost ?? 0, h.lots);
	const taxNoteFor = (q: number): string | null => {
		if (h.cost === null || !sell.daysToLongTerm || sell.cgt <= 0 || sell.daysToLongTerm > 45) return null;
		const saving = sell.cgt * (1 - FEES.cgtLongTerm / FEES.cgtShortTerm) * (q / h.qty);
		if (saving < 100) return null;
		return `Waiting ${sell.daysToLongTerm} more days drops CGT to 3.75% and saves about Rs ${r0(saving)}, if the price holds above ${r0(stop)}.`;
	};
	const pnl = h.pnlPct ?? 0;
	const losing = f !== null && f.eps !== null && f.eps <= 0;
	const shrinking = f?.epsGrowth !== null && f?.epsGrowth !== undefined && f.epsGrowth < -0.25;
	const base = { stop, target, netAtStop: net(stop), netAtTarget: net(target), newWacc: null as number | null };

	// 1. Protective stop hit.
	if (p <= stop) {
		reasons.push(`Closed below your protective stop of ${r0(stop)} (${(stopPctFor(s, set) * 100).toFixed(0)}% under its recent high)`);
		if (losing || shrinking) reasons.push(losing ? 'The company is reporting a loss' : 'Earnings are shrinking fast');
		reasons.push('Stops are insurance: they cap the rare big losses, at the cost of sometimes selling before a recovery');
		return { ...base, action: 'sell', headline: pnl >= 0 ? 'Stop hit. Sell to keep the gain' : 'Stop hit. Sell to cap the loss', reasons, qty: h.qty, price: null, priceHigh: null, taxNote: pnl > 0 ? taxNoteFor(h.qty) : null, urgency: 5 };
	}

	// 2. In the danger zone with a gain: bank half.
	if (fl.danger && pnl > 10) {
		const q = Math.floor(h.qty / 2 / 10) * 10 || h.qty;
		reasons.push(`Up ${r1(pnl)}% on your cost`);
		if (fl.stretched) reasons.push(`${r1(s.stretch * 100)}% above its long-term average`);
		if (fl.ranUp) reasons.push(`Up ${r1(s.ret3m * 100)}% in three months`);
		if (fl.volatile) reasons.push('Swinging hard day to day');
		reasons.push('On NEPSE, stocks in this state lagged the market over the next three months');
		return { ...base, action: 'trim', headline: `Sell about half (${q} units) and keep the rest`, reasons, qty: q, price: null, priceHigh: null, taxNote: taxNoteFor(q), urgency: 4 };
	}

	// 3. Too much of the portfolio in one name.
	if (h.weight > 0.3) {
		const q = Math.floor((h.qty * (1 - 0.2 / h.weight)) / 10) * 10;
		if (q > 0) {
			reasons.push(`${r1(h.weight * 100)}% of your portfolio is in this one stock`, 'Bringing it to about 20% limits the damage from one bad result');
			return { ...base, action: 'trim', headline: `Trim ${q} units to spread your risk`, reasons, qty: q, price: null, priceHigh: null, taxNote: taxNoteFor(q), urgency: 3 };
		}
	}

	// 4. Weak business, in a loss: don't sell into the low, sell into the next bounce.
	if ((losing || shrinking || sc.total < 40) && pnl < 0) {
		const bounce = Math.max(Math.min(s.sma20 > p * 1.02 ? s.sma20 : s.sma50, s.sma50 > p * 1.02 ? s.sma50 : p * 1.06), p * 1.03);
		reasons.push(losing ? 'The company is reporting a loss' : shrinking ? `EPS down ${Math.abs((f!.epsGrowth as number) * 100).toFixed(0)}% on last year` : `Weak score, ${sc.total}/100`);
		reasons.push(`NEPSE prices tend to bounce after falls; selling near ${r0(bounce)} recovers more than selling today`);
		reasons.push(`If it closes below ${r0(stop)} first, sell anyway`);
		return { ...base, target: bounce, netAtTarget: net(bounce), action: 'sell-on-bounce', headline: `Sell near ${r0(bounce)} on the next bounce`, reasons, qty: h.qty, price: bounce, priceHigh: null, taxNote: null, urgency: 3 };
	}

	// 5. Still a good buy and room to add.
	if (setup && sc.total >= 80 && h.weight < 0.15 && sizing && sizing.qty > 0) {
		const mid = (setup.entryLow + setup.entryHigh) / 2;
		const newWacc = h.cost !== null ? (h.cost + sizing.qty * mid * 1.004) / (h.qty + sizing.qty) : null;
		reasons.push(...setup.reasons.slice(0, 2));
		if (h.wacc && newWacc) reasons.push(`Your WACC moves from ${r1(h.wacc)} to ${r1(newWacc)}`);
		return { ...base, newWacc, action: 'add', headline: `Add ${sizing.qty} units with a limit at ${r0(setup.entryLow)}–${r0(setup.entryHigh)}`, reasons, qty: sizing.qty, price: setup.entryLow, priceHigh: setup.entryHigh, taxNote: null, urgency: 2 };
	}

	// 6. Hold with a plan.
	if (fl.danger) reasons.push('Stretched, but your gain is small; hold and watch the stop');
	else if (sc.value >= 25) reasons.push('Fundamentals still look good');
	else reasons.push('Nothing urgent either way');
	reasons.push(`Protective stop ${r0(stop)}, trailing ${(stopPctFor(s, set) * 100).toFixed(0)}% under the 60-day high`, `Review near ${r0(target)}`);
	return { ...base, action: 'hold', headline: `Hold. Stop ${r0(stop)}, review at ${r0(target)}`, reasons, qty: 0, price: null, priceHigh: null, taxNote: null, urgency: 0 };
}

/** Where today's price sits against an entry zone. */
export function zoneStatus(price: number, low: number, high: number): 'in' | 'above' | 'below' {
	return price < low ? 'below' : price > high ? 'above' : 'in';
}

// ---------- swing trades (active, 2–4 weeks) ----------
//
// The one short-term rule that held up on NEPSE: buy a liquid, profitable stock the
// session after its RSI closes under 30, sell the session after RSI closes back above
// 50 (or after 60 sessions). Weekly/fortnightly rotations of any kind lost 17–43% a
// year to charges. The edge here is small and uneven by year; the app shows the
// replayed numbers next to every signal.

export const SWING = { buyBelow: 30, sellAbove: 50, maxHold: 60, minTurnover: 1e7 } as const;

/**
 * Price at which tomorrow's close would push RSI(14) under the swing buy line.
 * RSI uses Wilder's averages, so a fall of l takes the averages to G·13/14 and (L·13 + l)/14.
 */
export function swingTrigger(close: number[], n = 14, line: number = SWING.buyBelow): number | null {
	if (close.length < n + 2) return null;
	let gain = 0;
	let loss = 0;
	for (let i = 1; i < close.length; i++) {
		const d = close[i] - close[i - 1];
		const g = Math.max(d, 0);
		const l = Math.max(-d, 0);
		if (i <= n) {
			gain += g / n;
			loss += l / n;
		} else {
			gain = (gain * (n - 1) + g) / n;
			loss = (loss * (n - 1) + l) / n;
		}
	}
	const c = close[close.length - 1];
	const need = (n - 1) * ((line / (100 - line)) ** -1 * gain - loss);
	return Math.max(0, Math.floor((c - Math.max(0, need)) * 10) / 10);
}

export function isSwingBuy(s: Snapshot, f: Fundamentals | null): boolean {
	return s.rsi < SWING.buyBelow && s.turnover20 >= SWING.minTurnover && !(f && f.eps !== null && f.eps <= 0);
}

export function isSwingExit(rsiNow: number, sessionsHeld: number): 'rsi' | 'time' | null {
	if (rsiNow > SWING.sellAbove) return 'rsi';
	if (sessionsHeld >= SWING.maxHold) return 'time';
	return null;
}

/** Replays the swing rule with next-session entries and exits. Also returns a random-entry baseline with the same typical hold. */
export function swingBacktest(s: Series, ind: Indicators, start = 260): { trades: number[]; baseline: number[]; days: number } {
	const c = ind.close;
	const r = ind.rsi;
	const trades: number[] = [];
	const baseline: number[] = [];
	let days = 0;
	const liquid = (i: number) => windowAvg(s.turnover, i - 19, i) >= SWING.minTurnover;
	for (let k = start; k + 19 < c.length; k += 7) if (liquid(k)) baseline.push(netReturn(c[k + 19] / c[k] - 1));
	let i = start;
	while (i < c.length - 3) {
		if (!(r[i] < SWING.buyBelow) || !liquid(i)) {
			i++;
			continue;
		}
		const e = i + 1;
		let j = e + 1;
		for (; j < c.length - 1 && j < e + SWING.maxHold; j++) if (r[j] > SWING.sellAbove) break;
		const x = Math.min(j + 1, c.length - 1); // sell the session after the signal
		trades.push(netReturn(c[x] / c[e] - 1));
		days += x - e;
		i = x + 1;
	}
	return { trades, baseline, days };
}
