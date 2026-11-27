import { all, getKv, one } from './db.ts';
import { breakEvenPrice, estimateSell, type Lot } from '../fees.ts';
import type { Holding, PortfolioSummary } from '../types.ts';

interface Row {
	symbol: string;
	name: string | null;
	sec_name: string | null;
	sector: string | null;
	qty: number;
	wacc: number | null;
	wacc_status: string;
	ms_ltp: number | null;
	ms_prev_close: number | null;
	ltp: number | null;
	prev_close: number | null;
}

async function lotsBySymbol(): Promise<Map<string, Lot[]>> {
	const rows = await all<{ symbol: string; qty: number; date: string | null }>('SELECT symbol, qty, date FROM lots');
	const m = new Map<string, Lot[]>();
	for (const r of rows) {
		const list = m.get(r.symbol) ?? [];
		list.push({ qty: Number(r.qty), date: r.date });
		m.set(r.symbol, list);
	}
	return m;
}

export async function getPortfolio(): Promise<PortfolioSummary> {
	const rows = await all<Row>(`
		SELECT h.symbol, h.name, s.name AS sec_name, s.sector, h.qty, h.wacc, h.wacc_status,
		       h.ms_ltp, h.ms_prev_close, q.ltp, q.prev_close
		FROM holdings h
		LEFT JOIN quotes q ON q.symbol = h.symbol
		LEFT JOIN securities s ON s.symbol = h.symbol`);
	const lots = await lotsBySymbol();

	const holdings: Holding[] = rows.map((r) => {
		const qty = Number(r.qty);
		const ltp = Number(r.ltp ?? r.ms_ltp ?? 0);
		const prevClose = Number(r.prev_close ?? r.ms_prev_close ?? ltp);
		const wacc = r.wacc ? Number(r.wacc) : null;
		const cost = wacc ? wacc * qty : null;
		const sell = estimateSell(qty, ltp, cost ?? 0, lots.get(r.symbol));
		// Without a cost basis, CGT can't be known; show value after charges only.
		const netValue = cost === null ? sell.gross - sell.commission - sell.sebon - sell.dp : sell.net;
		const pnl = cost === null ? null : netValue - cost;
		return {
			symbol: r.symbol,
			name: r.sec_name ?? r.name ?? r.symbol,
			sector: r.sector ?? 'Others',
			qty,
			ltp,
			prevClose,
			wacc,
			waccStatus: (r.wacc_status as Holding['waccStatus']) ?? 'missing',
			cost,
			value: qty * ltp,
			dayChange: qty * (ltp - prevClose),
			dayPct: prevClose ? ((ltp - prevClose) / prevClose) * 100 : 0,
			netValue,
			pnl,
			pnlPct: pnl !== null && cost ? (pnl / cost) * 100 : null,
			breakEven: cost ? breakEvenPrice(qty, cost) : null,
			daysToLongTerm: sell.daysToLongTerm,
			weight: 0
		};
	});

	const value = holdings.reduce((a, h) => a + h.value, 0);
	for (const h of holdings) h.weight = value ? h.value / value : 0;
	holdings.sort((a, b) => b.value - a.value);

	const known = holdings.filter((h) => h.cost !== null);
	const cost = known.reduce((a, h) => a + (h.cost ?? 0), 0);
	const netKnown = known.reduce((a, h) => a + h.netValue, 0);
	const dayChange = holdings.reduce((a, h) => a + h.dayChange, 0);
	const prevValue = value - dayChange;

	const asOf = await one<{ as_of: string | null }>('SELECT MAX(as_of) AS as_of FROM quotes');
	return {
		value,
		cost,
		netValue: holdings.reduce((a, h) => a + h.netValue, 0),
		pnl: netKnown - cost,
		pnlPct: cost ? ((netKnown - cost) / cost) * 100 : 0,
		dayChange,
		dayPct: prevValue ? (dayChange / prevValue) * 100 : 0,
		inProfit: holdings.filter((h) => (h.pnl ?? 0) > 0).length,
		inLoss: holdings.filter((h) => (h.pnl ?? 0) < 0).length,
		missingCost: holdings.length - known.length,
		holdings,
		pricesAsOf: asOf?.as_of ?? null,
		lastSync: (await getKv<string>('ms_last_sync')) ?? null
	};
}
