<script lang="ts">
	import IdeaRow from '#lib/components/IdeaRow.svelte';
	import { ago, rs2 } from '#lib/format.ts';
	import { page } from '$app/state';

	let { data } = $props();
	let view = $state<'buy' | 'swing' | 'wait' | 'all'>(page.url.searchParams.get('view') === 'swing' ? 'swing' : 'buy');
	let query = $state('');
	let showAll = $state(false);

	const buy = $derived(data.rows.filter((r) => r.data.setup));
	const wait = $derived(data.rows.filter((r) => r.data.blocked));
	const swing = $derived(data.rows.filter((r) => r.data.swing));
	const list = $derived.by(() => {
		if (view === 'buy') return buy;
		if (view === 'swing') return swing;
		if (view === 'wait') return wait;
		const q = query.trim().toUpperCase();
		return q ? data.rows.filter((r) => r.symbol.includes(q) || r.name.toUpperCase().includes(q)) : data.rows;
	});
	const shown = $derived(showAll || query ? list : list.slice(0, 25));
	const m = $derived(data.meta);
	const p1 = (x: number) => (x * 100).toFixed(1) + '%';
	const moodText = { strong: 'Strong market', mixed: 'Mixed market', weak: 'Weak market' } as const;
</script>

<svelte:head><title>Ideas</title></svelte:head>

<header>
	<h1>Ideas</h1>
</header>

{#if !m}
	<section class="sheet block">
		<h2>Analysing the market</h2>
		<p class="muted">Kitta is downloading five years of prices for every listed stock. This takes under a minute on first run. Refresh shortly.</p>
	</section>
{:else}
	<section class="sheet block mood">
		<p class="mood-line"><strong>{moodText[m.mood.level]}.</strong> {Math.round(m.mood.breadth50 * 100)}% of stocks are above their 50-day average and {Math.round(m.mood.breadth200 * 100)}% above their 200-day.</p>
		{#if m.mood.sizeFactor < 1}<p class="muted small">Suggested buy sizes are cut to {Math.round(m.mood.sizeFactor * 100)}% until more of the market turns up.</p>{/if}
		<div class="breadth" aria-hidden="true"><span style:width="{m.mood.breadth50 * 100}%"></span></div>
		<details>
			<summary>How Kitta picks</summary>
			<div class="method">
				<p><strong>Which stock:</strong> profitable companies that are cheap for their sector (P/E, price to book), with growing earnings, enough daily turnover to trade, and calm prices. Fundamentals have no point-in-time history, so this part is not backtested.</p>
				<p><strong>When to buy:</strong> a limit order about one day’s average move under the last close. Replayed on {m.universe} NEPSE stocks from {m.evidence.from.slice(0, 4)} to {m.evidence.to.slice(0, 4)}, after fees and CGT, over 90 sessions: that entry averaged {p1(m.evidence.dip.avgReturn)} ({m.evidence.dip.trades} trades) against {p1(m.evidence.atClose.avgReturn)} for buying the same stocks at the close on the same days. It gets you a better price.</p>
				<p><strong>How much to trust it:</strong> picking any liquid stock at random averaged {p1(m.evidence.random.avgReturn)} over the same horizon, so the filters have <em>not</em> beaten random picking in this test. Treat ideas as a shortlist to check yourself, not a promise. Value and earnings checks can’t be backtested here, because no point-in-time financials exist.</p>
				<p><strong>What to avoid:</strong> stocks that are volatile, far above their long-term average or up a lot in three months. Those returned {p1(m.evidence.danger.avgReturn)} over the next three months against {p1(m.evidence.normal.avgReturn)} for the rest, with worse drops ({p1(m.evidence.danger.worst)} vs {p1(m.evidence.normal.worst)} in the worst 5%). This is the most consistent result.</p>
				<p><strong>Stops are insurance.</strong> They cap the rare big loss but lower the average return. Momentum, breakout and buy-the-pullback rules lost money on NEPSE in testing, so Kitta does not use them.</p>
				<p class="muted">Past results don’t guarantee future returns. This is a tool for your own decisions, not investment advice.</p>
			</div>
		</details>
	</section>

	<div class="segmented" role="tablist" aria-label="Filter ideas">
		<button role="tab" aria-selected={view === 'buy'} onclick={() => (view = 'buy')}>Buy <span>{buy.length}</span></button>
		<button role="tab" aria-selected={view === 'swing'} onclick={() => (view = 'swing')}>Swing <span>{swing.length}</span></button>
		<button role="tab" aria-selected={view === 'wait'} onclick={() => (view = 'wait')}>Wait <span>{wait.length}</span></button>
		<button role="tab" aria-selected={view === 'all'} onclick={() => (view = 'all')}>All</button>
	</div>

	{#if view === 'all'}
		<div class="field search">
			<label class="sr-only" for="q">Search stocks</label>
			<input id="q" type="search" placeholder="Search symbol or company" bind:value={query} autocomplete="off" />
		</div>
	{:else if view === 'swing'}
		<section class="sheet block swing">
			<h2>Oversold swing trades</h2>
			<p>Buy near tomorrow’s close when a liquid, profitable stock’s RSI closes under 30. Sell the day after RSI closes back above 50, or after 60 sessions. Kitta notifies you for both.</p>
			<p class="muted">Replayed on NEPSE {m.evidence.from.slice(0, 4)}–{m.evidence.to.slice(0, 4)} after fees and CGT: {m.evidence.swing.trades} trades, {(m.evidence.swing.winRate * 100).toFixed(0)}% profitable, {p1(m.evidence.swing.avgReturn)} average over about {Math.round(m.evidence.swing.days)} sessions, worst 5% {p1(m.evidence.swing.worst)}. Buying random stocks for the same time averaged {p1(m.evidence.swingBase.avgReturn)}. Most of the gain came in 2024; recent years were close to break-even.</p>
			{#if data.swings.length}
				<h3>You’re tracking</h3>
				<ul class="tracking">
					{#each data.swings as t}
						<li>
							<a href="/ideas/{t.symbol}"><strong>{t.symbol}</strong></a>
							<span class="muted">bought {rs2(t.entryPrice)}, now {rs2(t.ltp)}, RSI {t.rsi.toFixed(0)}</span>
							{#if t.exit}<span class="tag sell">Sell</span>{:else}<span class="tag">Hold</span>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{:else if view === 'wait'}
		<p class="explain muted">Good scores, but something about the price says hold off for now.</p>
	{/if}

	<section class="sheet list">
		{#each shown as i (i.symbol)}<IdeaRow {i} mode={view === 'swing' ? 'swing' : 'idea'} />{:else}<p class="empty muted">Nothing here today.</p>{/each}
	</section>
	{#if list.length > shown.length}
		<button class="btn quiet more" onclick={() => (showAll = true)}>Show all {list.length}</button>
	{/if}

	<p class="status muted">Analysed {ago(m.computedAt)} from stored prices up to {m.asOf}. Each evening only the newest days are added.</p>
{/if}

<style>
	header {
		padding: 12px 8px 16px;
	}
	h1 {
		font-size: var(--t-hero);
		font-stretch: 66%;
		font-weight: 800;
		line-height: 1;
	}
	.block {
		padding: 18px var(--pad);
		margin-bottom: 12px;
	}
	h2 {
		font-size: var(--t-md);
		font-weight: 700;
		margin-bottom: 8px;
	}
	.mood-line {
		font-size: var(--t-sm);
	}
	.small {
		margin-top: 4px;
		font-size: var(--t-xs);
	}
	.breadth {
		height: 6px;
		margin-top: 12px;
		border-radius: 3px;
		background: var(--down-soft);
		overflow: hidden;
	}
	.breadth span {
		display: block;
		height: 100%;
		background: var(--up);
	}
	details {
		margin-top: 14px;
		font-size: var(--t-sm);
	}
	summary {
		cursor: pointer;
		font-weight: 650;
		color: var(--blue);
		min-height: 32px;
		display: flex;
		align-items: center;
	}
	.method {
		display: grid;
		gap: 10px;
		margin-top: 8px;
		max-width: 64ch;
	}
	.segmented {
		display: flex;
		gap: 4px;
		padding: 4px;
		margin-bottom: 12px;
		border-radius: 14px;
		background: var(--sheet);
	}
	.segmented button {
		flex: 1;
		min-height: 40px;
		border: 0;
		border-radius: 10px;
		background: transparent;
		color: var(--slate);
		font-weight: 650;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.segmented button span {
		font-weight: 500;
	}
	.segmented button[aria-selected='true'] {
		background: var(--mist);
		color: var(--ink);
	}
	.search {
		margin-bottom: 12px;
	}
	.swing p {
		font-size: var(--t-sm);
		max-width: 64ch;
	}
	.swing p + p {
		margin-top: 8px;
	}
	.swing h3 {
		margin-top: 16px;
		font-size: var(--t-sm);
		font-weight: 700;
	}
	.tracking {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
		display: grid;
		gap: 8px;
		font-size: var(--t-sm);
	}
	.tracking li {
		display: grid;
		grid-template-columns: auto 1fr auto;
		gap: 10px;
		align-items: center;
	}
	.explain {
		margin: 0 8px 12px;
		font-size: var(--t-sm);
	}
	.list {
		padding: 6px 0;
		overflow: hidden;
	}
	.list :global(.row + .row) {
		border-top: 1px solid var(--line);
	}
	.empty {
		padding: 24px var(--pad);
		font-size: var(--t-sm);
	}
	.more {
		width: 100%;
		margin-top: 12px;
	}
	.status {
		margin: 20px 8px 0;
		font-size: var(--t-xs);
	}
</style>
