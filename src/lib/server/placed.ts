// Orders you've told Kitta you placed on TMS, so they leave the to-do list.
import { getKv, setKv } from './db.ts';

export interface Placed {
	at: string;
	qty: number;
	limit: number;
	kind: string;
}

const KEEP_MS = 5 * 864e5;

export async function getPlaced(): Promise<Record<string, Placed>> {
	const all = (await getKv<Record<string, Placed>>('orders_placed')) ?? {};
	const now = Date.now();
	return Object.fromEntries(Object.entries(all).filter(([, v]) => now - new Date(v.at).getTime() < KEEP_MS));
}

export async function markPlaced(key: string, p: Omit<Placed, 'at'>): Promise<void> {
	await setKv('orders_placed', { ...(await getPlaced()), [key]: { ...p, at: new Date().toISOString() } });
}

export async function undoPlaced(key: string): Promise<Placed | null> {
	const all = await getPlaced();
	const was = all[key] ?? null;
	delete all[key];
	await setKv('orders_placed', all);
	return was;
}
