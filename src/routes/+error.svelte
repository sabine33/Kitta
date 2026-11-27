<script lang="ts">
	import { page } from '$app/state';
</script>

<main>
	<h1>{page.status === 404 ? 'Not found' : 'Something broke'}</h1>
	<p class="muted">{page.error?.message}</p>
	<a class="btn quiet" href="/">Back to overview</a>
</main>

<style>
	main {
		max-width: 420px;
		margin: 0 auto;
		padding: 20vh 20px;
		display: grid;
		gap: 14px;
		justify-items: start;
	}
	h1 {
		font-size: var(--t-2xl);
		font-stretch: 72%;
		font-weight: 800;
	}
</style>
