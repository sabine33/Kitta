import { fail } from '@sveltejs/kit';
import { getPortfolio } from '#lib/server/portfolio.ts';
import { capitalOf, getIdeas, getMeta, getPlans, getSettings, getSwings, trackSwing, untrackSwing } from '#lib/server/market.ts';
import { getPlaced, markPlaced, undoPlaced } from '#lib/server/placed.ts';
import { setKv } from '#lib/server/db.ts';
import { npt } from '#lib/server/time.ts';
import { buildOrders } from '#lib/orders.ts';
import type { HoldingPlan } from '#lib/analysis.ts';

export async function load({ url }) {
	const portfolio = await getPortfolio();
	const [plans, ideas, meta, set, swings, placed] = await Promise.all([
		getPlans(portfolio.holdings, portfolio.value).catch(() => new Map<string, HoldingPlan>()),
		getIdeas().catch(() => []),
		getMeta(),
		getSettings(),
		getSwings().catch(() => []),
		getPlaced()
	]);
	const { sells, options, budget, crowdedSkipped, nextUp, slotsFree } = buildOrders({
		holdings: portfolio.holdings.map((h) => ({ symbol: h.symbol, sector: h.sector, qty: h.qty, ltp: h.ltp, prevClose: h.prevClose, value: h.value })),
		plans,
		ideas,
		swings,
		set,
		capital: capitalOf(portfolio.value, set),
		portfolioValue: portfolio.value,
		budget: set.cash,
		sizeFactor: meta?.mood.sizeFactor ?? 1,
		mood: meta?.mood.level ?? 'mixed'
	});
	const recommended = options.find((o) => o.recommended)!.id;
	const picked = url.searchParams.get('plan');
	const selected = options.find((o) => o.id === picked) ?? options.find((o) => o.id === recommended)!;
	const split = <T extends { key: string }>(l: T[]) => ({ open: l.filter((t) => !placed[t.key]), done: l.filter((t) => placed[t.key]) });
	return {
		sells: split(sells),
		buys: split(selected.buys),
		options: options.map((o) => ({ ...o, buys: o.buys.map((b) => ({ symbol: b.symbol, amount: b.amount })) })),
		selected: selected.id,
		recommended,
		spend: selected.buys.filter((t) => !placed[t.key]).reduce((a, t) => a + t.amount, 0),
		risk: selected.buys.filter((t) => !placed[t.key]).reduce((a, t) => a + (t.risk ?? 0), 0),
		budget,
		crowdedSkipped,
		nextUp: selected.id === 'six' ? nextUp : [],
		slotsFree,
		placed,
		mood: meta?.mood ?? null,
		computedAt: meta?.computedAt ?? null,
		pricesAsOf: portfolio.pricesAsOf,
		riskPct: set.riskPct
	};
}

export const actions = {
	placed: async ({ request }) => {
		const f = await request.formData();
		const key = String(f.get('key') ?? '');
		const symbol = String(f.get('symbol') ?? '');
		const kind = String(f.get('kind') ?? '');
		const qty = Number(f.get('qty'));
		const limit = Number(f.get('limit'));
		if (!/^(buy|sell):[A-Z0-9]+$/.test(key) || !(qty > 0) || !(limit > 0)) return fail(400, { error: 'That order could not be saved.' });
		await markPlaced(key, { qty, limit, kind });
		// A swing buy starts its exit tracking right away, so the sell alert needs no extra tap.
		if (kind === 'swing') await trackSwing(symbol, limit, qty, npt().date);
		return { done: key };
	},
	undo: async ({ request }) => {
		const f = await request.formData();
		const key = String(f.get('key') ?? '');
		const was = await undoPlaced(key);
		if (was?.kind === 'swing') await untrackSwing(key.replace(/^buy:/, ''));
		return { done: key };
	},
	budget: async ({ request }) => {
		const v = Number((await request.formData()).get('cash'));
		if (!Number.isFinite(v) || v < 0 || v > 1e10) return fail(400, { error: 'Enter the amount in rupees, 0 or more.' });
		await setKv('settings', { ...(await getSettings()), cash: Math.round(v) });
		return { done: 'budget' };
	}
};
