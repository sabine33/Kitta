<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import PushToggle from '#lib/components/PushToggle.svelte';
	import { ago, rs2 } from '#lib/format.ts';

	let { data, form } = $props();
	// Seeded once from the link that opened the page (e.g. “Alert me” on What next).
	let dir = $state<'above' | 'below'>(untrack(() => data.prefillDir));
	const active = $derived(data.alerts.filter((a) => !a.firedAt));
	const fired = $derived(data.alerts.filter((a) => a.firedAt));
	const away = (a: { ltp: number | null; price: number }) => (a.ltp ? ((a.price / a.ltp - 1) * 100).toFixed(1) : null);
	/** Quick targets from the current price. */
	const quick = $derived(data.prefillLtp ? [5, 10, -5, -10].map((p) => ({ p, price: Math.round(data.prefillLtp! * (1 + p / 100) * 10) / 10 })) : []);
	let price = $state(untrack(() => data.prefillPrice));
</script>

<svelte:head><title>Alerts · Kitta</title></svelte:head>

<header class="top">
	<h1>Alerts</h1>
	<p class="muted">Get a notification on your phone when a stock reaches a price you choose.</p>
</header>

<section class="sheet pad">
	<h2>Notifications</h2>
	<p class="muted small">{data.devices === 1 ? '1 device' : `${data.devices} devices`} will receive alerts.</p>
	<PushToggle />
	{#if data.devices}
		<form method="POST" action="?/test" use:enhance><button class="btn quiet" type="submit">Send a test notification</button></form>
	{/if}
	{#if form?.done === 'Test notification sent.'}<p class="ok">{form.done}</p>{/if}
</section>

<section class="sheet pad">
	<h2>New price alert</h2>
	<form method="POST" action="?/add" use:enhance={() => async ({ update, result }) => { await update({ reset: result.type === 'success' }); if (result.type === 'success') price = ''; }}>
		<div class="field">
			<label for="sym">Stock</label>
			<input id="sym" name="symbol" list="syms" autocapitalize="characters" autocomplete="off" placeholder="NABIL" required value={data.prefill} />
			<datalist id="syms">{#each data.symbols as s}<option value={s.symbol}>{s.name}</option>{/each}</datalist>
			{#if data.prefillLtp}<small>Now Rs {rs2(data.prefillLtp)}</small>{/if}
		</div>
		<div class="seg" role="radiogroup" aria-label="Direction">
			<label class:on={dir === 'above'}><input type="radio" name="dir" value="above" bind:group={dir} /> Goes above</label>
			<label class:on={dir === 'below'}><input type="radio" name="dir" value="below" bind:group={dir} /> Falls below</label>
		</div>
		<div class="field">
			<label for="price">Price, Rs</label>
			<input id="price" name="price" type="number" inputmode="decimal" step="0.1" min="0.1" required bind:value={price} />
			{#if quick.length}
				<div class="quick">
					{#each quick as q}<button type="button" class="chip" onclick={() => { price = String(q.price); dir = q.p > 0 ? 'above' : 'below'; }}>{q.p > 0 ? '+' : ''}{q.p}% · {rs2(q.price)}</button>{/each}
				</div>
			{/if}
		</div>
		<div class="field">
			<label for="note">Note (optional)</label>
			<input id="note" name="note" maxlength="80" placeholder="Buy 50 units here" />
		</div>
		{#if form?.error}<p class="err">{form.error}</p>{/if}
		<button class="btn" type="submit">Add alert</button>
	</form>
</section>

<section class="sheet list">
	<h2>Active alerts</h2>
	{#if !active.length}<p class="empty muted">No alerts yet. Add one above, or open any stock and tap “Alert me”.</p>{/if}
	{#each active as a (a.id)}
		<div class="row">
			<div class="what">
				<strong><a href="/ideas/{a.symbol}">{a.symbol}</a></strong>
				<span>{a.dir === 'above' ? 'Goes above' : 'Falls below'} {rs2(a.price)}</span>
				<span class="muted small">Now {a.ltp ? rs2(a.ltp) : 'unknown'}{away(a) ? `, ${Number(away(a)) > 0 ? '+' : ''}${away(a)}% away` : ''}{a.note ? `. ${a.note}` : ''}</span>
			</div>
			<form method="POST" action="?/remove" use:enhance><input type="hidden" name="id" value={a.id} /><button class="link" type="submit" aria-label="Delete alert for {a.symbol}">Delete</button></form>
		</div>
	{/each}
</section>

{#if fired.length}
	<section class="sheet list">
		<h2>Reached</h2>
		{#each fired as a (a.id)}
			<div class="row">
				<div class="what">
					<strong><a href="/ideas/{a.symbol}">{a.symbol}</a></strong>
					<span>{a.dir === 'above' ? 'Went above' : 'Fell below'} {rs2(a.price)}</span>
					<span class="muted small">At {a.firedPrice ? rs2(a.firedPrice) : '?'} {ago(a.firedAt ? a.firedAt.replace(' ', 'T') + 'Z' : null)}</span>
				</div>
				<div class="two">
					<form method="POST" action="?/rearm" use:enhance><input type="hidden" name="id" value={a.id} /><button class="link" type="submit">Re-arm</button></form>
					<form method="POST" action="?/remove" use:enhance><input type="hidden" name="id" value={a.id} /><button class="link" type="submit">Delete</button></form>
				</div>
			</div>
		{/each}
	</section>
{/if}

<section class="sheet list">
	<h2>Kitta also alerts you when</h2>
	<ul class="auto muted">
		<li>A holding reaches its stop, its target or its sell-on-bounce price (during market hours).</li>
		<li>A strong buy idea or a stock you watch enters its buy zone.</li>
		<li>After the close: a holding’s plan changes to Sell, Trim or Sell on bounce, and for swing buys and exits.</li>
	</ul>
</section>

<section class="sheet list">
	<h2>Recent notifications</h2>
	{#if !data.notifications.length}<p class="empty muted">Nothing sent yet.</p>{/if}
	{#each data.notifications as n}
		<a class="row note" href={n.url}>
			<div class="what">
				<strong>{n.title}</strong>
				<span class="muted small">{n.body}</span>
				<span class="muted small">{ago(n.at)}</span>
			</div>
		</a>
	{/each}
</section>

<style>
	.top {
		padding: 12px 8px;
	}
	h1 {
		font-size: var(--t-xl);
		font-weight: 800;
		margin-bottom: 4px;
	}
	.pad {
		padding: 16px;
		margin-bottom: 12px;
		display: grid;
		gap: 10px;
	}
	.list {
		padding: 16px 16px 8px;
		margin-bottom: 12px;
	}
	h2 {
		font-size: var(--t-lg);
	}
	.small {
		font-size: var(--t-sm);
	}
	.empty {
		padding: 8px 0 12px;
	}
	.field {
		display: grid;
		gap: 6px;
		margin-bottom: 12px;
	}
	.field label {
		font-size: var(--t-sm);
		color: var(--slate);
	}
	.field small {
		color: var(--slate);
	}
	input:not([type='radio']) {
		min-height: 48px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: var(--r-control);
		background: var(--sheet);
		color: var(--ink);
		font-size: var(--t-md);
	}
	.seg {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		margin-bottom: 12px;
	}
	.seg label {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 48px;
		border: 1.5px solid var(--line);
		border-radius: var(--r-control);
		font-weight: 600;
		cursor: pointer;
	}
	.seg label.on {
		border-color: var(--blue);
		background: var(--blue-soft);
		color: var(--blue);
	}
	.seg input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.quick {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.chip {
		min-height: 36px;
		padding: 0 12px;
		border: 0;
		border-radius: 999px;
		background: var(--mist);
		color: var(--ink);
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		padding: 12px 0;
		border-top: 1px solid var(--line);
		color: var(--ink);
		text-decoration: none;
	}
	.what {
		display: grid;
		gap: 2px;
	}
	.what a {
		color: inherit;
	}
	.two {
		display: flex;
	}
	.link {
		border: 0;
		background: none;
		color: var(--blue);
		font-weight: 600;
		min-height: 44px;
		padding: 0 8px;
		cursor: pointer;
	}
	.err {
		margin: 0 0 10px;
		padding: 10px 12px;
		border-radius: var(--r-control);
		background: var(--down-soft);
		color: var(--down);
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.ok {
		color: var(--up);
		font-weight: 600;
	}
	.auto {
		margin: 8px 0 8px;
		padding-left: 18px;
		display: grid;
		gap: 6px;
		font-size: var(--t-sm);
	}
</style>
