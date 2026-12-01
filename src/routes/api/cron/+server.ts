// Trigger for external schedulers (GitHub Actions, Vercel cron, any pinger).
//   GET /api/cron?job=tick|quotes|daily|meroshare|signals
// Auth: `Authorization: Bearer CRON_KEY` (what Vercel cron sends as CRON_SECRET) or `?key=CRON_KEY`.
// `tick` does whatever is due right now, so it is safe to call every 10 minutes.
import { env } from '#lib/server/env.ts';
import { safeEqual } from '#lib/server/crypto.ts';
import { computeSignals } from '#lib/server/market.ts';
import { tick } from '#lib/server/scheduler.ts';
import { dailyJob, syncMeroShare, syncQuotes } from '#lib/server/sync.ts';

// The daily job downloads price history and re-scores every stock; give it the most time Vercel allows.
export const config = { maxDuration: 300 };

export async function GET({ url, request }) {
	const secret = env.cronKey ?? process.env.CRON_SECRET?.trim();
	const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
	const key = url.searchParams.get('key') ?? bearer;
	if (!secret || !safeEqual(key, secret)) return new Response('Not found', { status: 404 });
	const job = url.searchParams.get('job') ?? 'tick';
	try {
		let did: string = job;
		if (job === 'daily') await dailyJob();
		else if (job === 'meroshare') await syncMeroShare();
		else if (job === 'signals') await computeSignals();
		else if (job === 'quotes') await syncQuotes();
		else did = await tick();
		return Response.json({ ok: !did.startsWith('error'), job, did });
	} catch (err) {
		return Response.json({ ok: false, error: (err as Error).message }, { status: 500 });
	}
}
