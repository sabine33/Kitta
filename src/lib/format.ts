// Nepali grouping: 12,34,567.89
const npr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const npr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export const rs = (n: number) => npr.format(Math.round(n));
export const rs2 = (n: number) => npr2.format(n);
export const qty = (n: number) => qtyFmt.format(n);
export const signed = (n: number, f = rs) => (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n));
export const pct = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2) + '%';
export const tone = (n: number | null | undefined) => (!n ? 'flat' : n > 0 ? 'up' : 'down');

/** Short form for tight spots: 12.4L, 1.2Cr. */
export function compact(n: number): string {
	const a = Math.abs(n);
	const s = n < 0 ? '−' : '';
	if (a >= 1e7) return s + (a / 1e7).toFixed(2) + ' Cr';
	if (a >= 1e5) return s + (a / 1e5).toFixed(2) + ' L';
	return s + rs(a);
}

export function ago(iso: string | null): string {
	if (!iso) return 'never';
	const t = new Date(iso.length <= 19 && !iso.endsWith('Z') ? iso + '+05:45' : iso).getTime();
	const m = Math.round((Date.now() - t) / 60000);
	if (m < 1) return 'just now';
	if (m < 60) return `${m} min ago`;
	const h = Math.round(m / 60);
	if (h < 24) return `${h} h ago`;
	const d = Math.round(h / 24);
	return `${d} day${d > 1 ? 's' : ''} ago`;
}

export function longDate(iso: string): string {
	return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** MeroShare descriptions are codes ("ON-CR TD:1234 TX:..."). Name the movement plainly. */
export function movement(description: string, credit: number): string {
	const s = description.toUpperCase();
	if (s.includes('IPO') || s.includes('INITIAL PUBLIC')) return 'IPO allotment';
	if (s.includes('BONUS')) return 'Bonus shares';
	if (s.includes('RIGHT')) return 'Right shares';
	if (s.includes('MERGE')) return s.includes(' DB ') ? 'Merger, units removed' : 'Merger';
	if (s.includes('REARRANGEMENT')) return 'Units rearranged';
	if (s.includes('FPO')) return 'FPO allotment';
	if (s.includes('DEMAT')) return 'Dematerialised';
	if (s.includes('ON-CR')) return 'Bought';
	if (s.includes('ON-DR')) return 'Sold';
	return credit ? 'Credited' : 'Debited';
}
