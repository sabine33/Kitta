<script lang="ts">
	import { enhance } from '$app/forms';
	import { ago, rs, rs2 } from '#lib/format.ts';
	import { ticketLine, type Ticket } from '#lib/orders.ts';

	let { data, form } = $props();
	let copied = $state('');
	const open = $derived([...data.sells.open, ...data.buys.open]);
	const stale = $derived(data.computedAt ? Date.now() - new Date(data.computedAt).getTime() > 36 * 3600_000 : true);
	const sel = $derived(data.options.find((o) => o.id === data.selected)!);
	const placedCount = $derived(data.sells.done.length + data.buys.done.length);

	async function copy(key: string, text: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = key;
			setTimeout(() => (copied = ''), 1800);
		} catch {
			copied = '';
		}
	}
	const kindLabel: Record<Ticket['kind'], string> = {
		stop: 'Sell now',
		bounce: 'Sell on bounce',
		trim: 'Trim',
		'swing-exit': 'Swing exit',
		add: 'Add',
		idea: 'Buy idea',
		swing: 'Swing buy'
	};
	const tagOf = (t: Ticket) => (t.side === 'buy' ? 'add' : t.kind === 'stop' ? 'sell' : 'trim');
</script>

<svelte:head><title>What next · Kitta</title></svelte:head>

<header class="top">
	<h1>What next</h1>
	<p class="muted">Today’s sells and buys, best first. Enter them on TMS, or queue them as after-market orders tonight. Kitta never places orders for you.</p>
	<p class="fresh muted">Prices {ago(data.pricesAsOf)}. Analysis {ago(data.computedAt)}.</p>
	{#if stale}<p class="warn">The analysis is more than a day old. Run it again in Account before placing orders.</p>{/if}
	{#if data.riskPct > 2}<p class="warn">Your risk per trade is {data.riskPct}%, which is high. Lower it to 1–2% in Account.</p>{/if}
</header>

{#if form?.error}<p class="warn">{form.error}</p>{/if}

{#if open.length}
	<button class="btn quiet all" onclick={() => copy('all', open.map(ticketLine).join('\n'))}>
		{copied === 'all' ? 'Copied' : `Copy all ${open.length} open orders`}
	</button>
{/if}

<section class="sheet list">
	<h2>1. Sell first</h2>
	{#if !data.sells.open.length && !data.sells.done.length}
		<p class="empty muted">Nothing needs selling. Your holdings are all within their plans.</p>
	{/if}
	{#each data.sells.open as t (t.key)}
		{@render ticket(t, false)}
	{/each}
</section>

<section class="sheet list">
	<h2>2. Money to invest</h2>
	<form class="budget" method="POST" action="?/budget&plan={data.selected}" use:enhance>
		<label for="cash">Rs available to buy with</label>
		<div class="inline">
			<input id="cash" name="cash" type="number" inputmode="numeric" min="0" step="1000" value={data.budget || ''} placeholder="100000" />
			<button class="btn quiet" type="submit">Save</button>
		</div>
	</form>
	{#if !data.budget}
		<p class="empty muted">Enter how much you can spend and Kitta will show ways to use it.</p>
	{:else}
		<p class="muted small">Pick a plan. The buy orders below follow it.</p>
		<div class="options">
			{#each data.options as o (o.id)}
				<a class="opt" class:on={o.id === data.selected} href="?plan={o.id}" aria-current={o.id === data.selected ? 'true' : undefined} data-sveltekit-noscroll data-sveltekit-replacestate>
					<span class="otop">
						<strong>{o.title}</strong>
						<span class="badges">{#if o.tested}<span class="tag blue">Tested</span>{/if}{#if o.recommended}<span class="tag add">Suggested</span>{/if}</span>
					</span>
					<span class="muted">{o.blurb}</span>
					<span class="pc"><span class="up">+ {o.pros}</span><span class="down">− {o.cons}</span></span>
					<span class="nums muted">
						{#if o.buys.length}Buys {o.buys.map((b) => b.symbol).join(', ')}. Spends Rs {rs(o.spend)}, keeps Rs {rs(o.reserve)}.{:else}No new buys. Keeps all Rs {rs(o.reserve)}.{/if}
					</span>
				</a>
			{/each}
		</div>
	{/if}
</section>

{#if data.budget}
	<section class="sheet list">
		<h2>3. Buy: {sel.title.toLowerCase()}</h2>
		{#if !data.buys.open.length && !data.buys.done.length}
			<p class="empty muted">{sel.id === 'wait' ? 'No buys in this plan. Place the sells and check again after the close.' : 'No stock fits this plan today. Try another plan, or check again after the close.'}</p>
		{/if}
		{#each data.buys.open as t (t.key)}
			{@render ticket(t, true)}
		{/each}
		{#if data.selected === 'six'}
			<p class="foot muted">
				{data.slotsFree < 6 ? `${6 - data.slotsFree} of your 6 slots hold swings you’re tracking. ` : ''}These use Rs {rs(data.spend)}. Each slot is Rs {rs(data.budget / 6)}; lots of 10 units leave some of it unspent. There is no stop-loss: in past tests stops made this rule worse. Kitta alerts you when to sell, usually within 4 weeks.
			</p>
			{#if data.nextUp.length}
				<h3 class="sub">Next up for the empty slots</h3>
				<p class="muted small">Not oversold yet. Each becomes a buy if it closes at or under the price shown. Set an alert and Kitta tells you.</p>
				{#each data.nextUp as n (n.symbol)}
					<div class="nu">
						<span class="what"><a href="/ideas/{n.symbol}"><strong>{n.symbol}</strong></a> <span class="muted small">{n.sector}</span><br /><span class="small">Buy at {rs2(n.trigger)} or under. Now {rs2(n.ltp)}, {n.away.toFixed(1)}%, RSI {n.rsi.toFixed(0)}</span></span>
						<a class="link" href="/alerts?symbol={n.symbol}&dir=below&price={n.trigger}">Alert me</a>
					</div>
				{/each}
			{/if}
		{/if}
		{#if data.buys.open.length && data.selected !== 'six'}
			<p class="foot muted">
				These use Rs {rs(data.spend)} and risk about Rs {rs(data.risk)} if every stop is hit ({data.riskPct}% per trade).
				{#if data.mood && data.mood.sizeFactor < 1}Sizes are cut to {Math.round(data.mood.sizeFactor * 100)}% because the market is {data.mood.level}.{/if}
			</p>
		{/if}
		{#if data.crowdedSkipped.length && data.selected !== 'six'}
			<p class="foot muted">This plan ranks these lower because you already hold 30% or more of your portfolio in their sector: {data.crowdedSkipped.join(', ')}.</p>
		{/if}
	</section>
{/if}

{#if placedCount}
	<section class="sheet list">
		<h2>Placed on TMS</h2>
		<p class="muted small">Holdings update after your next MeroShare sync, a few days after a buy fills.</p>
		{#each [...data.sells.done, ...data.buys.done] as t (t.key)}
			<div class="done">
				<span><span class="tag {t.side === 'buy' ? 'add' : 'trim'}">{t.side === 'buy' ? 'Buy' : 'Sell'}</span> <strong>{t.symbol}</strong> {data.placed[t.key].qty} @ {rs2(data.placed[t.key].limit)}</span>
				<form method="POST" action="?/undo&plan={data.selected}" use:enhance>
					<input type="hidden" name="key" value={t.key} />
					<button class="link" type="submit">Undo</button>
				</form>
			</div>
		{/each}
	</section>
{/if}

{#snippet ticket(t: Ticket, buy: boolean)}
	<article class="ticket">
		<div class="head">
			<span class="tag {tagOf(t)}">{kindLabel[t.kind]}</span>
			{#if t.timing === 'wait'}<span class="tag blue">Resting order</span>{/if}
		</div>
		<p class="line"><strong>{t.symbol}</strong> <span>{t.qty} units at {rs2(t.limit)}</span></p>
		<p class="muted why">{t.why}</p>
		<dl>
			<div><dt>{buy ? 'You pay' : 'You receive, before charges'}</dt><dd>Rs {rs(t.amount)}</dd></div>
			{#if t.stop}<div><dt>Exit if it falls to</dt><dd>{rs2(t.stop)}</dd></div>{/if}
			{#if t.target}<div><dt>Take profit near</dt><dd>{rs2(t.target)}</dd></div>{/if}
			{#if t.risk}<div><dt>Loss if stopped</dt><dd>Rs {rs(t.risk)}</dd></div>{/if}
		</dl>
		<div class="acts">
			<button class="btn quiet" onclick={() => copy(t.key, ticketLine(t))}>{copied === t.key ? 'Copied' : 'Copy order'}</button>
			<form method="POST" action="?/placed&plan={data.selected}" use:enhance>
				<input type="hidden" name="key" value={t.key} />
				<input type="hidden" name="symbol" value={t.symbol} />
				<input type="hidden" name="qty" value={t.qty} />
				<input type="hidden" name="limit" value={t.limit} />
				<input type="hidden" name="kind" value={t.kind} />
				<button class="btn" type="submit">I placed it</button>
			</form>
		</div>
		{#if t.kind === 'swing'}<p class="muted small">Tapping “I placed it” also starts tracking this swing, so Kitta alerts you when to sell.</p>{/if}
	</article>
{/snippet}

<style>
	.top {
		padding: 12px 8px 12px;
	}
	h1 {
		font-size: var(--t-xl);
		font-weight: 800;
		margin-bottom: 4px;
	}
	.fresh {
		margin-top: 6px;
		font-size: var(--t-xs);
	}
	.warn {
		margin: 8px 0 0;
		padding: 10px 12px;
		border-radius: var(--r-control);
		background: var(--down-soft);
		color: var(--down);
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.all {
		width: 100%;
		margin-bottom: 12px;
	}
	.list {
		padding: 16px 16px 8px;
		margin-bottom: 12px;
	}
	h2 {
		font-size: var(--t-lg);
		margin-bottom: 8px;
	}
	.empty {
		padding: 4px 0 12px;
	}
	.small {
		font-size: var(--t-sm);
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
	.acts {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.acts form,
	.acts .btn {
		width: 100%;
	}
	.budget {
		display: grid;
		gap: 6px;
		margin-bottom: 12px;
	}
	.budget label {
		font-size: var(--t-sm);
		color: var(--slate);
	}
	.inline {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 8px;
	}
	input[type='number'] {
		min-height: 48px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: var(--r-control);
		background: var(--sheet);
		color: var(--ink);
		font-size: var(--t-md);
	}
	.options {
		display: grid;
		gap: 10px;
		margin: 10px 0 8px;
	}
	.opt {
		display: grid;
		gap: 6px;
		padding: 12px 14px;
		border: 1.5px solid var(--line);
		border-radius: var(--r-control);
		color: var(--ink);
		text-decoration: none;
		font-size: var(--t-sm);
	}
	.opt.on {
		border-color: var(--blue);
		background: var(--blue-soft);
	}
	.otop {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		font-size: var(--t-md);
	}
	.pc {
		display: grid;
		gap: 2px;
	}
	.pc .up {
		color: var(--up);
	}
	.pc .down {
		color: var(--down);
	}
	.nums {
		font-size: var(--t-xs);
	}
	.badges {
		display: flex;
		gap: 4px;
	}
	.sub {
		font-size: var(--t-md);
		margin: 12px 0 2px;
	}
	.nu {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
	}
	.nu a {
		color: inherit;
	}
	.nu a.link {
		color: var(--blue);
		text-decoration: none;
		display: inline-flex;
		align-items: center;
	}
	.foot {
		padding: 4px 0 12px;
		font-size: var(--t-sm);
	}
	.done {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
		font-size: var(--t-sm);
	}
	.link {
		border: 0;
		background: none;
		color: var(--blue);
		font-weight: 600;
		font-size: var(--t-sm);
		min-height: 44px;
		padding: 0 8px;
		cursor: pointer;
	}
</style>
