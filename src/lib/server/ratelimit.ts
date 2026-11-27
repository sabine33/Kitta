// Slows down password guessing: five wrong tries in 15 minutes locks that address out for 15 minutes.
const WINDOW_MS = 15 * 60_000;
const MAX_FAILS = 5;
const fails = new Map<string, number[]>();

const recent = (key: string, now: number) => (fails.get(key) ?? []).filter((t) => now - t < WINDOW_MS);

/** Seconds until another attempt is allowed, or 0. */
export function lockedFor(key: string, now = Date.now()): number {
	const r = recent(key, now);
	return r.length >= MAX_FAILS ? Math.ceil((r[0] + WINDOW_MS - now) / 1000) : 0;
}

export function recordFail(key: string, now = Date.now()): void {
	fails.set(key, [...recent(key, now), now]);
	if (fails.size > 500) for (const k of fails.keys()) if (!recent(k, now).length) fails.delete(k);
}

export const clearFails = (key: string) => void fails.delete(key);
