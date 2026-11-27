// Nepal secondary-market charges for equity shares (individual investors).
// Source: SEBON slabs as published by ShareHub, CGT rates effective 22 Sep 2026.
// Edit here when SEBON or the Finance Ministry changes them.
export const FEES = {
	commissionSlabs: [
		{ upTo: 50_000, rate: 0.0036 },
		{ upTo: 500_000, rate: 0.0033 },
		{ upTo: 2_000_000, rate: 0.0031 },
		{ upTo: 10_000_000, rate: 0.0027 },
		{ upTo: Infinity, rate: 0.0024 }
	],
	minCommission: 10,
	sebonRate: 0.00015,
	dpCharge: 25,
	cgtLongTerm: 0.0375, // held more than 365 days
	cgtShortTerm: 0.05, // held 365 days or less
	longTermDays: 365
} as const;

export function commission(amount: number): number {
	if (amount <= 0) return 0;
	const slab = FEES.commissionSlabs.find((s) => amount <= s.upTo)!;
	return Math.max(FEES.minCommission, amount * slab.rate);
}

export interface Lot {
	qty: number;
	date: string | null;
}

export interface SellEstimate {
	gross: number;
	commission: number;
	sebon: number;
	dp: number;
	cgt: number;
	net: number;
	/** Net proceeds minus cost: what you'd actually pocket. */
	profit: number;
	longTermQty: number;
	shortTermQty: number;
	/** Days until the youngest short-term units cross 365 days, if any. */
	daysToLongTerm: number | null;
}

/**
 * What selling `qty` shares at `price` would leave you with, given an all-in
 * cost basis (MeroShare WACC already includes purchase charges).
 * CGT is levied on the gain after purchase cost and sale charges, split by how
 * long each unit was held. Units are sold first-in, first-out.
 */
export function estimateSell(
	qty: number,
	price: number,
	costBasis: number,
	lots: Lot[] = [],
	today = new Date()
): SellEstimate {
	const gross = qty * price;
	const comm = commission(gross);
	const sebon = gross * FEES.sebonRate;
	const dp = qty > 0 ? FEES.dpCharge : 0;
	const charges = comm + sebon + dp;
	const gain = gross - charges - costBasis;

	// FIFO: figure out how many of the units being sold are long-term.
	const sorted = [...lots].filter((l) => l.qty > 0).sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
	let remaining = qty;
	let longQty = 0;
	let youngestShortDays: number | null = null;
	for (const lot of sorted) {
		if (remaining <= 0) break;
		const take = Math.min(lot.qty, remaining);
		remaining -= take;
		const held = lot.date ? daysBetween(lot.date, today) : null;
		if (held !== null && held > FEES.longTermDays) longQty += take;
		else {
			const left = held === null ? null : FEES.longTermDays + 1 - held;
			if (left !== null) youngestShortDays = Math.max(youngestShortDays ?? 0, left);
		}
	}
	const shortQty = qty - longQty; // unknown dates count as short-term (the safe assumption)

	let cgt = 0;
	if (gain > 0 && qty > 0) {
		cgt = gain * ((longQty / qty) * FEES.cgtLongTerm + (shortQty / qty) * FEES.cgtShortTerm);
	}
	const net = gross - charges - cgt;
	return {
		gross,
		commission: comm,
		sebon,
		dp,
		cgt,
		net,
		profit: net - costBasis,
		longTermQty: longQty,
		shortTermQty: shortQty,
		daysToLongTerm: shortQty > 0 ? youngestShortDays : null
	};
}

/** Price at which selling everything leaves you exactly at cost. */
export function breakEvenPrice(qty: number, costBasis: number): number {
	if (qty <= 0 || costBasis <= 0) return 0;
	let lo = 0;
	let hi = (costBasis / qty) * 2 + 100;
	for (let i = 0; i < 60; i++) {
		const mid = (lo + hi) / 2;
		const s = estimateSell(qty, mid, costBasis);
		if (s.gross - s.commission - s.sebon - s.dp < costBasis) lo = mid;
		else hi = mid;
	}
	return hi;
}

export function daysBetween(isoDate: string, today: Date): number {
	const d = new Date(isoDate.slice(0, 10) + 'T00:00:00+05:45');
	return Math.floor((today.getTime() - d.getTime()) / 864e5);
}
