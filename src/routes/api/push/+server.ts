// Push subscriptions for this browser. Requires the session cookie (see hooks).
import { error, json } from '@sveltejs/kit';
import { publicKey, removeSubscription, saveSubscription } from '#lib/server/push.ts';

export async function GET() {
	return json({ publicKey: await publicKey() });
}

export async function POST({ request }) {
	const sub = await request.json().catch(() => null);
	if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) error(400, 'Invalid subscription');
	await saveSubscription(sub);
	return json({ ok: true });
}

export async function DELETE({ request }) {
	const { endpoint } = await request.json().catch(() => ({}));
	if (endpoint) await removeSubscription(endpoint);
	return json({ ok: true });
}
