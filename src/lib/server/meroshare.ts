// Server-side client for MeroShare (CDSC). There is no public API: these are the
// same endpoints meroshare.cdsc.com.np calls. Only read endpoints are used.
import fallbackCapitals from './capitals.json' with { type: 'json' };

const BASE = 'https://webbackend.cdsc.com.np/api';
const HEADERS: Record<string, string> = {
	Accept: 'application/json, text/plain, */*',
	'Content-Type': 'application/json',
	Origin: 'https://meroshare.cdsc.com.np',
	Referer: 'https://meroshare.cdsc.com.np/',
	'User-Agent':
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
};

export interface Capital {
	id: number;
	code: string;
	name: string;
}

export class MeroShareError extends Error {
	status: number;
	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}

type Json = Record<string, unknown>;

async function call<T>(path: string, opts: { token?: string; body?: unknown; method?: string } = {}) {
	const headers = { ...HEADERS, Authorization: opts.token ?? 'null' };
	let lastErr: unknown;
	for (let attempt = 1; attempt <= 3; attempt++) {
		try {
			const res = await fetch(BASE + path, {
				method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
				headers,
				body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
				signal: AbortSignal.timeout(20_000)
			});
			const text = await res.text();
			let data: unknown = null;
			if (/^\s*<\?xml/i.test(text)) data = { message: text.match(/<message>([^<]+)<\/message>/i)?.[1] ?? 'MeroShare error' };
			else if (text) {
				try {
					data = JSON.parse(text);
				} catch {
					if (/<html|<!doctype/i.test(text)) throw new MeroShareError('MeroShare blocked the request. Try again in a few minutes.', 403);
					data = text;
				}
			}
			if ([429, 500, 502, 503, 504].includes(res.status) && attempt < 3) {
				await new Promise((r) => setTimeout(r, 800 * attempt));
				continue;
			}
			if (!res.ok) {
				const msg = (data as Json | null)?.message;
				const fallback = res.status === 401 ? 'MeroShare session expired.' : `MeroShare returned ${res.status}.`;
				throw new MeroShareError(typeof msg === 'string' && msg ? msg : fallback, res.status);
			}
			return { data: data as T, headers: res.headers };
		} catch (err) {
			lastErr = err;
			if (err instanceof MeroShareError) throw err;
			if (attempt < 3) await new Promise((r) => setTimeout(r, 800 * attempt));
		}
	}
	throw new MeroShareError(`Could not reach MeroShare (${(lastErr as Error)?.message ?? 'network error'}).`, 503);
}

let capitalsCache: { at: number; list: Capital[] } | undefined;

/** Depository participants for the login picker. Live, with a bundled fallback. */
export async function capitals(): Promise<Capital[]> {
	if (capitalsCache && Date.now() - capitalsCache.at < 864e5) return capitalsCache.list;
	try {
		const { data } = await call<Capital[]>('/meroShare/capital/');
		if (Array.isArray(data) && data.length) {
			const list = data.map((c) => ({ id: Number(c.id), code: String(c.code), name: String(c.name) }));
			list.sort((a, b) => a.name.localeCompare(b.name));
			capitalsCache = { at: Date.now(), list };
			return list;
		}
	} catch {
		/* fall through */
	}
	return [...(fallbackCapitals as Capital[])].sort((a, b) => a.name.localeCompare(b.name));
}

export interface Session {
	token: string;
	name: string;
	demat: string;
	boid: string;
	clientCode: string;
}

export async function login(capitalId: number, username: string, password: string): Promise<Session> {
	const { data, headers } = await call<Json>('/meroShare/auth/', {
		body: { clientId: capitalId, username: username.trim(), password }
	});
	const token = headers.get('authorization');
	if (!token) {
		const msg = typeof data?.message === 'string' ? data.message : 'MeroShare rejected those credentials.';
		throw new MeroShareError(msg, 401);
	}
	if (data?.passwordExpired) throw new MeroShareError('Your MeroShare password has expired. Change it on MeroShare, then reconnect.', 401);
	if (data?.accountExpired) throw new MeroShareError('Your MeroShare account has expired. Renew it with your DP.', 401);
	if (data?.dematExpired) throw new MeroShareError('Your demat account has expired. Renew it with your DP.', 401);

	const { data: me } = await call<Json>('/meroShare/ownDetail/', { token });
	return {
		token,
		name: String(me.name ?? ''),
		demat: String(me.demat ?? ''),
		boid: String(me.boid ?? me.demat ?? ''),
		clientCode: String(me.clientCode ?? '')
	};
}

export async function logout(s: Session): Promise<void> {
	await call('/meroShare/auth/logout/', { token: s.token, body: {} }).catch(() => undefined);
}

const num = (v: unknown) => {
	const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, ''));
	return Number.isFinite(n) ? n : 0;
};

/** Normalise CDSC dates ("2024-05-12", "2024-05-12 10:21:00", "12-05-2024") to YYYY-MM-DD. */
export function isoDate(v: unknown): string | null {
	const s = String(v ?? '').trim();
	let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (m) return `${m[1]}-${m[2]}-${m[3]}`;
	m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
	if (m) return `${m[3]}-${m[2]}-${m[1]}`;
	return null;
}

export interface PortfolioRow {
	symbol: string;
	name: string;
	qty: number;
	ltp: number;
	prevClose: number;
}

export async function portfolio(s: Session): Promise<PortfolioRow[]> {
	const { data } = await call<Json>('/meroShareView/myPortfolio/', {
		token: s.token,
		body: { sortBy: 'script', demat: [s.demat], clientCode: s.clientCode, page: 1, size: 500, sortAsc: true }
	});
	const rows = (data.meroShareMyPortfolio as Json[] | undefined) ?? [];
	return rows
		.map((r) => ({
			symbol: String(r.script ?? r.scrip ?? '').toUpperCase(),
			name: String(r.scriptDesc ?? ''),
			qty: num(r.currentBalance),
			ltp: num(r.lastTransactionPrice),
			prevClose: num(r.previousClosingPrice)
		}))
		.filter((r) => r.symbol && r.qty > 0);
}

export interface WaccRow {
	symbol: string;
	qty: number;
	rate: number;
	cost: number;
}

export async function waccReport(s: Session): Promise<{ rows: WaccRow[]; pending: boolean }> {
	const { data } = await call<Json>('/myPurchase/waccReport/', { token: s.token, body: { demat: s.demat } });
	const rows = ((data?.waccReportResponse as Json[] | undefined) ?? []).map((r) => ({
		symbol: String(r.scrip ?? '').toUpperCase(),
		qty: num(r.totalQuantity),
		rate: num(r.averageBuyRate),
		cost: num(r.totalCost)
	}));
	return { rows: rows.filter((r) => r.symbol), pending: data?.isWaccPending === true };
}

export interface PurchaseLot {
	qty: number;
	rate: number;
	cost: number;
	date: string | null;
	source: string;
}

/** Purchase source rows for one scrip (gives lot dates for the 365-day tax rule). */
export async function purchaseLots(s: Session, symbol: string): Promise<PurchaseLot[]> {
	const { data } = await call<Json | null>('/myPurchase/view/', {
		token: s.token,
		body: { demat: s.demat, scrip: symbol.toUpperCase() }
	});
	if (!data || typeof data !== 'object') return [];
	for (const key of ['waccSummaryResponse', 'waccResponse', 'data', 'object', 'rows', 'details']) {
		const arr = (data as Json)[key];
		if (!Array.isArray(arr) || !arr.length) continue;
		return (arr as Json[])
			.map((r) => {
				const qty = num(r.quantity ?? r.transactionQuantity ?? r.totalQuantity);
				const rate = num(r.userPrice ?? r.rate ?? r.purchasePrice ?? r.averageBuyRate);
				const cost = num(r.userCost ?? r.totalCost) || qty * rate;
				return {
					qty,
					rate,
					cost,
					date: isoDate(r.transactionDate ?? r.postDate),
					source: String(r.purchaseSource ?? r.source ?? '')
				};
			})
			.filter((l) => l.qty > 0);
	}
	return [];
}

export interface TxRow {
	symbol: string;
	date: string;
	description: string;
	credit: number;
	debit: number;
	balance: number;
}

/** Full demat transaction history (credits/debits), paged. */
export async function transactions(s: Session): Promise<TxRow[]> {
	const out: TxRow[] = [];
	for (let page = 1; page <= 50; page++) {
		const { data } = await call<Json>('/meroShareView/myTransaction/', {
			token: s.token,
			body: {
				boid: s.demat,
				clientCode: s.clientCode,
				script: null,
				fromDate: null,
				toDate: null,
				requestTypeScript: false,
				page,
				size: 200
			}
		});
		const rows = (data?.transactionView as Json[] | undefined) ?? [];
		for (const r of rows) {
			const date = isoDate(r.transactionDate);
			if (!date) continue;
			out.push({
				symbol: String(r.script ?? '').toUpperCase(),
				date,
				// CDSC's field names: creditQty/debitQty are strings ("20.0" or "-").
				description: String(r.historyDesc ?? r.historyDescription ?? '').replace(/\s+/g, ' ').trim(),
				credit: num(r.creditQty ?? r.creditQuantity),
				debit: num(r.debitQty ?? r.debitQuantity),
				balance: num(r.balAfterTrans ?? r.balanceAfterTransaction)
			});
		}
		const total = num(data?.totalItems);
		if (rows.length < 200 || out.length >= total) break;
	}
	return out;
}
