<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import HoldingRow from '#lib/components/HoldingRow.svelte';
	import ConnectPrompt from '#lib/components/ConnectPrompt.svelte';
	import { pct, rs, signed, tone } from '#lib/format.ts';

	let { data } = $props();

	const views = [
		{ key: 'all', label: 'All' },
		{ key: 'profit', label: 'In profit' },
		{ key: 'loss', label: 'In loss' }
	] as const;
	const sorts = [
		{ key: 'value', label: 'Value' },
		{ key: 'return', label: 'Return' },
		{ key: 'today', label: 'Today' }
	] as const;

	const view = $derived(page.url.searchParams.get('view') ?? 'all');
	let sort = $state<'value' | 'return' | 'today'>('value');

	const list = $derived.by(() => {
		let l = data.portfolio.holdings;
		if (view === 'profit') l = l.filter((h) => (h.pnl ?? 0) > 0);
		if (view === 'loss') l = l.filter((h) => (h.pnl ?? 0) < 0);
		const by = {
			value: (a: (typeof l)[0], b: (typeof l)[0]) => b.value - a.value,
			return: (a: (typeof l)[0], b: (typeof l)[0]) => (b.pnlPct ?? -1e9) - (a.pnlPct ?? -1e9),
			today: (a: (typeof l)[0], b: (typeof l)[0]) => b.dayPct - a.dayPct
		}[sort];
		return [...l].sort(by);
	});

	const totals = $derived({
		value: list.reduce((a, h) => a + h.value, 0),
		pnl: list.reduce((a, h) => a + (h.pnl ?? 0), 0),
		cost: list.reduce((a, h) => a + (h.cost ?? 0), 0)
	});

	function setView(key: string) {
		const u = new URL(page.url.href);
		if (key === 'all') u.searchParams.delete('view');
		else u.searchParams.set('view', key);
		goto(u.pathname + u.search, { replace: true, reset: false });
	}
</script>

<svelte:head><title>Holdings</title></svelte:head>

<header>
	<h1>Holdings</h1>
</header>

{#if !data.portfolio.holdings.length}
	<ConnectPrompt />
{:else}
	<div class="segmented" role="tablist" aria-label="Filter holdings">
		{#each views as v}
			<button role="tab" aria-selected={view === v.key} onclick={() => setView(v.key)}>{v.label}</button>
		{/each}
	</div>

	<div class="summary">
		<p><span class="muted">Value</span> <strong>Rs {rs(totals.value)}</strong></p>
		<p>
			<span class="muted">Net return</span>
			<strong class={tone(totals.pnl)}>{signed(totals.pnl)}{totals.cost ? ` (${pct((totals.pnl / totals.cost) * 100)})` : ''}</strong>
		</p>
	</div>

	<section class="sheet list">
		<div class="sort">
			<label for="sort" class="muted">Sort by</label>
			<select id="sort" bind:value={sort}>
				{#each sorts as s}<option value={s.key}>{s.label}</option>{/each}
			</select>
		</div>
		{#each list as h (h.symbol)}
			<HoldingRow {h} metric={sort === 'today' ? 'day' : 'pnl'} action={data.actions[h.symbol] ?? null} />
		{:else}
			<p class="none muted">No holdings here right now.</p>
		{/each}
	</section>
	<p class="note muted">Returns are after selling charges and capital gains tax, measured against your MeroShare WACC.</p>
{/if}

<style>
	header {
		padding: 12px 8px 16px;
	}
	h1 {
		font-size: var(--t-2xl);
		font-stretch: 72%;
		font-weight: 800;
		line-height: 1;
	}
	.segmented {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
		padding: 4px;
		background: var(--sheet);
		border-radius: 14px;
	}
	.segmented button {
		min-height: 40px;
		border: 0;
		border-radius: 10px;
		background: transparent;
		font-weight: 600;
		font-size: var(--t-sm);
		color: var(--slate);
		cursor: pointer;
	}
	.segmented button[aria-selected='true'] {
		background: var(--ink);
		color: var(--sheet);
	}
	.summary {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 8px;
		font-size: var(--t-sm);
	}
	.summary p {
		display: grid;
	}
	.summary p:last-child {
		text-align: right;
	}
	.summary strong {
		font-size: var(--t-lg);
		font-weight: 700;
	}
	.list {
		overflow: hidden;
	}
	.list :global(.row + .row) {
		border-top: 1px solid var(--line);
	}
	.sort {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		gap: 8px;
		padding: 10px var(--pad) 4px;
		font-size: var(--t-sm);
	}
	.sort select {
		border: 0;
		background: var(--mist);
		border-radius: 8px;
		padding: 6px 10px;
		font-weight: 600;
	}
	.none {
		padding: 24px var(--pad);
	}
	.note {
		margin: 14px 8px 0;
		font-size: var(--t-xs);
		max-width: 60ch;
	}
</style>
