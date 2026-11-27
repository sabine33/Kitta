import { getPortfolio } from '#lib/server/portfolio.ts';
import { getIdeas, getMeta, getPlans, getSwings } from '#lib/server/market.ts';
import type { HoldingPlan } from '#lib/analysis.ts';

export async function load() {
	const portfolio = await getPortfolio();
	const [plans, ideas, meta] = await Promise.all([
		getPlans(portfolio.holdings).catch(() => new Map<string, HoldingPlan>()),
		getIdeas().catch(() => []),
		getMeta()
	]);
	const swings = (await getSwings().catch(() => [])).filter((s) => s.exit);
	const todo = [...plans]
		.filter(([, p]) => p.action !== 'hold')
		.map(([symbol, p]) => ({ symbol, action: p.action, headline: p.headline, urgency: p.urgency }))
		.sort((a, b) => b.urgency - a.urgency)
		// At most three "add" suggestions, so the list stays about what matters most.
		.filter((t, _, l) => t.action !== 'add' || l.filter((x) => x.action === 'add').indexOf(t) < 3);
	const zone = ideas
		.filter((i) => i.data.setup && !i.held && (i.zone === 'in' || i.watched))
		.sort((a, b) => Number(b.watched) - Number(a.watched) || b.score - a.score)
		.slice(0, 3)
		.map((i) => ({ symbol: i.symbol, score: i.score, zone: i.zone, watched: i.watched, low: i.data.setup!.entryLow, high: i.data.setup!.entryHigh }));
	return { portfolio, todo, zone, swings, mood: meta?.mood ?? null };
}
