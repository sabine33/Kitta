// Phone alerts through ntfy.sh: install the ntfy app, subscribe to your topic, and
// enter the same topic in Account. No account, no keys. Each alert fires once a day.
import { getKv, setKv } from './db.ts';
import { getIdeas, getPlans, getSettings } from './market.ts';
import { getPortfolio } from './portfolio.ts';
import { npt } from './time.ts';

export interface Alert {
	key: string;
	symbol: string;
	title: string;
	body: string;
	tone: 'up' | 'down' | 'info';
}

const r0 = (n: number) => Math.round(n).toLocaleString('en-IN');

/** Price events worth acting on right now, from live quotes against stored plans. */
export async function currentAlerts(): Promise<Alert[]> {
	const portfolio = await getPortfolio();
	const [plans, ideas] = await Promise.all([getPlans(portfolio.holdings, portfolio.value), getIdeas()]);
	const out: Alert[] = [];
	for (const h of portfolio.holdings) {
		const p = plans.get(h.symbol);
		if (!p || !h.ltp) continue;
		if (h.ltp <= p.stop)
			out.push({ key: `stop:${h.symbol}`, symbol: h.symbol, tone: 'down', title: `${h.symbol} hit its stop`, body: `Now ${r0(h.ltp)}, stop ${r0(p.stop)}. Plan: exit if it closes here.` });
		else if (h.ltp >= p.target && p.action !== 'add')
			out.push({ key: `target:${h.symbol}`, symbol: h.symbol, tone: 'up', title: `${h.symbol} reached ${r0(p.target)}`, body: p.action === 'sell-on-bounce' ? 'This is the bounce you were waiting for. Consider selling.' : 'Target reached. Consider selling part and raising the stop.' });
	}
	for (const i of ideas) {
		if (!i.watched || i.held || !i.data.setup) continue;
		if (i.zone === 'in')
			out.push({ key: `zone:${i.symbol}`, symbol: i.symbol, tone: 'info', title: `${i.symbol} is in its buy zone`, body: `Now ${r0(i.ltp)}. Zone ${r0(i.data.setup.entryLow)}–${r0(i.data.setup.entryHigh)}, stop ${r0(i.data.setup.stop)}.` });
	}
	return out;
}

/** Sends new alerts to ntfy. Called after each intraday price refresh. */
export async function pushAlerts(): Promise<number> {
	const { ntfyTopic } = await getSettings();
	if (!ntfyTopic) return 0;
	const today = npt().date;
	const sent = (await getKv<{ date: string; keys: string[] }>('alerts_sent')) ?? { date: today, keys: [] };
	if (sent.date !== today) {
		sent.date = today;
		sent.keys = [];
	}
	let n = 0;
	for (const a of await currentAlerts()) {
		if (sent.keys.includes(a.key)) continue;
		const res = await fetch(`https://ntfy.sh/${encodeURIComponent(ntfyTopic)}`, {
			method: 'POST',
			body: a.body,
			headers: { Title: a.title, Tags: a.tone === 'down' ? 'warning' : a.tone === 'up' ? 'chart_with_upwards_trend' : 'eyes' },
			signal: AbortSignal.timeout(10_000)
		}).catch(() => null);
		if (res?.ok) {
			sent.keys.push(a.key);
			n++;
		}
	}
	await setKv('alerts_sent', sent);
	return n;
}

export async function testAlert(topic: string): Promise<boolean> {
	const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
		method: 'POST',
		body: 'Alerts from Kitta will arrive here.',
		headers: { Title: 'Kitta is connected' },
		signal: AbortSignal.timeout(10_000)
	}).catch(() => null);
	return Boolean(res?.ok);
}
