<script lang="ts">
	import { enhance } from '$app/forms';
	let { form } = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Open Kitta</title></svelte:head>

<main>
	<div class="mark" aria-hidden="true">
		<span style="flex: 5"></span><span style="flex: 3"></span><span style="flex: 2"></span><span style="flex: 1"></span>
	</div>
	<h1>Kitta</h1>
	<p class="muted">Your NEPSE portfolio, synced from MeroShare.</p>

	<form
		method="POST"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update();
				busy = false;
			};
		}}
	>
		<div class="field">
			<label for="password">App password</label>
			<input id="password" name="password" type="password" autocomplete="current-password" required />
		</div>
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		<button class="btn" disabled={busy}>{busy ? 'Opening…' : 'Open portfolio'}</button>
	</form>
</main>

<style>
	main {
		min-height: 100dvh;
		max-width: 420px;
		margin: 0 auto;
		padding: 18vh var(--pad) 40px;
	}
	.mark {
		display: flex;
		gap: 3px;
		height: 10px;
		width: 120px;
		margin-bottom: 28px;
	}
	.mark span {
		border-radius: 3px;
		background: var(--up);
	}
	.mark span:nth-child(3) {
		background: var(--down);
	}
	.mark span:nth-child(4) {
		background: var(--faint);
	}
	h1 {
		font-size: var(--t-hero);
		font-stretch: 70%;
		font-weight: 800;
		line-height: 1;
		letter-spacing: -0.01em;
	}
	p.muted {
		margin-top: 8px;
	}
	form {
		margin-top: 40px;
		display: grid;
		gap: 16px;
	}
	.error {
		color: var(--down);
		font-size: var(--t-sm);
	}
</style>
