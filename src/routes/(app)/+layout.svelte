<script lang="ts">
	import { page } from '$app/state';
	let { children } = $props();

	const tabs = [
		{ href: '/', label: 'Overview', icon: 'M3 12.5 12 4l9 8.5M5.5 10.5V20h13v-9.5' },
		{ href: '/next', label: 'What next', icon: 'M5 12h14M13 6l6 6-6 6' },
		{ href: '/holdings', label: 'Holdings', icon: 'M4 6h16M4 12h16M4 18h10' },
		{ href: '/ideas', label: 'Ideas', icon: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z' },
		{ href: '/alerts', label: 'Alerts', icon: 'M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Zm4 9.5a2 2 0 0 0 4 0' },
		{ href: '/activity', label: 'Activity', icon: 'M4 17l5-5 4 4 7-8', desktopOnly: true },
		{ href: '/account', label: 'Account', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5' }
	];
	const active = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

<div class="shell">
	<div class="content">{@render children()}</div>
	<nav aria-label="Main">
		{#each tabs as t}
			<a href={t.href} class:desk={t.desktopOnly} aria-current={active(t.href) ? 'page' : undefined}>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
					<path d={t.icon} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
				<span>{t.label}</span>
			</a>
		{/each}
	</nav>
</div>

<style>
	.shell {
		max-width: 560px;
		margin: 0 auto;
		min-height: 100dvh;
	}
	.content {
		padding: 12px 12px calc(var(--nav-h) + var(--safe-b) + 24px);
	}
	nav {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 10;
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		max-width: 560px;
		margin: 0 auto;
		padding: 6px 8px calc(6px + var(--safe-b));
		background: color-mix(in srgb, var(--sheet) 88%, transparent);
		backdrop-filter: blur(14px);
		-webkit-backdrop-filter: blur(14px);
		border-top: 1px solid var(--line);
	}
	nav a {
		display: grid;
		justify-items: center;
		gap: 2px;
		padding: 6px 0;
		font-size: 11px;
		font-weight: 600;
		color: var(--faint);
	}
	nav a.desk {
		display: none;
	}
	nav a[aria-current='page'] {
		color: var(--ink);
	}
	@media (min-width: 900px) {
		nav a.desk {
			display: grid;
		}
		.shell {
			max-width: 1040px;
			display: grid;
			grid-template-columns: 200px 1fr;
			gap: 24px;
			padding: 24px;
		}
		.content {
			padding: 0;
			grid-column: 2;
			grid-row: 1;
		}
		nav {
			position: sticky;
			top: 24px;
			grid-column: 1;
			grid-row: 1;
			align-self: start;
			display: grid;
			grid-template-columns: 1fr;
			gap: 4px;
			margin: 0;
			padding: 8px;
			border: 0;
			border-radius: var(--r-sheet);
			background: var(--sheet);
		}
		nav a {
			grid-template-columns: 24px 1fr;
			justify-items: start;
			align-items: center;
			gap: 12px;
			padding: 10px 12px;
			border-radius: 12px;
			font-size: var(--t-sm);
		}
		nav a[aria-current='page'] {
			background: var(--mist);
		}
	}
</style>
