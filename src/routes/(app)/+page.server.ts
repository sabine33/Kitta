import { getPortfolio } from '#lib/server/portfolio.ts';

export async function load() {
	return { portfolio: await getPortfolio() };
}
