import { fail, redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { clearFails, lockedFor, recordFail } from '#lib/server/ratelimit.ts';
import { makeSession, safeEqual, SESSION_MAX_AGE } from '#lib/server/crypto.ts';

export function load({ locals }) {
	if (locals.authed) redirect(303, '/');
}

export const actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		let who = 'unknown';
		try {
			who = getClientAddress();
		} catch {
			// No address behind some proxies: all attempts share one counter.
		}
		const wait = lockedFor(who);
		if (wait) return fail(429, { error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} minutes.` });
		const form = await request.formData();
		const password = String(form.get('password') ?? '');
		if (!safeEqual(password, env.appPassword)) {
			recordFail(who);
			await new Promise((r) => setTimeout(r, 600));
			return fail(401, { error: 'That password doesn’t match APP_PASSWORD.' });
		}
		clearFails(who);
		cookies.set('kitta_session', makeSession(), {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: SESSION_MAX_AGE
		});
		redirect(303, '/');
	}
};
