// In-process scheduler. One container, no external cron needed.
import { all, getKv } from './db.ts';
import { dailyJob, syncQuotes } from './sync.ts';
import { env } from './env.ts';
import { inTradingWindow, npt } from './time.ts';

let started = false;

async function tick() {
	try {
		const t = npt();
		const noQuotes = !(await all('SELECT 1 FROM quotes LIMIT 1')).length;
		if (noQuotes || inTradingWindow()) await syncQuotes();
		// Once a day after the close (15:45 NPT), or right away on a fresh install.
		const done = await getKv<string>('daily_done');
		if ((t.minutes >= 15 * 60 + 45 && done !== t.date) || !done) await dailyJob();
	} catch (err) {
		console.error('[scheduler]', (err as Error).message);
	}
}

export function startScheduler() {
	if (started || !env.schedulerEnabled) return;
	started = true;
	setTimeout(tick, 5_000);
	setInterval(tick, 10 * 60_000).unref();
	console.log('[scheduler] running every 10 minutes');
}
