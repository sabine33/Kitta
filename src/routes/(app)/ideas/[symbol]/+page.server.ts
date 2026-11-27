import { error } from '@sveltejs/kit';
import { capitalOf, getIdea, getMeta, getPlans, getSettings, getSwings, toggleWatch, trackSwing, untrackSwing } from '#lib/server/market.ts';
import { fail } from '@sveltejs/kit';
import { npt } from '#lib/server/time.ts';
import { getPortfolio } from '#lib/server/portfolio.ts';
import { size } from '#lib/analysis.ts';
import { commission, estimateSell, FEES } from '#lib/fees.ts';

export async function load({ params }) {
	const symbol = params.symbol.toUpperCase();
	const [found, set, meta, portfolio, swings] = await Promise.all([getIdea(symbol), getSettings(), getMeta(), getPortfolio(), getSwings()]);
	if (!found) error(404, `No analysis for ${symbol}. Kitta covers equities with recent trading.`);
	const { idea, points } = found;
	const held = portfolio.holdings.find((h) => h.symbol === symbol) ?? null;
	const plan = held ? ((await getPlans([held], portfolio.value)).get(symbol) ?? null) : null;

	let trade = null;
	const st = idea.data.setup;
	if (st) {
		const mid = (st.entryLow + st.entryHigh) / 2;
		const sizing = size(capitalOf(portfolio.value, set), mid, st.stop, set, meta?.mood.sizeFactor ?? 1, held?.value ?? 0);
		const amount = sizing.qty * mid;
		const cost = amount + commission(amount) + amount * FEES.sebonRate + (sizing.qty ? FEES.dpCharge : 0);
		const half = Math.floor(sizing.qty / 2 / 10) * 10 || sizing.qty;
		trade = {
			mid,
			sizing,
			cost,
			netAtStop: sizing.qty ? estimateSell(sizing.qty, st.stop, cost).profit : 0,
			netHalfAtT1: half ? estimateSell(half, st.target1, (cost * half) / sizing.qty).profit : 0,
			half
		};
	}
	const swing = swings.find((x) => x.symbol === symbol) ?? null;
	return { swing, idea, points, plan, held: held && { qty: held.qty, wacc: held.wacc, pnl: held.pnl, pnlPct: held.pnlPct }, trade, settings: set, meta: meta ?? null };
}

export const actions = {
	track: async ({ params, request }) => {
		const f = await request.formData();
		const price = Number(f.get('price'));
		const qty = Number(f.get('qty')) || null;
		if (!(price > 0)) return fail(400, { error: 'Enter the price you bought at.' });
		await trackSwing(params.symbol.toUpperCase(), price, qty, npt().date);
		return { tracked: true };
	},
	untrack: async ({ params }) => {
		await untrackSwing(params.symbol.toUpperCase());
		return { tracked: false };
	},
	watch: async ({ params }) => {
		const on = await toggleWatch(params.symbol.toUpperCase());
		return { watching: on };
	}
};
