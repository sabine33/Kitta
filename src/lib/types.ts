export interface Holding {
	symbol: string;
	name: string;
	sector: string;
	qty: number;
	ltp: number;
	prevClose: number;
	wacc: number | null;
	waccStatus: 'calculated' | 'estimated' | 'missing';
	cost: number | null;
	value: number;
	dayChange: number;
	dayPct: number;
	/** Net proceeds if sold now, after commission, SEBON, DP and CGT. */
	netValue: number;
	/** netValue - cost. Null when cost is unknown. */
	pnl: number | null;
	pnlPct: number | null;
	breakEven: number | null;
	daysToLongTerm: number | null;
	weight: number;
}

export interface PortfolioSummary {
	value: number;
	cost: number;
	netValue: number;
	pnl: number;
	pnlPct: number;
	dayChange: number;
	dayPct: number;
	inProfit: number;
	inLoss: number;
	missingCost: number;
	holdings: Holding[];
	pricesAsOf: string | null;
	lastSync: string | null;
}
