// Turns Kitta's plans into order tickets you can key into TMS: what to buy or sell,
// how many units, and at what limit price. Nothing is sent anywhere; you place the orders.
import { size, SWING, type HoldingPlan, type Settings } from './analysis.ts';
const SWING_MIN_TURNOVER = SWING.minTurnover;
import type { Idea, Swing } from './server/market.ts';

export interface Ticket {
	/** `side:symbol`, used to remember that you've placed it. */
	key: string;
	side: 'buy' | 'sell';
	symbol: string;
	qty: number;
	/** Limit price to enter on TMS (NEPSE ticks are Rs 0.10). */
	limit: number;
	/** `now`: place it for the next session. `wait`: a resting order at a better price than today's. */
	timing: 'now' | 'wait';
	why: string;
	/** Buys: where the idea is wrong, and the first target. */
	stop: number | null;
	target: number | null;
	amount: number;
	/** Buys: money at risk if the stop is hit. */
	risk: number | null;
	kind: 'stop' | 'bounce' | 'trim' | 'swing-exit' | 'add' | 'idea' | 'swing';
	urgency: number;
}

export interface PlanOption {
	id: string;
	title: string;
	blurb: string;
	pros: string;
	cons: string;
	recommended: boolean;
	/** Backed by a portfolio backtest on NEPSE prices, after fees and tax. */
	tested: boolean;
	buys: Ticket[];
	spend: number;
	risk: number;
	reserve: number;
}

export interface OrderInput {
	holdings: { symbol: string; sector: string; qty: number; ltp: number; prevClose: number; value: number }[];
	plans: Map<string, HoldingPlan>;
	ideas: Idea[];
	swings: Swing[];
	set: Settings;
	/** Portfolio plus cash: what position sizes are measured against. */
	capital: number;
	portfolioValue: number;
	/** Money you want to put to work now. */
	budget: number;
	sizeFactor: number;
	mood: 'strong' | 'mixed' | 'weak';
}

export interface Candidate {
	symbol: string;
	sector: string;
	score: number;
	limit: number;
	timing: 'now' | 'wait';
	why: string;
	stop: number;
	target: number | null;
	/** Most units the risk and position-size rules allow, ignoring the budget. */
	maxQty: number;
	kind: 'add' | 'idea' | 'swing';
	/** The sector already holds a big share of your portfolio. */
	crowded: boolean;
	/** Share of your portfolio already in this stock's sector, in percent. */
	sectorPct: number;
	rsi?: number;
}

const tick = (n: number) => Math.round(n * 10) / 10;
/** NEPSE rejects orders more than 10% from the previous close. */
export function clamp(limit: number, prev: number): number {
	if (!(prev > 0)) return tick(limit);
	const lo = Math.ceil(prev * 0.9 * 10) / 10;
	const hi = Math.floor(prev * 1.1 * 10) / 10;
	return tick(Math.min(hi, Math.max(lo, limit)));
}
const prevOf = (x: Idea) => (x.pct === null ? 0 : x.ltp / (1 + x.pct / 100));
/** Sells: a hair under the last price so the order fills. */
const sellAt = (ltp: number, prev: number) => clamp(ltp * 0.995, prev);

export const CROWDED_SECTOR = 0.3;
const MAX_PICKS = 3;

function sellTickets(i: OrderInput): Ticket[] {
	const sells: Ticket[] = [];
	const held = new Map(i.holdings.map((h) => [h.symbol, h]));
	const mk = (symbol: string, qty: number, limit: number, timing: Ticket['timing'], why: string, kind: Ticket['kind'], urgency: number): Ticket => ({
		key: `sell:${symbol}`, side: 'sell', symbol, qty, limit, timing, why, stop: null, target: null, amount: qty * limit, risk: null, kind, urgency
	});
	for (const [symbol, p] of i.plans) {
		const h = held.get(symbol);
		if (!h || p.qty <= 0) continue;
		const qty = Math.min(p.qty, h.qty);
		if (p.action === 'sell') sells.push(mk(symbol, qty, sellAt(h.ltp, h.prevClose), 'now', p.headline, 'stop', 100 + p.urgency));
		else if (p.action === 'sell-on-bounce' && p.price) sells.push(mk(symbol, qty, clamp(p.price, h.prevClose), 'wait', p.headline, 'bounce', 60 + p.urgency));
		else if (p.action === 'trim') sells.push(mk(symbol, qty, sellAt(h.ltp, h.prevClose), 'now', p.headline, 'trim', 40 + p.urgency));
	}
	for (const s of i.swings) {
		if (!s.exit || sells.some((t) => t.symbol === s.symbol)) continue;
		const h = held.get(s.symbol);
		const qty = Math.min(s.qty ?? h?.qty ?? 0, h?.qty ?? s.qty ?? 0);
		if (qty <= 0) continue;
		sells.push(mk(s.symbol, qty, sellAt(s.ltp, h?.prevClose ?? 0), 'now', s.exit === 'rsi' ? 'Swing rebound is done, so take the profit' : 'Held 60 sessions without a rebound, so exit', 'swing-exit', 50));
	}
	return sells.sort((a, b) => b.urgency - a.urgency);
}

/** Every stock worth buying, before deciding how much money goes where. */
export function candidates(i: OrderInput): { picks: Candidate[]; swings: Candidate[] } {
	const noCash = { ...i.set, cash: 0 };
	const sectorValue = new Map<string, number>();
	for (const h of i.holdings) sectorValue.set(h.sector, (sectorValue.get(h.sector) ?? 0) + h.value);
	const sectorPct = (sector: string) => (i.portfolioValue > 0 ? Math.round(((sectorValue.get(sector) ?? 0) / i.portfolioValue) * 100) : 0);
	const crowded = (sector: string) => sectorPct(sector) >= CROWDED_SECTOR * 100;
	const held = new Map(i.holdings.map((h) => [h.symbol, h]));
	const score = new Map(i.ideas.map((x) => [x.symbol, x]));
	const picks: Candidate[] = [];

	for (const [symbol, p] of i.plans) {
		const h = held.get(symbol);
		if (p.action !== 'add' || !h || !p.price || !p.priceHigh || p.qty <= 0) continue;
		const limit = clamp(h.ltp > 0 && h.ltp < p.priceHigh ? Math.max(h.ltp, p.price) : p.priceHigh, h.prevClose);
		picks.push({ symbol, sector: h.sector, score: score.get(symbol)?.score ?? 0, limit, timing: h.ltp <= p.priceHigh ? 'now' : 'wait', why: `${p.headline}. You already own it`, stop: p.stop, target: p.target, maxQty: p.qty, kind: 'add', crowded: crowded(h.sector), sectorPct: sectorPct(h.sector) });
	}
	for (const x of i.ideas) {
		const st = x.data.setup;
		if (held.has(x.symbol) || !st || !x.kind || x.zone === 'below') continue;
		const limit = clamp(x.zone === 'in' ? Math.min(x.ltp, st.entryHigh) : st.entryHigh, prevOf(x));
		const sz = size(i.capital, limit, st.stop, noCash, i.sizeFactor);
		picks.push({ symbol: x.symbol, sector: x.sector, score: x.score, limit, timing: x.zone === 'in' ? 'now' : 'wait', why: `Buy idea, score ${x.score}. ${x.zone === 'in' ? 'In the entry zone' : 'Wait for the dip into the zone'}`, stop: st.stop, target: st.target1, maxQty: sz.qty, kind: 'idea', crowded: crowded(x.sector), sectorPct: sectorPct(x.sector) });
	}
	picks.sort((a, b) => b.score - a.score);

	// Most oversold first, the order the 6-slot backtest used.
	const swings: Candidate[] = [];
	for (const x of i.ideas.filter((x) => !held.has(x.symbol) && x.data.swing.buy).sort((a, b) => a.data.snap.rsi - b.data.snap.rsi)) {
		const limit = clamp(x.ltp, prevOf(x));
		swings.push({ symbol: x.symbol, sector: x.sector, score: x.score, limit, timing: 'now', why: `Oversold, RSI ${x.data.snap.rsi.toFixed(0)}. Hold until Kitta says sell: RSI back above 50, or after 60 sessions`, stop: 0, target: null, maxQty: Infinity, kind: 'swing', crowded: crowded(x.sector), sectorPct: sectorPct(x.sector), rsi: x.data.snap.rsi });
	}
	return { picks, swings };
}

/** The best `n` candidates, one per sector where possible. */
function spreadPick(list: Candidate[], n: number): Candidate[] {
	const out: Candidate[] = [];
	for (const c of list) if (out.length < n && !out.some((o) => o.sector === c.sector)) out.push(c);
	for (const c of list) if (out.length < n && !out.includes(c)) out.push(c);
	return out;
}

function allocate(picks: Candidate[], shares: number[], budget: number): Ticket[] {
	const out: Ticket[] = [];
	picks.forEach((c, k) => {
		const share = shares[k] ?? 0;
		const qty = Math.min(c.maxQty, Math.floor((budget * share) / c.limit / 10) * 10);
		if (qty <= 0) return;
		out.push({ key: `buy:${c.symbol}`, side: 'buy', symbol: c.symbol, qty, limit: c.limit, timing: c.timing, why: c.why, stop: c.stop, target: c.target, amount: qty * c.limit, risk: qty * Math.max(0, c.limit - c.stop), kind: c.kind, urgency: 10 - k });
	});
	return out;
}

export const SLOTS = 6;
export const PER_SECTOR = 2;

export interface NextUp {
	symbol: string;
	sector: string;
	ltp: number;
	rsi: number;
	/** Close at or under this turns it into a swing buy. */
	trigger: number;
	away: number;
}

/**
 * The tested plan: six equal slots, oversold dips only, at most two per sector.
 * NEPSE backtest May 2023 to Nov 2026, Rs 50,000, all fees and CGT: +3.4%/yr with a worst
 * drop of 12%. The same rule without the sector limit lost 3.4%/yr (worst drop 21%), and
 * the limit helped in every year. Adding a stop-loss made it worse, so there is none.
 */
export function sixSlots(swings: Candidate[], budget: number, slotsFree = SLOTS): Ticket[] {
	const each = budget / SLOTS;
	const out: Ticket[] = [];
	const perSector = new Map<string, number>();
	let left = budget;
	for (const c of swings) {
		if (out.length >= slotsFree) break;
		if ((perSector.get(c.sector) ?? 0) >= PER_SECTOR) continue;
		let qty = Math.floor(each / c.limit / 10) * 10;
		// A pricey stock still gets one lot of 10 if that is close to a slot's worth.
		if (qty < 10 && c.limit * 10 <= each * 1.3) qty = 10;
		if (qty < 10 || qty * c.limit > left) continue;
		left -= qty * c.limit;
		perSector.set(c.sector, (perSector.get(c.sector) ?? 0) + 1);
		const note = c.crowded ? ` ${c.sector} is already ${c.sectorPct}% of your portfolio.` : '';
		out.push({ key: `buy:${c.symbol}`, side: 'buy', symbol: c.symbol, qty, limit: c.limit, timing: 'now', why: c.why + '.' + note, stop: null, target: null, amount: qty * c.limit, risk: null, kind: 'swing', urgency: 10 - out.length });
	}
	return out;
}

/** Liquid, profitable stocks closest to becoming a swing buy, for the slots still empty. */
export function nextUp(ideas: Idea[], exclude: Set<string>, taken: Ticket[], sectorOf: Map<string, string>, n: number): NextUp[] {
	if (n <= 0) return [];
	const perSector = new Map<string, number>();
	for (const t of taken) perSector.set(sectorOf.get(t.symbol) ?? '', (perSector.get(sectorOf.get(t.symbol) ?? '') ?? 0) + 1);
	const out: NextUp[] = [];
	const list = ideas
		.filter((x) => !exclude.has(x.symbol) && !x.data.swing.buy && x.data.swing.trigger && x.data.snap.turnover20 >= SWING_MIN_TURNOVER && !(x.data.f && x.data.f.eps !== null && x.data.f.eps <= 0) && x.ltp > 0)
		.map((x) => ({ symbol: x.symbol, sector: x.sector, ltp: x.ltp, rsi: x.data.snap.rsi, trigger: x.data.swing.trigger!, away: (x.data.swing.trigger! / x.ltp - 1) * 100 }))
		.sort((a, b) => b.away - a.away);
	for (const c of list) {
		if (out.length >= n) break;
		if ((perSector.get(c.sector) ?? 0) >= PER_SECTOR) continue;
		perSector.set(c.sector, (perSector.get(c.sector) ?? 0) + 1);
		out.push(c);
	}
	return out;
}

export function buildOrders(i: OrderInput): { sells: Ticket[]; options: PlanOption[]; budget: number; crowdedSkipped: string[]; nextUp: NextUp[]; slotsFree: number } {
	const sells = sellTickets(i);
	const { picks, swings } = candidates(i);
	const B = Math.max(0, i.budget);
	const diversified = [...picks].sort((a, b) => Number(a.crowded) - Number(b.crowded) || b.score - a.score);
	const spread = spreadPick(diversified, MAX_PICKS);
	const best = diversified.slice(0, 1);
	const make = (id: string, title: string, blurb: string, pros: string, cons: string, buys: Ticket[], tested = false): PlanOption => {
		const spend = buys.reduce((a, t) => a + t.amount, 0);
		return { id, title, blurb, pros, cons, recommended: false, tested, buys, spend, risk: buys.reduce((a, t) => a + (t.risk ?? 0), 0), reserve: Math.max(0, B - spend) };
	};
	// Swings you already hold take up slots.
	const open = i.swings.filter((s) => !s.exit).length;
	const slotsFree = Math.max(0, SLOTS - open);
	const six = sixSlots(swings, B, slotsFree);
	const exclude = new Set([...i.holdings.map((h) => h.symbol), ...six.map((t) => t.symbol)]);
	const sectorOf = new Map(i.ideas.map((x) => [x.symbol, x.sector]));
	const options: PlanOption[] = [
		make('six', '6 slots: buy dips, sell rebounds', 'Your money in six equal parts. A part goes into a stock only when it is oversold (RSI under 30), at most two stocks per sector, and comes out when it rebounds. Empty parts wait as cash.', 'Tested on NEPSE, May 2023 to Nov 2026, after all charges: +3.4% a year, worst drop 12%. Without the two-per-sector limit: −3.4% a year. Random picks: −3.9%.', 'Small, uneven gains: −5% in 2026 so far. Holding the 6 most-traded stocks did better over 3.5 years (+5.1% a year) but fell up to 22%.', six, true),
		make('spread', 'Spread over 3 top-scored stocks', 'About 40%, 30% and 30% across the three best scores, from different sectors where possible.', 'Uses the full score, including earnings and valuation.', 'Not backtested: the score uses company results that past prices can’t test.', allocate(spread, [0.4, 0.3, 0.3], B)),
		make('spread-keep', 'Spread, keep 40% back', 'The same three stocks with 60% of your money. The rest waits.', 'Cash left for the next dip.', 'Not backtested, like the plan above.', allocate(spread, [0.24, 0.18, 0.18], B)),
		make('focus', 'Back the single best score', 'Everything goes into the highest-scoring stock, up to your position-size limit.', 'Most upside if that one pick is right.', 'Not backtested, and one stock’s bad day hits all your new money.', allocate(best, [1], B)),
		make('wait', 'Do the sells, keep the cash', 'Place only the sell orders. Look again after the next close.', 'No new risk.', 'Cash earns nothing meanwhile.', [])
	];
	for (const o of options) o.recommended = o.id === (B > 0 ? 'six' : 'wait');
	return {
		sells,
		options,
		budget: B,
		crowdedSkipped: diversified.filter((p) => p.crowded).slice(0, 5).map((p) => p.symbol),
		nextUp: nextUp(i.ideas, exclude, six, sectorOf, slotsFree - six.length),
		slotsFree
	};
}

/** One line per order, in the order you'd type it into TMS. */
export const ticketLine = (t: Ticket) => `${t.side.toUpperCase()} ${t.symbol} ${t.qty} @ ${t.limit.toFixed(1)}`;
