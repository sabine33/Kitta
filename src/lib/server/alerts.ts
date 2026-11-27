// Alerts to your phone: web push to the installed app, and optionally ntfy.sh.
//
// Intraday (every 10 minutes in market hours, from live prices):
//   - a holding closes in on its stop, target or sell-on-bounce price;
//   - a strong buy idea (score 85+) or a watched stock enters its buy zone.
// Evening (after the analysis):
//   - a holding's plan changes to Sell, Trim or Sell on bounce;
//   - oversold swing buys for tomorrow, and exits for swings you're tracking.
// Each alert is sent once (per day for price alerts, per change for plan alerts).
import { getKv, setKv } from './db.ts';
import { getIdeas, getPlans, getSettings, getSwings } from './market.ts';
import { getPortfolio } from './portfolio.ts';
import { sendPush } from './push.ts';
import { npt } from './time.ts';

export interface Alert {
	key: string;
	symbol: string;
	title: string;
	body: string;
	url: string;
	tone: 'up' | 'down' | 'info';
}

const r0 = (n: number) => Math.round(n).toLocaleString('en-IN');
const IDEA_ALERT_SCORE = 85;

/** Price events worth acting on right now, from live quotes against stored plans. */
export async function currentAlerts(): Promise<Alert[]> {
	const portfolio = await getPortfolio();
	const [plans, ideas] = await Promise.all([getPlans(portfolio.holdings, portfolio.value), getIdeas()]);
	const out: Alert[] = [];
	for (const h of portfolio.holdings) {
		const p = plans.get(h.symbol);
		if (!p || !h.ltp) continue;
		const url = `/holdings/${h.symbol}`;
		if (h.ltp <= p.stop)
			out.push({ key: `stop:${h.symbol}`, symbol: h.symbol, url, tone: 'down', title: `${h.symbol} hit its stop`, body: `Now ${r0(h.ltp)}, stop ${r0(p.stop)}. Plan: sell if it closes here.` });
		else if (h.ltp >= p.target && p.action !== 'add')
			out.push({ key: `target:${h.symbol}`, symbol: h.symbol, url, tone: 'up', title: p.action === 'sell-on-bounce' ? `${h.symbol}: sell point reached` : `${h.symbol} reached ${r0(p.target)}`, body: p.action === 'sell-on-bounce' ? `Now ${r0(h.ltp)}. This is the bounce to sell into.` : `Now ${r0(h.ltp)}. Consider selling part and raising the stop.` });
	}
	const zone = ideas
		.filter((i) => i.data.setup && !i.held && i.zone === 'in' && (i.watched || i.score >= IDEA_ALERT_SCORE))
		.sort((a, b) => Number(b.watched) - Number(a.watched) || b.score - a.score)
		.slice(0, 5);
	for (const i of zone) {
		const s = i.data.setup!;
		out.push({ key: `zone:${i.symbol}`, symbol: i.symbol, url: `/ideas/${i.symbol}`, tone: 'info', title: `${i.symbol} is at its buy point`, body: `Now ${r0(i.ltp)}, zone ${r0(s.entryLow)}–${r0(s.entryHigh)}, score ${i.score}. Stop ${r0(s.stop)}.` });
	}
	return out;
}

/** Plan changes and swing signals, computed after the evening analysis. */
export async function eveningAlerts(): Promise<Alert[]> {
	const portfolio = await getPortfolio();
	const [plans, ideas, swings] = await Promise.all([getPlans(portfolio.holdings, portfolio.value), getIdeas(), getSwings()]);
	const out: Alert[] = [];
	for (const [symbol, p] of plans) {
		if (p.action === 'hold' || p.action === 'add') continue;
		out.push({ key: `plan:${symbol}:${p.action}`, symbol, url: `/holdings/${symbol}`, tone: 'down', title: `${symbol}: ${p.action === 'trim' ? 'trim' : p.action === 'sell' ? 'sell' : 'sell on bounce'}`, body: p.headline });
	}
	for (const s of swings) {
		if (!s.exit) continue;
		const pnl = (s.ltp / s.entryPrice - 1) * 100;
		out.push({ key: `swingexit:${s.symbol}:${s.entryDate}`, symbol: s.symbol, url: `/ideas/${s.symbol}`, tone: pnl >= 0 ? 'up' : 'down', title: `Swing exit: sell ${s.symbol} tomorrow`, body: s.exit === 'rsi' ? `RSI back above 50 (${s.rsi.toFixed(0)}). ${pnl >= 0 ? '+' : ''}${pnl.toFixed(1)}% before charges.` : `Held ${s.sessions} sessions without a rebound. Exit per the rule.` });
	}
	const tracked = new Set(swings.map((s) => s.symbol));
	const buys = ideas.filter((i) => i.data.swing?.buy && !tracked.has(i.symbol)).sort((a, b) => b.score - a.score).slice(0, 5);
	if (buys.length) {
		const day = npt().date;
		out.push({ key: `swingbuy:${day}`, symbol: buys[0].symbol, url: '/ideas?view=swing', tone: 'info', title: `Swing buys for tomorrow: ${buys.map((b) => b.symbol).join(', ')}`, body: 'Oversold (RSI under 30). Buy near tomorrow’s close; Kitta tells you when to sell.' });
	}
	return out;
}

export interface Sent {
	at: string;
	title: string;
	body: string;
	url: string;
	tone: Alert['tone'];
}

/** The last 40 notifications Kitta sent, so you can see what you may have missed. */
export const getNotifications = async () => (await getKv<Sent[]>('notif_log')) ?? [];

async function record(a: Alert) {
	const log = await getNotifications();
	log.unshift({ at: new Date().toISOString(), title: a.title, body: a.body, url: a.url, tone: a.tone });
	await setKv('notif_log', log.slice(0, 40));
}

export async function deliver(a: Alert, topic: string): Promise<boolean> {
	let ok = (await sendPush({ title: a.title, body: a.body, url: a.url, tag: a.key }).catch(() => 0)) > 0;
	if (topic) {
		const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
			method: 'POST',
			body: a.body,
			headers: { Title: a.title, Tags: a.tone === 'down' ? 'warning' : a.tone === 'up' ? 'chart_with_upwards_trend' : 'eyes', Click: a.url },
			signal: AbortSignal.timeout(10_000)
		}).catch(() => null);
		ok ||= Boolean(res?.ok);
	}
	if (ok && a.key !== 'test') await record(a).catch(() => undefined);
	return ok;
}

async function sendOnce(alerts: Alert[], store: string, resetDaily: boolean): Promise<number> {
	const { ntfyTopic } = await getSettings();
	const today = npt().date;
	const sent = (await getKv<{ date: string; keys: string[] }>(store)) ?? { date: today, keys: [] };
	if (resetDaily && sent.date !== today) sent.keys = [];
	sent.date = today;
	let n = 0;
	for (const a of alerts) {
		if (sent.keys.includes(a.key)) continue;
		if (await deliver(a, ntfyTopic)) {
			sent.keys.push(a.key);
			n++;
		}
	}
	// Plan alerts re-fire only when the action changes, so forget keys that no longer apply.
	if (!resetDaily) sent.keys = sent.keys.filter((k) => alerts.some((a) => a.key === k));
	await setKv(store, sent);
	return n;
}

export const pushAlerts = async () => sendOnce(await currentAlerts(), 'alerts_sent', true);
export const pushEveningAlerts = async () => sendOnce(await eveningAlerts(), 'alerts_evening', false);

export async function testAlert(topic: string): Promise<boolean> {
	return deliver({ key: 'test', symbol: '', url: '/', tone: 'info', title: 'Kitta is connected', body: 'Buy and sell alerts will arrive here.' }, topic);
}
