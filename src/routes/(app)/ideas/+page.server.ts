import { getIdeas, getMeta } from '#lib/server/market.ts';

export async function load() {
	const [ideas, meta] = await Promise.all([getIdeas(), getMeta()]);
	// Send only what the list needs; the full analysis loads on the detail page.
	const rows = ideas
		.map((i) => ({
			symbol: i.symbol,
			name: i.name,
			sector: i.sector,
			score: i.score,
			kind: i.kind,
			ltp: i.ltp,
			zone: i.zone,
			watched: i.watched,
			held: i.held,
			data: {
				setup: i.data.setup && { entryLow: i.data.setup.entryLow, entryHigh: i.data.setup.entryHigh, stop: i.data.setup.stop, target1: i.data.setup.target1 },
				blocked: i.data.blocked
			}
		}))
		.sort((a, b) => b.score - a.score);
	return { rows, meta: meta ?? null };
}
