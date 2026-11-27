// Turns Kitta's plans into order tickets you can key into TMS: what to buy or sell,
// how many units, and at what limit price. Nothing is sent anywhere; you place the orders.
import { size, stopPctFor, type HoldingPlan, type Settings } from './analysis.ts';
import type { Idea, Swing } from './server/market.ts';

export interface Ticket {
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

export interface OrderInput {
	holdings: { symbol: string; qty: number; ltp: number }[];
	plans: Map<string, HoldingPlan>;
	ideas: Idea[];
	swings: Swing[];
	set: Settings;
	capital: number;
	sizeFactor: number;
}

const tick = (n: number) => Math.round(n * 10) / 10;
/** Sells: a hair under the last price so the order fills; never below the plan's own floor. */
const sellAt = (ltp: number) => tick(ltp * 0.995);

const MAX_NEW_BUYS = 3;
const MAX_SWING_BUYS = 3;

export function buildOrders(i: OrderInput): { sells: Ticket[]; buys: Ticket[]; spend: number; risk: number; skipped: number; left: string[] } {
	const sells: Ticket[] = [];
	const held = new Map(i.holdings.map((h) => [h.symbol, h]));

	for (const [symbol, p] of i.plans) {
		const h = held.get(symbol);
		if (!h || p.qty <= 0) continue;
		const qty = Math.min(p.qty, h.qty);
		if (p.action === 'sell') {
			sells.push({ side: 'sell', symbol, qty, limit: sellAt(h.ltp), timing: 'now', why: p.headline, stop: null, target: null, amount: qty * sellAt(h.ltp), risk: null, kind: 'stop', urgency: 100 + p.urgency });
		} else if (p.action === 'sell-on-bounce' && p.price) {
			sells.push({ side: 'sell', symbol, qty, limit: tick(p.price), timing: 'wait', why: p.headline, stop: null, target: null, amount: qty * p.price, risk: null, kind: 'bounce', urgency: 60 + p.urgency });
		} else if (p.action === 'trim') {
			sells.push({ side: 'sell', symbol, qty, limit: sellAt(h.ltp), timing: 'now', why: p.headline, stop: null, target: null, amount: qty * sellAt(h.ltp), risk: null, kind: 'trim', urgency: 40 + p.urgency });
		}
	}
	for (const s of i.swings) {
		if (!s.exit || sells.some((t) => t.symbol === s.symbol)) continue;
		const h = held.get(s.symbol);
		const qty = Math.min(s.qty ?? h?.qty ?? 0, h?.qty ?? s.qty ?? 0);
		if (qty <= 0) continue;
		const limit = sellAt(s.ltp);
		sells.push({
			side: 'sell', symbol: s.symbol, qty, limit, timing: 'now', stop: null, target: null, amount: qty * limit, risk: null, kind: 'swing-exit', urgency: 50,
			why: s.exit === 'rsi' ? 'Swing rebound is done, so take the profit' : 'Held 60 sessions without a rebound, so exit'
		});
	}

	// Buys: planned adds on holdings, then the best fresh ideas, then swing dips.
	const buys: Ticket[] = [];
	let spend = 0;
	let risk = 0;
	let skipped = 0;
	const left: string[] = [];
	const room = () => (i.set.cash > 0 ? i.set.cash - spend : Infinity);
	const push = (t: Ticket) => {
		if (t.qty <= 0) return false;
		if (t.amount > room()) {
			skipped++;
			return false;
		}
		buys.push(t);
		spend += t.amount;
		risk += t.risk ?? 0;
		return true;
	};

	// Adds on holdings and fresh ideas compete for the same cash, best score first,
	// so the top pick is always the first buy on the list.
	const mine = new Set(i.holdings.map((h) => h.symbol));
	const score = new Map(i.ideas.map((x) => [x.symbol, x.score]));
	const cands: { score: number; make: () => Ticket }[] = [];
	for (const [symbol, p] of i.plans) {
		if (p.action !== 'add' || !p.price || !p.priceHigh || p.qty <= 0) continue;
		const h = held.get(symbol);
		cands.push({
			score: score.get(symbol) ?? 0,
			make: () => {
				const limit = tick(h && h.ltp > 0 && h.ltp < p.priceHigh! ? Math.max(h.ltp, p.price!) : p.priceHigh!);
				return { side: 'buy', symbol, qty: p.qty, limit, timing: h && h.ltp <= p.priceHigh! ? 'now' : 'wait', why: `${p.headline}. You already own it`, stop: p.stop, target: p.target, amount: p.qty * limit, risk: p.qty * Math.max(0, limit - p.stop), kind: 'add', urgency: 20 };
			}
		});
	}
	for (const x of i.ideas.filter((x) => !mine.has(x.symbol) && x.data.setup && x.kind && x.zone !== 'below')) {
		cands.push({
			score: x.score,
			make: () => {
				const st = x.data.setup!;
				const limit = tick(x.zone === 'in' ? Math.min(x.ltp, st.entryHigh) : st.entryHigh);
				const sz = size(i.capital, limit, st.stop, i.set, i.sizeFactor);
				return { side: 'buy', symbol: x.symbol, qty: sz.qty, limit, timing: x.zone === 'in' ? 'now' : 'wait', why: `Buy idea, score ${x.score}. ${x.zone === 'in' ? 'In the entry zone' : 'Wait for the dip into the zone'}`, stop: st.stop, target: st.target1, amount: sz.amount, risk: sz.risk, kind: 'idea', urgency: 10 };
			}
		});
	}
	cands.sort((a, b) => b.score - a.score);
	for (const c of cands.slice(0, MAX_NEW_BUYS)) {
		const t = c.make();
		if (!push(t)) left.push(t.symbol);
	}

	let sw = 0;
	for (const x of i.ideas.filter((x) => !mine.has(x.symbol) && x.data.swing.buy).sort((a, b) => b.score - a.score)) {
		if (sw >= MAX_SWING_BUYS) break;
		if (buys.some((b) => b.symbol === x.symbol)) continue;
		sw++;
		const limit = tick(x.ltp);
		const stop = tick(limit * (1 - stopPctFor(x.data.snap, i.set)));
		const sz = size(i.capital, limit, stop, i.set, i.sizeFactor);
		const t: Ticket = { side: 'buy', symbol: x.symbol, qty: sz.qty, limit, timing: 'now', why: 'Swing buy: oversold. Sell when the rebound is done', stop, target: null, amount: sz.amount, risk: sz.risk, kind: 'swing', urgency: 5 };
		if (!push(t)) left.push(t.symbol);
	}

	sells.sort((a, b) => b.urgency - a.urgency);
	return { sells, buys, spend, risk, skipped, left };
}

/** One line per order, in the order you'd type it into TMS. */
export const ticketLine = (t: Ticket) => `${t.side.toUpperCase()} ${t.symbol} ${t.qty} @ ${t.limit.toFixed(1)}`;
