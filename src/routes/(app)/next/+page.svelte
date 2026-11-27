<script lang="ts">
	import { rs, rs2 } from '#lib/format.ts';
	import { ticketLine, type Ticket } from '#lib/orders.ts';

	let { data } = $props();
	let copied = $state('');

	async function copy(key: string, text: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = key;
			setTimeout(() => (copied = ''), 1800);
		} catch {
			copied = '';
		}
	}
	const all = $derived([...data.sells, ...data.buys]);
	const kindLabel: Record<Ticket['kind'], string> = {
		stop: 'Sell now',
		bounce: 'Sell on bounce',
		trim: 'Trim',
		'swing-exit': 'Swing exit',
		add: 'Add',
		idea: 'Buy idea',
		swing: 'Swing buy'
	};
</script>

<svelte:head><title>What next · Kitta</title></svelte:head>

<header class="top">
	<h1>What next</h1>
	<p class="muted">Today's sells and buys, best first. Enter them on TMS, or queue them as after-market orders tonight. Kitta never places orders for you.</p>
	{#if data.sells.length || data.buys.length}
		<p class="sum">
			{#if data.sells.length}<strong>Sell first:</strong> {data.sells.filter((t) => t.timing === 'now').map((t) => t.symbol).join(', ') || 'nothing yet, only resting orders'}.{/if}
			{#if data.buys.length}<strong>Buy next:</strong> {data.buys[0].symbol}{data.buys[0].timing === 'wait' ? ', at the dip price' : ''}.{/if}
		</p>
	{/if}
</header>

{#if !all.length && !data.skipped}
	<section class="sheet pad">
		<h2>No orders today</h2>
		<p class="muted">Nothing needs selling and no buy meets the rules. Check back after the next close.</p>
	</section>
{:else}
	<button class="btn quiet all" onclick={() => copy('all', all.map(ticketLine).join('\n'))}>
		{copied === 'all' ? 'Copied' : `Copy all ${all.length} orders`}
	</button>

	{#each [{ title: 'Sell', items: data.sells }, { title: 'Buy', items: data.buys }] as g (g.title)}
		{#if g.items.length}
			<section class="sheet list">
				<h2>{g.title}</h2>
				{#each g.items as t (t.side + t.symbol)}
					<article class="ticket">
						<div class="head">
							<span class="tag {t.side === 'sell' ? (t.kind === 'stop' ? 'sell' : 'trim') : 'add'}">{kindLabel[t.kind]}</span>
							{#if t.timing === 'wait'}<span class="tag blue">Resting order</span>{/if}
						</div>
						<p class="line"><strong>{t.symbol}</strong> <span>{t.qty} units at {rs2(t.limit)}</span></p>
						<p class="muted why">{t.why}</p>
						<dl>
							<div><dt>{t.side === 'buy' ? 'You pay' : 'You receive, before charges'}</dt><dd>Rs {rs(t.amount)}</dd></div>
							{#if t.stop}<div><dt>Exit if it falls to</dt><dd>{rs2(t.stop)}</dd></div>{/if}
							{#if t.target}<div><dt>Take profit near</dt><dd>{rs2(t.target)}</dd></div>{/if}
							{#if t.risk}<div><dt>Loss if stopped</dt><dd>Rs {rs(t.risk)}</dd></div>{/if}
						</dl>
						<button class="btn quiet" onclick={() => copy(t.side + t.symbol, ticketLine(t))}>
							{copied === t.side + t.symbol ? 'Copied' : 'Copy order'}
						</button>
					</article>
				{/each}
			</section>
		{/if}
	{/each}

	{#if data.buys.length || data.skipped}
		<p class="foot muted">
			{#if data.skipped}Left out because your cash on file runs out: {data.left.join(', ')}.{/if}
			New buys use {rs(data.spend)} and risk about Rs {rs(data.risk)} in total ({data.riskPct}% per trade).
			{#if data.cash > 0}Cash on file: Rs {rs(data.cash)}.{:else}Enter your cash in Account so buys stay within it.{/if}
			{#if data.mood && data.mood.sizeFactor < 1}Sizes are cut to {Math.round(data.mood.sizeFactor * 100)}% because the market is {data.mood.level}.{/if}
		</p>
		<p class="foot muted">After you buy a swing stock, open it and tap “I bought it, track the exit” so Kitta can alert you to sell.</p>
	{/if}
{/if}

<style>
	.top {
		padding: 12px 8px 12px;
	}
	h1 {
		font-size: var(--t-xl);
		font-weight: 800;
		margin-bottom: 4px;
	}
	.sum {
		margin-top: 10px;
		padding: 12px 14px;
		border-radius: var(--r-control);
		background: var(--blue-soft);
		color: var(--blue);
		font-size: var(--t-sm);
	}
	.all {
		width: 100%;
		margin-bottom: 12px;
	}
	.list {
		padding: 16px 16px 4px;
		margin-bottom: 12px;
	}
	h2 {
		font-size: var(--t-lg);
		margin-bottom: 8px;
	}
	.ticket {
		display: grid;
		gap: 8px;
		padding: 14px 0 16px;
		border-top: 1px solid var(--line);
	}
	.head {
		display: flex;
		gap: 6px;
	}
	.line {
		font-size: var(--t-lg);
	}
	.line span {
		font-weight: 600;
	}
	.why {
		font-size: var(--t-sm);
	}
	dl {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px 16px;
		margin: 4px 0;
	}
	dt {
		font-size: var(--t-xs);
		color: var(--slate);
	}
	dd {
		margin: 2px 0 0;
		font-weight: 650;
	}
	.pad {
		padding: 20px;
	}
	.foot {
		padding: 4px 8px 12px;
		font-size: var(--t-sm);
	}
</style>
