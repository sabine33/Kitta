// Nepal time helpers (UTC+05:45, no DST).
const OFFSET = 345 * 60_000;

export function npt(date = new Date()) {
	const d = new Date(date.getTime() + OFFSET);
	return {
		date: d.toISOString().slice(0, 10),
		month: d.toISOString().slice(0, 7),
		minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
		weekday: d.getUTCDay() // 0 = Sunday
	};
}

/** NEPSE trades 11:00–15:00 NPT. Holidays are caught by the feed's own market-status flag. */
export function inTradingWindow(date = new Date()): boolean {
	const t = npt(date);
	return t.weekday !== 6 && t.minutes >= 10 * 60 + 55 && t.minutes <= 15 * 60 + 20;
}
