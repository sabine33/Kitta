// Turns Kitta's plans into order tickets you can key into TMS: what to buy or sell,
// how many units, and at what limit price. Nothing is sent anywhere; you place the orders.
import { size, stopPctFor, type HoldingPlan, type Settings } from './analysis.ts';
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
	const crowded = (sector: string) => i.portfolioValue > 0 && (sectorValue.get(sector) ?? 0) / i.portfolioValue >= CROWDED_SECTOR;
	const held = new Map(i.holdings.map((h) => [h.symbol, h]));
	const score = new Map(i.ideas.map((x) => [x.symbol, x]));
	const picks: Candidate[] = [];

	for (const [symbol, p] of i.plans) {
		const h = held.get(symbol);
		if (p.action !== 'add' || !h || !p.price || !p.priceHigh || p.qty <= 0) continue;
		const limit = clamp(h.ltp > 0 && h.ltp < p.priceHigh ? Math.max(h.ltp, p.price) : p.priceHigh, h.prevClose);
		picks.push({ symbol, sector: h.sector, score: score.get(symbol)?.score ?? 0, limit, timing: h.ltp <= p.priceHigh ? 'now' : 'wait', why: `${p.headline}. You already own it`, stop: p.stop, target: p.target, maxQty: p.qty, kind: 'add', crowded: crowded(h.sector) });
	}
	for (const x of i.ideas) {
		const st = x.data.setup;
		if (held.has(x.symbol) || !st || !x.kind || x.zone === 'below') continue;
		const limit = clamp(x.zone === 'in' ? Math.min(x.ltp, st.entryHigh) : st.entryHigh, prevOf(x));
		const sz = size(i.capital, limit, st.stop, noCash, i.sizeFactor);
		picks.push({ symbol: x.symbol, sector: x.sector, score: x.score, limit, timing: x.zone === 'in' ? 'now' : 'wait', why: `Buy idea, score ${x.score}. ${x.zone === 'in' ? 'In the entry zone' : 'Wait for the dip into the zone'}`, stop: st.stop, target: st.target1, maxQty: sz.qty, kind: 'idea', crowded: crowded(x.sector) });
	}
	picks.sort((a, b) => Number(a.crowded) - Number(b.crowded) || b.score - a.score);

	const swings: Candidate[] = [];
	for (const x of i.ideas.filter((x) => !held.has(x.symbol) && x.data.swing.buy).sort((a, b) => b.score - a.score)) {
		const limit = clamp(x.ltp, prevOf(x));
		const stop = tick(limit * (1 - stopPctFor(x.data.snap, i.set)));
		const sz = size(i.capital, limit, stop, noCash, i.sizeFactor);
		swings.push({ symbol: x.symbol, sector: x.sector, score: x.score, limit, timing: 'now', why: 'Swing buy: oversold. Sell when the rebound is done', stop, target: null, maxQty: sz.qty, kind: 'swing', crowded: crowded(x.sector) });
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

export function buildOrders(i: OrderInput): { sells: Ticket[]; options: PlanOption[]; budget: number; crowdedSkipped: string[] } {
	const sells = sellTickets(i);
	const { picks, swings } = candidates(i);
	const B = Math.max(0, i.budget);
	const spread = spreadPick(picks, MAX_PICKS);
	const best = picks.slice(0, 1);
	const make = (id: string, title: string, blurb: string, pros: string, cons: string, buys: Ticket[]): PlanOption => {
		const spend = buys.reduce((a, t) => a + t.amount, 0);
		return { id, title, blurb, pros, cons, recommended: false, buys, spend, risk: buys.reduce((a, t) => a + (t.risk ?? 0), 0), reserve: Math.max(0, B - spend) };
	};
	const options: PlanOption[] = [
		make('spread', 'Spread over 3 stocks', 'About 40%, 30% and 30% across the top three, from different sectors where possible.', 'No single stock can hurt you much.', 'All your cash goes into a market that is not clearly strong.', allocate(spread, [0.4, 0.3, 0.3], B)),
		make('spread-keep', 'Spread, keep 40% back', 'The same three stocks with 60% of your money. The rest waits for dips or better signals.', 'Spread out, with cash left for the next dip.', 'Smaller gains if the market runs up.', allocate(spread, [0.24, 0.18, 0.18], B)),
		make('focus', 'Back the single best pick', 'Everything goes into the highest-scoring stock, up to your position-size limit.', 'Most upside if the top pick is right.', 'One stock’s bad day hits your whole new money.', allocate(best, [1], B)),
		make('swing', 'Short swing dips only', 'Oversold stocks (RSI under 30) split 25% each, sold once they rebound, usually in about 3 weeks.', 'The one short-term rule that stayed positive after charges in past tests.', 'Small edge, uneven by year, and charges eat into it.', allocate(spreadPick(swings, MAX_PICKS), [0.25, 0.25, 0.25], B)),
		make('wait', 'Do the sells, keep the cash', 'Place only the sell orders. Revisit buying after the next close.', 'No new risk while you cut the losers.', 'Your cash earns nothing meanwhile.', [])
	];
	const rec = i.mood === 'strong' ? 'spread' : i.mood === 'weak' ? 'wait' : 'spread-keep';
	for (const o of options) o.recommended = o.id === rec;
	return { sells, options, budget: B, crowdedSkipped: picks.filter((p) => p.crowded).slice(0, 5).map((p) => p.symbol) };
}

/** One line per order, in the order you'd type it into TMS. */
export const ticketLine = (t: Ticket) => `${t.side.toUpperCase()} ${t.symbol} ${t.qty} @ ${t.limit.toFixed(1)}`;
