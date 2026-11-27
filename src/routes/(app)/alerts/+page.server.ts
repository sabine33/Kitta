import { fail } from '@sveltejs/kit';
import { all, one } from '#lib/server/db.ts';
import { getNotifications, testAlert } from '#lib/server/alerts.ts';
import { getSettings } from '#lib/server/market.ts';
import { AlertError, addPriceAlert, listPriceAlerts, rearmPriceAlert, removePriceAlert } from '#lib/server/priceAlerts.ts';
import { subscriptionCount } from '#lib/server/push.ts';

export async function load({ url }) {
	const symbol = (url.searchParams.get('symbol') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
	const [alerts, notifications, devices, symbols, quote] = await Promise.all([
		listPriceAlerts(),
		getNotifications(),
		subscriptionCount(),
		all<{ symbol: string; name: string }>(`SELECT symbol, name FROM securities WHERE instrument = 'Equity' ORDER BY symbol`),
		symbol ? one<{ ltp: number }>('SELECT ltp FROM quotes WHERE symbol = ?', [symbol]) : Promise.resolve(undefined)
	]);
	const price = Number(url.searchParams.get('price'));
	const dir = url.searchParams.get('dir') === 'below' ? 'below' : 'above';
	return { alerts, notifications, devices, symbols, prefill: symbol, prefillLtp: quote ? Number(quote.ltp) : null, prefillPrice: price > 0 ? String(price) : '', prefillDir: dir as 'above' | 'below' };
}

export const actions = {
	add: async ({ request }) => {
		const f = await request.formData();
		try {
			await addPriceAlert(String(f.get('symbol') ?? ''), String(f.get('dir') ?? ''), Number(f.get('price')), String(f.get('note') ?? ''));
			return { done: 'Alert added.' };
		} catch (err) {
			if (err instanceof AlertError) return fail(400, { error: err.message });
			throw err;
		}
	},
	remove: async ({ request }) => {
		await removePriceAlert(Number((await request.formData()).get('id')));
		return { done: 'Alert deleted.' };
	},
	rearm: async ({ request }) => {
		await rearmPriceAlert(Number((await request.formData()).get('id')));
		return { done: 'Alert is active again.' };
	},
	test: async () => {
		const { ntfyTopic } = await getSettings();
		return (await testAlert(ntfyTopic)) ? { done: 'Test notification sent.' } : fail(400, { error: 'No device received it. Turn on notifications first.' });
	}
};
