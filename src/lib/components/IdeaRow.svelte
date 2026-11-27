<script lang="ts">
	import { KIND_LABEL } from '../analysis.ts';
	import { rs2 } from '../format.ts';

	type Row = {
		symbol: string;
		name: string;
		score: number;
		kind: keyof typeof KIND_LABEL | null;
		ltp: number;
		zone: 'in' | 'above' | 'below' | null;
		watched: boolean;
		held: boolean;
		data: { setup: { entryLow: number; entryHigh: number; stop: number; target1: number } | null; blocked: string | null; swing?: boolean; rsi?: number };
	};
	let { i, mode = 'idea' }: { i: Row; mode?: 'idea' | 'swing' } = $props();
	const zoneText = { in: 'In buy zone', above: 'Above zone', below: 'Below zone' } as const;
</script>

<a class="row" href="/ideas/{i.symbol}">
	<span class="score" aria-label="Score {i.score} of 100">{i.score}</span>
	<span class="id">
		<strong>{i.symbol}{#if i.held}<span class="mark">Held</span>{/if}{#if i.watched}<span class="mark">Watching</span>{/if}</strong>
		<span class="muted name">{i.kind ? KIND_LABEL[i.kind] : (i.data.blocked ?? i.name)}</span>
	</span>
	<span class="nums">
		{#if mode === 'swing'}
			<span>{rs2(i.ltp)}</span>
			<span class="muted">RSI {i.data.rsi?.toFixed(0)}, oversold</span>
		{:else if i.data.setup}
			<span>Buy {rs2(i.data.setup.entryLow)}–{rs2(i.data.setup.entryHigh)}</span>
			<span class="muted">Now {rs2(i.ltp)}{#if i.zone === 'in'}, <span class="up">{zoneText.in.toLowerCase()}</span>{/if}</span>
		{:else}
			<span>{rs2(i.ltp)}</span>
		{/if}
	</span>
</a>

<style>
	.row {
		display: grid;
		grid-template-columns: 44px 1fr auto;
		align-items: center;
		gap: 12px;
		padding: 12px var(--pad);
		min-height: 64px;
	}
	.row:active {
		background: var(--mist);
	}
	.score {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 12px;
		background: var(--mist);
		font-size: var(--t-lg);
		font-stretch: 70%;
		font-weight: 800;
	}
	.id,
	.nums {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.id strong {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.mark {
		font-size: 10px;
		font-weight: 700;
		color: var(--blue);
	}
	.name {
		font-size: var(--t-xs);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.nums {
		text-align: right;
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.nums .muted {
		font-size: var(--t-xs);
		font-weight: 500;
	}
</style>
