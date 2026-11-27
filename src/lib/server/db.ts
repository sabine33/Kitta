import { createClient, type Client, type InValue } from '@libsql/client';
import { env } from './env.ts';

let client: Client | undefined;
let ready: Promise<void> | undefined;

const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
	`CREATE TABLE IF NOT EXISTS holdings (
		symbol TEXT PRIMARY KEY,
		name TEXT,
		qty REAL NOT NULL,
		wacc REAL,
		cost REAL,
		wacc_status TEXT NOT NULL DEFAULT 'missing',
		ms_ltp REAL,
		ms_prev_close REAL,
		updated_at TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS lots (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		symbol TEXT NOT NULL,
		qty REAL NOT NULL,
		rate REAL,
		cost REAL,
		date TEXT,
		source TEXT
	)`,
	`CREATE INDEX IF NOT EXISTS lots_symbol ON lots(symbol)`,
	`CREATE TABLE IF NOT EXISTS transactions (
		id TEXT PRIMARY KEY,
		symbol TEXT NOT NULL,
		date TEXT NOT NULL,
		description TEXT,
		credit REAL NOT NULL DEFAULT 0,
		debit REAL NOT NULL DEFAULT 0,
		balance REAL
	)`,
	`CREATE INDEX IF NOT EXISTS tx_date ON transactions(date DESC)`,
	`CREATE INDEX IF NOT EXISTS tx_symbol ON transactions(symbol)`,
	`CREATE TABLE IF NOT EXISTS securities (symbol TEXT PRIMARY KEY, name TEXT, sector TEXT, instrument TEXT)`,
	`CREATE TABLE IF NOT EXISTS quotes (
		symbol TEXT PRIMARY KEY,
		ltp REAL NOT NULL,
		prev_close REAL,
		change REAL,
		pct REAL,
		high REAL,
		low REAL,
		volume REAL,
		as_of TEXT
	)`,
	`CREATE TABLE IF NOT EXISTS prices_daily (
		symbol TEXT NOT NULL,
		date TEXT NOT NULL,
		close REAL NOT NULL,
		volume REAL,
		PRIMARY KEY (symbol, date)
	)`,
	`CREATE TABLE IF NOT EXISTS fundamentals (symbol TEXT PRIMARY KEY, eps REAL, pe REAL, bvps REAL, period TEXT)`,
	`CREATE TABLE IF NOT EXISTS signals (
		symbol TEXT PRIMARY KEY,
		name TEXT,
		sector TEXT,
		score INTEGER NOT NULL,
		kind TEXT,
		data TEXT NOT NULL,
		series TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`,
	// Full daily price history per scrip, stored once and extended each evening.
	// d/c/t are JSON arrays of dates, raw closes and turnover (rupees).
	`CREATE TABLE IF NOT EXISTS history (
		symbol TEXT PRIMARY KEY,
		d TEXT NOT NULL,
		c TEXT NOT NULL,
		t TEXT NOT NULL,
		last TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS swings (symbol TEXT PRIMARY KEY, entry_date TEXT NOT NULL, entry_price REAL NOT NULL, qty REAL)`,
	`CREATE TABLE IF NOT EXISTS price_alerts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		symbol TEXT NOT NULL,
		dir TEXT NOT NULL,
		price REAL NOT NULL,
		note TEXT,
		created_at TEXT NOT NULL,
		fired_at TEXT,
		fired_price REAL
	)`,
	`CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, sub TEXT NOT NULL, created_at TEXT NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS watchlist (symbol TEXT PRIMARY KEY, added_at TEXT NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS sync_log (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		kind TEXT NOT NULL,
		ok INTEGER NOT NULL,
		message TEXT,
		at TEXT NOT NULL DEFAULT (datetime('now'))
	)`
];

function getClient(): Client {
	client ??= createClient({ url: env.dbUrl, authToken: env.dbToken });
	return client;
}

export async function db(): Promise<Client> {
	const c = getClient();
	ready ??= c.batch(SCHEMA, 'write').then(() => undefined);
	await ready;
	return c;
}

export async function all<T>(sql: string, args: InValue[] = []): Promise<T[]> {
	const c = await db();
	const r = await c.execute({ sql, args });
	return r.rows as unknown as T[];
}

export async function one<T>(sql: string, args: InValue[] = []): Promise<T | undefined> {
	return (await all<T>(sql, args))[0];
}

export async function run(sql: string, args: InValue[] = []): Promise<void> {
	const c = await db();
	await c.execute({ sql, args });
}

export async function batch(stmts: { sql: string; args: InValue[] }[]): Promise<void> {
	if (!stmts.length) return;
	const c = await db();
	// Turso batches are transactional; chunk to stay well under request limits.
	for (let i = 0; i < stmts.length; i += 400) {
		await c.batch(stmts.slice(i, i + 400), 'write');
	}
}

export async function getKv<T>(key: string): Promise<T | undefined> {
	const row = await one<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
	return row ? (JSON.parse(row.value) as T) : undefined;
}

export async function setKv(key: string, value: unknown): Promise<void> {
	await run(
		`INSERT INTO kv (key, value, updated_at) VALUES (?, ?, datetime('now'))
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
		[key, JSON.stringify(value)]
	);
}

export async function delKv(key: string): Promise<void> {
	await run('DELETE FROM kv WHERE key = ?', [key]);
}

export async function log(kind: string, ok: boolean, message: string): Promise<void> {
	await run('INSERT INTO sync_log (kind, ok, message) VALUES (?, ?, ?)', [kind, ok ? 1 : 0, message.slice(0, 500)]);
	await run('DELETE FROM sync_log WHERE id NOT IN (SELECT id FROM sync_log ORDER BY id DESC LIMIT 200)');
}
