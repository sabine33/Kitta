<script lang="ts">
	import Strip from '#lib/components/Strip.svelte';
	import HoldingRow from '#lib/components/HoldingRow.svelte';
	import ConnectPrompt from '#lib/components/ConnectPrompt.svelte';
	import { ago, pct, rs, rs2, signed, tone } from '#lib/format.ts';
	import { ACTION_LABEL } from '#lib/analysis.ts';

	let { data } = $props();
	const p = $derived(data.portfolio);
	const ranked = $derived(p.holdings.filter((h) => h.pnl !== null).sort((a, b) => (b.pnlPct ?? 0) - (a.pnlPct ?? 0)));
	const gainers = $derived(ranked.filter((h) => (h.pnl ?? 0) > 0).slice(0, 3));
	const losers = $derived(ranked.filter((h) => (h.pnl ?? 0) < 0).reverse().slice(0, 3));
	const movers = $derived([...p.holdings].sort((a, b) => Math.abs(b.dayChange) - Math.abs(a.dayChange)).slice(0, 3));
</script>

<svelte:head><title>Kitta</title></svelte:head>

{#if !p.holdings.length}
	<header class="top">
		<p class="muted">{data.profile?.name ?? 'Welcome'}</p>
	</header>
	{#if data.connected}
		<section class="sheet pad">
			<h2>Nothing to show yet</h2>
			<p class="muted">Your MeroShare account has no holdings, or the first sync hasn’t finished. Run a sync from Account.</p>
			<a class="btn quiet" href="/account">Go to Account</a>
		</section>
	{:else}
		<ConnectPrompt />
	{/if}
{:else}
	<header class="top">
		<p class="muted">{data.profile?.name ?? 'Portfolio'}</p>
	</header>

	<section class="hero">
		<h1 aria-label="Portfolio value Rs {rs(p.value)}"><span class="cur">Rs</span>{rs(p.value)}</h1>
		<div class="lines">
			<p>
				<span class="muted">Today</span>
				<span class={tone(p.dayChange)}>{signed(p.dayChange)} ({pct(p.dayPct)})</span>
			</p>
			<p>
				<span class="muted">If you sold everything</span>
				<span class={tone(p.pnl)}>{signed(p.pnl)} ({pct(p.pnlPct)})</span>
			</p>
		</div>
	</section>

	<section class="strip-wrap" aria-label="Allocation">
		<Strip holdings={p.holdings} />
		<p class="counts">
			<a href="/holdings?view=profit"><span class="dot up-bg"></span>{p.inProfit} in profit</a>
			<a href="/holdings?view=loss"><span class="dot down-bg"></span>{p.inLoss} in loss</a>
			{#if p.missingCost}<a href="/holdings"><span class="dot faint-bg"></span>{p.missingCost} without cost</a>{/if}
		</p>
	</section>

	{#if data.todo.length || data.zone.length || data.swings.length}
		<section class="sheet list todo">
			<h2>Do today</h2>
			{#each data.swings as s (s.symbol)}
				<a class="row" href="/ideas/{s.symbol}">
					<span class="tag sell">Swing exit</span>
					<span class="what"><strong>{s.symbol}</strong><span class="muted">{s.exit === 'rsi' ? 'Rebound done. Sell near tomorrow’s close' : '60 sessions up. Exit per the rule'}</span></span>
				</a>
			{/each}
			{#each data.todo as t (t.symbol)}
				<a class="row" href="/holdings/{t.symbol}">
					<span class="tag {t.action}">{ACTION_LABEL[t.action]}</span>
					<span class="what"><strong>{t.symbol}</strong><span class="muted">{t.headline}</span></span>
				</a>
			{/each}
			{#each data.zone as z (z.symbol)}
				<a class="row" href="/ideas/{z.symbol}">
					<span class="tag {z.zone === 'in' ? 'in' : 'blue'}">{z.zone === 'in' ? 'Buy zone' : 'Watching'}</span>
					<span class="what"><strong>{z.symbol}</strong><span class="muted">Limit {rs2(z.low)}–{rs2(z.high)}, score {z.score}</span></span>
				</a>
			{/each}
			<a class="more" href="/next">What next: orders to place</a>
			<a class="more" href="/ideas">See all buy ideas</a>
		</section>
	{/if}

	<section class="sheet list">
		<h2>Moved most today</h2>
		{#each movers as h (h.symbol)}<HoldingRow {h} metric="day" />{/each}
	</section>

	{#if gainers.length}
		<section class="sheet list">
			<h2>Best returns</h2>
			{#each gainers as h (h.symbol)}<HoldingRow {h} />{/each}
		</section>
	{/if}

	{#if losers.length}
		<section class="sheet list">
			<h2>Furthest under cost</h2>
			{#each losers as h (h.symbol)}<HoldingRow {h} />{/each}
		</section>
	{/if}

	<dl class="facts">
		<div><dt>Invested</dt><dd>Rs {rs(p.cost)}</dd></div>
		<div><dt>Take-home if sold</dt><dd>Rs {rs(p.netValue)}</dd></div>
		<div><dt>Holdings</dt><dd>{p.holdings.length}</dd></div>
	</dl>

	<p class="status muted">
		Prices {ago(p.pricesAsOf)}. MeroShare synced {ago(p.lastSync)}.
	</p>
{/if}

<style>
	.top {
		padding: 12px 8px 0;
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.hero {
		padding: 4px 8px 20px;
	}
	h1 {
		display: flex;
		align-items: baseline;
		gap: 6px;
		font-size: clamp(3rem, 15vw, 4.5rem);
		font-stretch: 68%;
		font-weight: 800;
		line-height: 0.95;
		letter-spacing: -0.015em;
	}
	.cur {
		font-size: 0.36em;
		font-stretch: 100%;
		font-weight: 600;
		color: var(--slate);
		letter-spacing: 0;
	}
	.lines {
		margin-top: 14px;
		display: grid;
		gap: 4px;
		font-size: var(--t-sm);
	}
	.lines p {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		max-width: 360px;
	}
	.lines span:last-child {
		font-weight: 650;
	}
	.strip-wrap {
		padding: 0 4px 20px;
	}
	.counts {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
		margin-top: 10px;
		padding: 0 4px;
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.counts a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 2px;
	}
	.up-bg {
		background: var(--up);
	}
	.down-bg {
		background: var(--down);
	}
	.faint-bg {
		background: var(--faint);
	}
	.list {
		margin-bottom: 12px;
		padding: 6px 0;
		overflow: hidden;
	}
	.list h2,
	.pad h2 {
		padding: 14px var(--pad) 4px;
		font-size: var(--t-md);
		font-weight: 700;
	}
	.list :global(.row + .row) {
		border-top: 1px solid var(--line);
	}
	.todo .row {
		display: grid;
		grid-template-columns: 104px 1fr;
		align-items: center;
		gap: 12px;
		min-height: 60px;
		padding: 10px var(--pad);
	}
	.todo .row:active {
		background: var(--mist);
	}
	.todo .tag {
		justify-self: start;
	}
	.what {
		display: grid;
		gap: 1px;
		min-width: 0;
	}
	.what .muted {
		font-size: var(--t-sm);
	}
	.more {
		display: flex;
		align-items: center;
		min-height: 48px;
		padding: 0 var(--pad);
		border-top: 1px solid var(--line);
		font-size: var(--t-sm);
		font-weight: 650;
		color: var(--blue);
	}
	.pad {
		padding: 8px 0 20px;
		display: grid;
		gap: 10px;
	}
	.pad p,
	.pad a {
		margin: 0 var(--pad);
		justify-self: start;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
		margin: 20px 8px 0;
	}
	.facts dt {
		font-size: var(--t-xs);
		color: var(--slate);
	}
	.facts dd {
		margin: 2px 0 0;
		font-weight: 650;
		font-size: var(--t-sm);
	}
	.status {
		margin: 20px 8px 0;
		font-size: var(--t-xs);
	}
</style>
