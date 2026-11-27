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

/** NEPSE trades Monday to Friday, 11:00–15:00 NPT (Sunday and Saturday are closed since April 2026). Holidays are caught by checking the prices are from today. */
export function inTradingWindow(date = new Date()): boolean {
	const t = npt(date);
	return t.weekday !== 0 && t.weekday !== 6 && t.minutes >= 10 * 60 + 55 && t.minutes <= 15 * 60 + 20;
}
