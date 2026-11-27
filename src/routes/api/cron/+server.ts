// Optional trigger for an external scheduler: GET /api/cron?key=CRON_KEY&job=quotes|daily|meroshare|signals
import { env } from '#lib/server/env.ts';
import { safeEqual } from '#lib/server/crypto.ts';
import { computeSignals } from '#lib/server/market.ts';
import { dailyJob, syncMeroShare, syncQuotes } from '#lib/server/sync.ts';

export async function GET({ url }) {
	const key = url.searchParams.get('key') ?? '';
	if (!env.cronKey || !safeEqual(key, env.cronKey)) return new Response('Not found', { status: 404 });
	const job = url.searchParams.get('job') ?? 'quotes';
	try {
		if (job === 'daily') await dailyJob();
		else if (job === 'meroshare') await syncMeroShare();
		else if (job === 'signals') await computeSignals();
		else await syncQuotes();
		return Response.json({ ok: true, job });
	} catch (err) {
		return Response.json({ ok: false, error: (err as Error).message }, { status: 500 });
	}
}
