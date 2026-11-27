// Web push to the installed PWA. VAPID keys are generated on first use and kept in
// the database, so there is nothing to configure.
import webpush from 'web-push';
import { all, getKv, run, setKv } from './db.ts';

interface Vapid {
	publicKey: string;
	privateKey: string;
}

async function vapid(): Promise<Vapid> {
	let v = await getKv<Vapid>('vapid');
	if (!v) {
		v = webpush.generateVAPIDKeys();
		await setKv('vapid', v);
	}
	return v;
}

export const publicKey = async () => (await vapid()).publicKey;

export async function saveSubscription(sub: { endpoint: string }): Promise<void> {
	await run(
		`INSERT INTO push_subs (endpoint, sub, created_at) VALUES (?, ?, datetime('now'))
		 ON CONFLICT(endpoint) DO UPDATE SET sub=excluded.sub`,
		[sub.endpoint, JSON.stringify(sub)]
	);
}

export const removeSubscription = (endpoint: string) => run('DELETE FROM push_subs WHERE endpoint = ?', [endpoint]);

export async function subscriptionCount(): Promise<number> {
	return (await all('SELECT 1 FROM push_subs')).length;
}

export interface PushMessage {
	title: string;
	body: string;
	url: string;
	tag: string;
}

/** Sends to every subscribed device. Returns how many accepted it. Drops dead subscriptions. */
export async function sendPush(msg: PushMessage): Promise<number> {
	const subs = await all<{ endpoint: string; sub: string }>('SELECT endpoint, sub FROM push_subs');
	if (!subs.length) return 0;
	const v = await vapid();
	const subject = process.env.ORIGIN?.startsWith('https://') ? process.env.ORIGIN : 'mailto:kitta@example.com';
	let ok = 0;
	await Promise.all(
		subs.map(async (s) => {
			try {
				await webpush.sendNotification(JSON.parse(s.sub), JSON.stringify(msg), {
					vapidDetails: { subject, publicKey: v.publicKey, privateKey: v.privateKey },
					TTL: 6 * 3600,
					urgency: 'high'
				});
				ok++;
			} catch (err) {
				const code = (err as { statusCode?: number }).statusCode;
				if (code === 404 || code === 410) await removeSubscription(s.endpoint);
				else console.error('[push]', code, (err as Error).message);
			}
		})
	);
	return ok;
}
