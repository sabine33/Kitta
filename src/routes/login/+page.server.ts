import { fail, redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { makeSession, safeEqual, SESSION_MAX_AGE } from '#lib/server/crypto.ts';

export function load({ locals }) {
	if (locals.authed) redirect(303, '/');
}

export const actions = {
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const password = String(form.get('password') ?? '');
		if (!safeEqual(password, env.appPassword)) {
			await new Promise((r) => setTimeout(r, 600));
			return fail(401, { error: 'That password doesn’t match APP_PASSWORD.' });
		}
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
