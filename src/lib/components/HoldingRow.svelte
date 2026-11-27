<script lang="ts">
	import type { Holding } from '../types.ts';
	import { pct, qty, rs, rs2, signed, tone } from '../format.ts';
	import { ACTION_LABEL, type Action } from '../analysis.ts';

	let { h, metric = 'pnl', action = null }: { h: Holding; metric?: 'pnl' | 'day'; action?: string | null } = $props();
</script>

<a class="row" href="/holdings/{h.symbol}">
	<div class="id">
		<strong>{h.symbol}{#if action && action !== 'hold'}<span class="tag {action}">{ACTION_LABEL[action as Action]}</span>{/if}</strong>
		<span class="muted">{qty(h.qty)} × {rs2(h.ltp)}</span>
	</div>
	<div class="nums">
		<span class="value">{rs(h.value)}</span>
		{#if metric === 'day'}
			<span class={tone(h.dayChange)}>{signed(h.dayChange)} ({pct(h.dayPct)})</span>
		{:else if h.pnl !== null}
			<span class={tone(h.pnl)}>{signed(h.pnl)} ({pct(h.pnlPct ?? 0)})</span>
		{:else}
			<span class="muted">Cost not set</span>
		{/if}
	</div>
</a>

<style>
	.row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 14px var(--pad);
		min-height: 64px;
	}
	.row:active {
		background: var(--mist);
	}
	.id,
	.nums {
		display: grid;
		gap: 2px;
	}
	.nums {
		text-align: right;
	}
	strong {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: var(--t-md);
		font-weight: 700;
		letter-spacing: 0.01em;
	}
	.id .tag {
		min-height: 20px;
		padding: 0 7px;
		font-size: 11px;
	}
	.id > span,
	.nums span:last-child {
		font-size: var(--t-sm);
	}
	.value {
		font-weight: 600;
	}
</style>
