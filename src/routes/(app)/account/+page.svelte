<script lang="ts">
	import { enhance } from '$app/forms';
	import { ago } from '#lib/format.ts';
	import PushToggle from '#lib/components/PushToggle.svelte';

	let { data, form } = $props();
	let busy = $state<string | null>(null);

	const submit = (name: string) => () => {
		busy = name;
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			busy = null;
		};
	};

	const kinds: Record<string, string> = { meroshare: 'MeroShare', quotes: 'Prices', daily: 'Daily update', signals: 'Analysis', history: 'Price history' };
</script>

<svelte:head><title>Account</title></svelte:head>

<header><h1>Account</h1></header>

{#if form?.error}<p class="banner bad" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="banner good" role="status">{form.done}</p>{/if}

{#if data.connected && data.profile}
	<section class="sheet block">
		<h2>MeroShare</h2>
		<p class="who"><strong>{data.profile.name}</strong></p>
		<p class="muted small">{data.profile.dpName}, demat {data.profile.demat}</p>
		<p class="muted small">Last synced {ago(data.lastSync)}. Syncs again every evening after 3:45 PM.</p>
		<div class="actions">
			<form method="POST" action="?/sync" use:enhance={submit('sync')}>
				<button class="btn" disabled={!!busy}>{busy === 'sync' ? 'Syncing…' : 'Sync now'}</button>
			</form>
			<form method="POST" action="?/prices" use:enhance={submit('prices')}>
				<button class="btn quiet" disabled={!!busy}>{busy === 'prices' ? 'Refreshing…' : 'Refresh prices'}</button>
			</form>
		</div>
	</section>
{:else}
	<section class="sheet block">
		<h2>Connect MeroShare</h2>
		<p class="muted small">
			Use the same details as meroshare.cdsc.com.np. Your password is encrypted with your APP_SECRET and stored in your
			own Turso database. It's only used to read your portfolio; Kitta never applies, transfers or changes anything.
		</p>
		<form class="connect" method="POST" action="?/connect" use:enhance={submit('connect')}>
			<div class="field">
				<label for="dp">Depository participant</label>
				<select id="dp" name="capitalId" required>
					<option value="">Choose your DP</option>
					{#each data.capitals as c}<option value={c.id}>{c.name} ({c.code})</option>{/each}
				</select>
			</div>
			<div class="field">
				<label for="u">Username</label>
				<input id="u" name="username" inputmode="numeric" autocomplete="username" required />
			</div>
			<div class="field">
				<label for="p">Password</label>
				<input id="p" name="password" type="password" autocomplete="current-password" required />
			</div>
			<button class="btn" disabled={!!busy}>{busy === 'connect' ? 'Connecting and syncing…' : 'Connect and sync'}</button>
			{#if busy === 'connect'}<p class="muted small">First sync takes up to a minute.</p>{/if}
		</form>
	</section>
{/if}

<section class="sheet block">
	<h2>Notifications</h2>
	<p class="muted small">Buy points for strong ideas and watched stocks, sell points for your holdings, and swing signals. {data.devices === 1 ? '1 device' : `${data.devices} devices`} subscribed.</p>
	<div class="push-wrap"><PushToggle /></div>
	{#if data.devices || data.settings.ntfyTopic}
		<form method="POST" action="?/testAlert" use:enhance={submit('test')}>
			<button class="btn quiet" disabled={!!busy}>{busy === 'test' ? 'Sending…' : 'Send a test notification'}</button>
		</form>
	{/if}
</section>

<section class="sheet block">
	<h2>Trading rules</h2>
	<p class="muted small">Kitta sizes every buy idea and sets stops from these.</p>
	<form class="connect" method="POST" action="?/settings" use:enhance={submit('settings')}>
		<div class="two">
			<div class="field">
				<label for="risk">Risk per trade, %</label>
				<input id="risk" name="riskPct" type="number" inputmode="decimal" min="0.25" max="3" step="0.25" value={data.settings.riskPct} />
				<small class:warn={data.settings.riskPct > 2}>{data.settings.riskPct > 2 ? `${data.settings.riskPct}% is high. A few losing trades in a row would hurt. Try 1–2%.` : 'Loss if a stop is hit, as a share of capital'}</small>
			</div>
			<div class="field">
				<label for="max">Max in one stock, %</label>
				<input id="max" name="maxPositionPct" type="number" inputmode="decimal" min="5" max="50" step="1" value={data.settings.maxPositionPct} />
				<small>Caps any single position</small>
			</div>
			<div class="field">
				<label for="stop">Protective stop, %</label>
				<input id="stop" name="stopPct" type="number" inputmode="decimal" min="5" max="20" step="1" value={data.settings.stopPct} />
				<small>Widened for volatile stocks</small>
			</div>
			<div class="field">
				<label for="cash">Cash to invest, Rs</label>
				<input id="cash" name="cash" type="number" inputmode="numeric" min="0" step="1000" value={data.settings.cash || ''} placeholder="0" />
				<small>Added to capital; caps buy sizes</small>
			</div>
		</div>
		<div class="field">
			<label for="ntfy">ntfy topic (optional)</label>
			<input id="ntfy" name="ntfyTopic" autocomplete="off" spellcheck="false" placeholder="e.g. kitta-sabin-7f3k" value={data.settings.ntfyTopic} />
			<small>A second channel if you prefer the ntfy app: subscribe to a hard-to-guess topic there and enter it here.</small>
		</div>
		<div class="actions">
			<button class="btn" disabled={!!busy}>{busy === 'settings' ? 'Saving…' : 'Save rules'}</button>
		</div>
	</form>
	<form method="POST" action="?/analyse" use:enhance={submit('analyse')} class="analyse">
		<button class="btn quiet" disabled={!!busy}>{busy === 'analyse' ? 'Analysing all stocks…' : 'Re-run analysis now'}</button>
		<p class="muted small">Runs every evening on its own. Re-run after changing the stop.</p>
	</form>
</section>

{#if data.log.length}
	<section class="sheet block">
		<h2>Recent updates</h2>
		<ul class="log">
			{#each data.log as l}
				<li>
					<span class="state" class:ok={l.ok} aria-label={l.ok ? 'Succeeded' : 'Failed'}></span>
					<span><strong>{kinds[l.kind] ?? l.kind}</strong> <span class="muted">{l.message}</span></span>
					<time class="muted">{ago(l.at.replace(' ', 'T') + 'Z')}</time>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="sheet block quiet-actions">
	{#if data.connected}
		<form method="POST" action="?/disconnect" use:enhance={submit('disconnect')}>
			<button class="btn danger" disabled={!!busy}>Disconnect MeroShare</button>
		</form>
	{/if}
	<p class="muted small"><a href="/activity">Demat history</a></p>
	<form method="POST" action="?/signout">
		<button class="btn quiet">Sign out</button>
	</form>
</section>

<style>
	.push-wrap {
		margin: 14px 0;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px 12px;
	}
	.analyse {
		display: grid;
		gap: 6px;
		margin-top: 18px;
		padding-top: 18px;
		border-top: 1px solid var(--line);
		justify-items: start;
	}
	header {
		padding: 12px 8px 16px;
	}
	h1 {
		font-size: var(--t-2xl);
		font-stretch: 72%;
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
		margin-bottom: 10px;
	}
	.who {
		font-size: var(--t-lg);
	}
	.small {
		font-size: var(--t-sm);
		margin-top: 4px;
		max-width: 60ch;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
	.connect {
		display: grid;
		gap: 14px;
		margin-top: 16px;
	}
	.banner {
		margin: 0 0 12px;
		padding: 12px 16px;
		border-radius: 14px;
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.bad {
		background: var(--down-soft);
		color: var(--down);
	}
	.good {
		background: var(--up-soft);
		color: var(--up);
	}
	.log {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.log li {
		display: grid;
		grid-template-columns: 8px 1fr auto;
		gap: 10px;
		align-items: baseline;
		padding: 8px 0;
		font-size: var(--t-sm);
	}
	.log li + li {
		border-top: 1px solid var(--line);
	}
	.state {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--down);
	}
	.state.ok {
		background: var(--up);
	}
	time {
		font-size: var(--t-xs);
		white-space: nowrap;
	}
	.quiet-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	small.warn {
		color: var(--down);
		font-weight: 600;
	}
</style>
