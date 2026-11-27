import { getPortfolio } from '#lib/server/portfolio.ts';
import { getPlans } from '#lib/server/market.ts';

export async function load() {
	const portfolio = await getPortfolio();
	const plans = await getPlans(portfolio.holdings).catch(() => new Map<string, { action: string }>());
	return { portfolio, actions: Object.fromEntries([...plans].map(([k, p]) => [k, p.action])) as Record<string, string> };
}
