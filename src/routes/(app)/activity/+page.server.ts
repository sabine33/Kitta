import { all } from '#lib/server/db.ts';

export async function load({ url }) {
	const symbol = url.searchParams.get('symbol')?.toUpperCase() ?? null;
	const txs = await all<{ symbol: string; date: string; description: string; credit: number; debit: number; balance: number }>(
		`SELECT symbol, date, description, credit, debit, balance FROM transactions
		 ${symbol ? 'WHERE symbol = ?' : ''} ORDER BY date DESC, symbol LIMIT 500`,
		symbol ? [symbol] : []
	);
	return { txs, symbol };
}
