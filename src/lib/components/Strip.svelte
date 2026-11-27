<script lang="ts">
	import type { Holding } from '../types.ts';
	import { pct } from '../format.ts';

	let { holdings }: { holdings: Holding[] } = $props();

	// Strength of colour follows the size of the gain or loss, saturating at ±30%.
	const strength = (h: Holding) => (h.pnlPct === null ? 0.6 : Math.min(1, Math.abs(h.pnlPct) / 30));

	function shade(h: Holding) {
		if (h.pnlPct === null) return 'var(--faint)';
		const k = strength(h);
		const mix = Math.round(38 + k * 62);
		const base = h.pnlPct >= 0 ? 'var(--up)' : 'var(--down)';
		return `color-mix(in srgb, ${base} ${mix}%, var(--sheet))`;
	}
</script>

<div class="strip">
	{#each holdings as h (h.symbol)}
		<a
			href="/holdings/{h.symbol}"
			style="flex-grow: {h.weight}; background: {shade(h)}"
			data-strong={strength(h) > 0.45 ? '' : undefined}
			title="{h.symbol}: {(h.weight * 100).toFixed(1)}% of portfolio{h.pnlPct !== null ? `, ${pct(h.pnlPct)}` : ''}"
		>
			{#if h.weight >= h.symbol.length * 0.026}<span>{h.symbol}</span>{/if}
			<span class="sr-only">{h.symbol}, {(h.weight * 100).toFixed(1)} percent of portfolio</span>
		</a>
	{/each}
</div>

<style>
	.strip {
		display: flex;
		gap: 3px;
		height: 56px;
	}
	a {
		flex-basis: 4px;
		min-width: 4px;
		border-radius: 6px;
		display: flex;
		align-items: flex-end;
		padding: 6px 7px;
		overflow: hidden;
		transition: transform 0.15s;
	}
	a:first-child {
		border-top-left-radius: 12px;
		border-bottom-left-radius: 12px;
	}
	a:last-child {
		border-top-right-radius: 12px;
		border-bottom-right-radius: 12px;
	}
	a[data-strong] span {
		color: #fff;
	}
	@media (prefers-color-scheme: dark) {
		a[data-strong] span {
			color: var(--mist);
		}
	}
	a:active {
		transform: scaleY(0.94);
	}
	span:not(.sr-only) {
		font-size: 11px;
		font-weight: 700;
		font-stretch: 85%;
		color: var(--ink);
		letter-spacing: 0.01em;
		white-space: nowrap;
	}
</style>
