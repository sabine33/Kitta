// In-process scheduler. One container, no external cron needed.
import { all, getKv } from './db.ts';
import { dailyJob, syncQuotes } from './sync.ts';
import { computeSignals, signalsStale } from './market.ts';
import { pushAlerts } from './alerts.ts';
import { checkPriceAlerts } from './priceAlerts.ts';
import { env } from './env.ts';
import { inTradingWindow, npt } from './time.ts';

let started = false;

/** One pass of the schedule: live prices and alerts in market hours, the daily job after the close. */
export async function tick(): Promise<string> {
	const did: string[] = [];
	try {
		const t = npt();
		const noQuotes = !(await all('SELECT 1 FROM quotes LIMIT 1')).length;
		if (noQuotes || inTradingWindow()) {
			await syncQuotes();
			did.push('quotes');
			// Only alert on prices from today: on a holiday the feed keeps serving the last close.
			const asOf = (await getKv<string>('quotes_as_of')) ?? '';
			if (asOf.slice(0, 10) === t.date) {
				await pushAlerts().catch((err) => console.error('[alerts]', (err as Error).message));
				await checkPriceAlerts().catch((err) => console.error('[price alerts]', (err as Error).message));
				did.push('alerts');
			}
		}
		// Once a day after the close (15:45 NPT), or right away on a fresh install.
		const done = await getKv<string>('daily_done');
		if ((t.minutes >= 15 * 60 + 45 && done !== t.date) || !done) {
			await dailyJob();
			did.push('daily');
		} else if (await signalsStale()) {
			await computeSignals();
			did.push('signals');
		}
	} catch (err) {
		console.error('[scheduler]', (err as Error).message);
		did.push(`error: ${(err as Error).message}`);
	}
	return did.join(', ') || 'nothing due';
}

export function startScheduler() {
	if (started || !env.schedulerEnabled) return;
	started = true;
	setTimeout(() => void tick(), 5_000);
	setInterval(() => void tick(), 10 * 60_000).unref();
	console.log('[scheduler] running every 10 minutes');
}
