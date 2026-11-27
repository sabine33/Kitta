<script lang="ts">
	import { movement, qty } from '#lib/format.ts';
	let { data } = $props();

	const months = $derived.by(() => {
		const groups: { label: string; items: typeof data.txs }[] = [];
		for (const t of data.txs) {
			const label = new Date(t.date + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
			const g = groups[groups.length - 1];
			if (g?.label === label) g.items.push(t);
			else groups.push({ label, items: [t] });
		}
		return groups;
	});

</script>

<svelte:head><title>Activity</title></svelte:head>

<header>
	<h1>Activity</h1>
	{#if data.symbol}<p class="muted">Only {data.symbol}. <a href="/activity">Show all</a></p>{/if}
</header>

{#each months as m}
	<section class="sheet">
		<h2>{m.label}</h2>
		<ul>
			{#each m.items as t}
				<li>
					<a href="/holdings/{t.symbol}" class="sym">{t.symbol}</a>
					<span class="what">
						{movement(t.description, t.credit)}
						<span class="muted">{new Date(t.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
					</span>
					<strong class={t.credit ? 'up' : 'down'}>{t.credit ? '+' + qty(t.credit) : '−' + qty(t.debit)}</strong>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<section class="sheet empty">
		<p class="muted">Demat credits and debits show up here after you connect MeroShare.</p>
		<a class="btn quiet" href="/account">Connect MeroShare</a>
	</section>
{/each}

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
	header p {
		margin-top: 8px;
		font-size: var(--t-sm);
	}
	header a {
		color: var(--blue);
		font-weight: 600;
	}
	section {
		margin-bottom: 12px;
		padding: 6px 0;
	}
	h2 {
		padding: 12px var(--pad) 4px;
		font-size: var(--t-sm);
		font-weight: 700;
		color: var(--slate);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: grid;
		grid-template-columns: 72px 1fr auto;
		align-items: center;
		gap: 12px;
		padding: 12px var(--pad);
		font-size: var(--t-sm);
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.sym {
		font-weight: 700;
		font-size: var(--t-md);
	}
	.what {
		display: grid;
	}
	.what .muted {
		font-size: var(--t-xs);
	}
	.empty {
		padding: 24px var(--pad);
		display: grid;
		gap: 14px;
		justify-items: start;
	}
</style>
