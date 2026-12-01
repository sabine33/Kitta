// All runtime configuration, read once from process.env.
function read(name: string, fallback?: string): string {
	const v = process.env[name]?.trim();
	if (v) return v;
	if (fallback !== undefined) return fallback;
	throw new Error(`Missing environment variable ${name}. See .env.example.`);
}

export const env = {
	get dbUrl() {
		return read('TURSO_DATABASE_URL', 'file:local.db');
	},
	get dbToken() {
		return process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
	},
	get appPassword() {
		return read('APP_PASSWORD');
	},
	get appSecret() {
		const s = read('APP_SECRET');
		if (s.length < 24) throw new Error('APP_SECRET must be at least 24 characters.');
		return s;
	},
	get feedBase() {
		return read('YONEPSE_BASE', 'https://raw.githubusercontent.com/Shubhamnpk/yonepse/main/data').replace(/\/+$/, '');
	},
	get cronKey() {
		return process.env.CRON_KEY?.trim() || undefined;
	},
	/** Serverless hosts (Vercel) have no long-running process, so jobs come in through /api/cron instead. */
	get schedulerEnabled() {
		return process.env.DISABLE_SCHEDULER !== '1' && !process.env.VERCEL;
	}
};
