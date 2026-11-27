import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { verifySession } from '#lib/server/crypto.ts';
import { startScheduler } from '#lib/server/scheduler.ts';
import { db } from '#lib/server/db.ts';

export const init: ServerInit = async () => {
	// A stray rejection from a background job should be logged, never crash the server.
	process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
	await db(); // create tables on boot
	startScheduler();
};

const PUBLIC = ['/login', '/healthz', '/api/cron', '/manifest.webmanifest'];

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.authed = verifySession(event.cookies.get('kitta_session'));
	const path = event.url.pathname;
	if (!event.locals.authed && !PUBLIC.some((p) => path === p || path.startsWith(p + '/'))) {
		redirect(303, '/login');
	}
	const res = await resolve(event);
	res.headers.set('X-Frame-Options', 'DENY');
	res.headers.set('Referrer-Policy', 'same-origin');
	res.headers.set('X-Content-Type-Options', 'nosniff');
	return res;
};
