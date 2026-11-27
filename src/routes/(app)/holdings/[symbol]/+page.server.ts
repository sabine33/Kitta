import { error } from '@sveltejs/kit';
import { all, one } from '#lib/server/db.ts';
import { getPortfolio } from '#lib/server/portfolio.ts';
import { estimateSell } from '#lib/fees.ts';
import { getIdea, getPlans } from '#lib/server/market.ts';

export async function load({ params }) {
	const symbol = params.symbol.toUpperCase();
	const portfolio = await getPortfolio();
	const h = portfolio.holdings.find((x) => x.symbol === symbol);
	if (!h) error(404, `${symbol} isn't in your portfolio.`);

	const [points, lots, txs, fundamentals, quote, idea, plans] = await Promise.all([
		all<{ date: string; close: number }>(
			'SELECT date, close FROM prices_daily WHERE symbol = ? ORDER BY date',
			[symbol]
		),
		all<{ qty: number; rate: number | null; date: string | null; source: string | null }>(
			'SELECT qty, rate, date, source FROM lots WHERE symbol = ? ORDER BY date',
			[symbol]
		),
		all<{ date: string; description: string; credit: number; debit: number; balance: number }>(
			'SELECT date, description, credit, debit, balance FROM transactions WHERE symbol = ? ORDER BY date DESC LIMIT 50',
			[symbol]
		),
		one<{ eps: number | null; pe: number | null; bvps: number | null; period: string | null }>(
			'SELECT eps, pe, bvps, period FROM fundamentals WHERE symbol = ?',
			[symbol]
		),
		one<{ high: number | null; low: number | null; as_of: string | null }>(
			'SELECT high, low, as_of FROM quotes WHERE symbol = ?',
			[symbol]
		),
		getIdea(symbol),
		getPlans([h], portfolio.value)
	]);

	const sell = estimateSell(
		h.qty,
		h.ltp,
		h.cost ?? 0,
		lots.map((l) => ({ qty: Number(l.qty), date: l.date }))
	);

	return {
		h,
		sell,
		// Prefer the bonus/right-adjusted series from the signals job.
		points: idea?.points.length ? idea.points : points.map((p) => ({ date: p.date, close: Number(p.close) })),
		plan: plans.get(symbol) ?? null,
		score: idea?.idea.score ?? null,
		lots,
		txs,
		fundamentals: fundamentals ?? null,
		quote: quote ?? null
	};
}
