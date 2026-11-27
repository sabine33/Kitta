<script lang="ts">
	import Chart from '#lib/components/Chart.svelte';
	import PlanCard from '#lib/components/PlanCard.svelte';
	import { longDate, movement, pct, qty, rs, rs2, signed, tone } from '#lib/format.ts';
	import { FEES } from '#lib/fees.ts';

	let { data } = $props();
	const h = $derived(data.h);
	const s = $derived(data.sell);
	const cgtRate = $derived(
		s.longTermQty === h.qty ? FEES.cgtLongTerm : s.shortTermQty === h.qty ? FEES.cgtShortTerm : null
	);
</script>

<svelte:head><title>{h.symbol}</title></svelte:head>

<a class="back" href="/holdings">
	<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
	Holdings
</a>

<header>
	<h1>{h.symbol}</h1>
	<p class="muted">{h.name}, {h.sector}</p>
	<p class="price">
		<strong>{rs2(h.ltp)}</strong>
		<span class={tone(h.dayPct)}>{signed(h.ltp - h.prevClose, rs2)} ({pct(h.dayPct)})</span>
	</p>
</header>
<p class="alertme"><a href="/alerts?symbol={h.symbol}">Alert me at a price</a></p>

<section class="sheet chart-sheet">
	<Chart
		points={data.points}
		wacc={h.wacc}
		breakEven={h.breakEven}
		levels={data.plan
			? [
					{ value: data.plan.stop, label: 'Stop', tone: 'down' },
					{ value: data.plan.target, label: data.plan.action === 'sell-on-bounce' ? 'Sell at' : 'Review at', tone: 'up' }
				]
			: []}
	/>
</section>

{#if data.plan}
	<section class="sheet block">
		<h2>What to do</h2>
		<PlanCard plan={data.plan} />
		<a class="link" href="/ideas/{h.symbol}">Full analysis{data.score !== null ? `, score ${data.score}/100` : ''}</a>
	</section>
{:else}
	<section class="sheet block">
		<h2>What to do</h2>
		<p class="hint muted">Kitta plans equities only. Mutual funds, debentures and stocks with no recent trades don’t get one.</p>
	</section>
{/if}

<section class="sheet block">
	<h2>Your position</h2>
	<dl class="grid">
		<div><dt>Units</dt><dd>{qty(h.qty)}</dd></div>
		<div><dt>Share of portfolio</dt><dd>{(h.weight * 100).toFixed(1)}%</dd></div>
		<div>
			<dt>WACC</dt>
			<dd>
				{h.wacc ? rs2(h.wacc) : 'Not set'}
				{#if h.waccStatus === 'estimated'}<small>estimated from purchase source</small>{/if}
			</dd>
		</div>
		<div><dt>Invested</dt><dd>{h.cost ? rs(h.cost) : '—'}</dd></div>
		<div><dt>Market value</dt><dd>{rs(h.value)}</dd></div>
		<div><dt>Break-even price</dt><dd>{h.breakEven ? rs2(h.breakEven) : '—'}</dd></div>
	</dl>
	{#if h.pnl !== null}
		<p class="result {tone(h.pnl)}">
			<span>Net return if sold now</span>
			<strong>{signed(h.pnl)} ({pct(h.pnlPct ?? 0)})</strong>
		</p>
	{:else}
		<p class="hint muted">
			MeroShare has no WACC for {h.symbol} yet. Fill in its purchase source on MeroShare, then sync again.
		</p>
	{/if}
</section>

<section class="sheet block">
	<h2>Selling all {qty(h.qty)} units today</h2>
	<table>
		<tbody>
			<tr><th>Sale value</th><td>{rs2(s.gross)}</td></tr>
			<tr><th>Broker commission</th><td>−{rs2(s.commission)}</td></tr>
			<tr><th>SEBON fee</th><td>−{rs2(s.sebon)}</td></tr>
			<tr><th>DP charge</th><td>−{rs2(s.dp)}</td></tr>
			<tr>
				{#if s.cgt > 0}
					<th>Capital gains tax{cgtRate !== null ? ` at ${+(cgtRate * 100).toFixed(2)}%` : ''}</th>
					<td>−{rs2(s.cgt)}</td>
				{:else}
					<th>Capital gains tax</th>
					<td class="muted">None, no gain</td>
				{/if}
			</tr>
			<tr class="total"><th>You receive</th><td>{rs2(s.net)}</td></tr>
		</tbody>
	</table>
	{#if s.daysToLongTerm && s.cgt > 0}
		<p class="hint">
			{s.shortTermQty === h.qty ? 'All' : qty(s.shortTermQty)} units are taxed at the short-term rate. Holding
			{s.daysToLongTerm} more days moves them to {FEES.cgtLongTerm * 100}% and saves about
			Rs {rs(s.cgt - s.cgt * (FEES.cgtLongTerm / FEES.cgtShortTerm))}.
		</p>
	{/if}
</section>

{#if data.fundamentals}
	<section class="sheet block">
		<h2>Fundamentals</h2>
		<dl class="grid three">
			<div><dt>EPS</dt><dd>{data.fundamentals.eps ?? '—'}</dd></div>
			<div><dt>P/E</dt><dd>{data.fundamentals.pe ?? '—'}</dd></div>
			<div><dt>Book value</dt><dd>{data.fundamentals.bvps ?? '—'}</dd></div>
		</dl>
		{#if data.fundamentals.period}<p class="hint muted">From the {data.fundamentals.period} report.</p>{/if}
	</section>
{/if}

{#if data.lots.length}
	<section class="sheet block">
		<h2>Purchase source</h2>
		<ul class="rows">
			{#each data.lots as l}
				<li>
					<span>
						<strong>{qty(l.qty)} units</strong>
						<span class="muted">{l.source || 'Unknown source'}</span>
					</span>
					<span class="right">
						<strong>{l.rate ? rs2(l.rate) : '—'}</strong>
						<span class="muted">{l.date ? longDate(l.date) : 'No date'}</span>
					</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if data.txs.length}
	<section class="sheet block">
		<h2>Demat history</h2>
		<ul class="rows">
			{#each data.txs as t}
				<li>
					<span>
						<strong title={t.description}>{movement(t.description, t.credit)}</strong>
						<span class="muted">{longDate(t.date)}</span>
					</span>
					<span class="right">
						<strong class={t.credit ? 'up' : 'down'}>{t.credit ? '+' + qty(t.credit) : '−' + qty(t.debit)}</strong>
						<span class="muted">Balance {qty(t.balance)}</span>
					</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-height: 40px;
		padding: 0 4px;
		font-weight: 600;
		font-size: var(--t-sm);
		color: var(--blue);
	}
	header {
		padding: 4px 8px 18px;
	}
	h1 {
		font-size: var(--t-hero);
		font-stretch: 66%;
		font-weight: 800;
		line-height: 1;
	}
	header > .muted {
		margin-top: 4px;
		font-size: var(--t-sm);
	}
	.price {
		display: flex;
		align-items: baseline;
		gap: 10px;
		margin-top: 12px;
	}
	.price strong {
		font-size: var(--t-xl);
		font-weight: 700;
	}
	.price span {
		font-weight: 600;
		font-size: var(--t-sm);
	}
	.chart-sheet {
		padding: 18px 0 14px;
		margin-bottom: 12px;
	}
	.block {
		padding: 18px var(--pad);
		margin-bottom: 12px;
	}
	h2 {
		font-size: var(--t-md);
		font-weight: 700;
		margin-bottom: 14px;
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px 16px;
		margin: 0;
	}
	.grid.three {
		grid-template-columns: repeat(3, 1fr);
	}
	dt {
		font-size: var(--t-xs);
		color: var(--slate);
	}
	dd {
		margin: 2px 0 0;
		font-weight: 650;
	}
	dd small {
		display: block;
		font-weight: 400;
		font-size: var(--t-xs);
		color: var(--slate);
	}
	.result {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		margin-top: 18px;
		padding-top: 14px;
		border-top: 1px solid var(--line);
		font-size: var(--t-sm);
	}
	.result span {
		color: var(--ink);
	}
	.result strong {
		font-size: var(--t-lg);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--t-sm);
	}
	th {
		text-align: left;
		font-weight: 400;
		color: var(--slate);
		padding: 5px 0;
	}
	td {
		text-align: right;
		padding: 5px 0;
	}
	.total th,
	.total td {
		padding-top: 12px;
		border-top: 1px solid var(--line);
		font-weight: 700;
		color: var(--ink);
		font-size: var(--t-md);
	}
	.hint {
		margin-top: 14px;
		font-size: var(--t-sm);
		max-width: 60ch;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.rows li {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 0;
		font-size: var(--t-sm);
	}
	.rows li + li {
		border-top: 1px solid var(--line);
	}
	.rows li > span {
		display: grid;
		gap: 1px;
	}
	.right {
		text-align: right;
	}
	.link {
		display: inline-flex;
		min-height: 40px;
		align-items: center;
		margin-top: 8px;
		font-size: var(--t-sm);
		font-weight: 650;
		color: var(--blue);
	}
	.alertme {
		margin: -4px 8px 12px;
		font-size: var(--t-sm);
		font-weight: 600;
	}
</style>
