import { getPortfolio } from '#lib/server/portfolio.ts';
import { capitalOf, getIdeas, getMeta, getPlans, getSettings, getSwings } from '#lib/server/market.ts';
import { buildOrders } from '#lib/orders.ts';
import type { HoldingPlan } from '#lib/analysis.ts';

export async function load() {
	const portfolio = await getPortfolio();
	const [plans, ideas, meta, set, swings] = await Promise.all([
		getPlans(portfolio.holdings, portfolio.value).catch(() => new Map<string, HoldingPlan>()),
		getIdeas().catch(() => []),
		getMeta(),
		getSettings(),
		getSwings().catch(() => [])
	]);
	const orders = buildOrders({
		holdings: portfolio.holdings.map((h) => ({ symbol: h.symbol, qty: h.qty, ltp: h.ltp })),
		plans,
		ideas,
		swings,
		set,
		capital: capitalOf(portfolio.value, set),
		sizeFactor: meta?.mood.sizeFactor ?? 1
	});
	return { ...orders, mood: meta?.mood ?? null, computedAt: meta?.computedAt ?? null, cash: set.cash, riskPct: set.riskPct };
}
