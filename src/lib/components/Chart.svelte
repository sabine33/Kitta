<script lang="ts">
	import { rs2, longDate } from '../format.ts';

	type Level = { value: number; label: string; tone: 'up' | 'down' | 'blue' };
	let {
		points,
		wacc = null,
		breakEven = null,
		levels = [],
		zone = null
	}: {
		points: { date: string; close: number }[];
		wacc?: number | null;
		breakEven?: number | null;
		levels?: Level[];
		zone?: { low: number; high: number } | null;
	} = $props();

	const ranges = [
		{ key: '1M', days: 31 },
		{ key: '3M', days: 92 },
		{ key: '6M', days: 183 },
		{ key: '1Y', days: 366 },
		{ key: '2Y', days: 731 }
	];
	let range = $state('6M');
	let hover = $state<number | null>(null);

	const W = 340;
	const H = 180;
	const P = 8;

	const series = $derived.by(() => {
		const days = ranges.find((r) => r.key === range)!.days;
		if (!points.length) return [];
		const last = new Date(points[points.length - 1].date).getTime();
		return points.filter((p) => last - new Date(p.date).getTime() <= days * 864e5);
	});

	const scale = $derived.by(() => {
		const vals = series.map((p) => p.close);
		if (wacc) vals.push(wacc);
		for (const l of levels) vals.push(l.value);
		if (zone) vals.push(zone.low, zone.high);
		const min = Math.min(...vals);
		const max = Math.max(...vals);
		const pad = (max - min) * 0.08 || 1;
		return { min: min - pad, max: max + pad };
	});

	const x = (i: number) => P + (i / Math.max(1, series.length - 1)) * (W - 2 * P);
	const y = (v: number) => P + (1 - (v - scale.min) / (scale.max - scale.min)) * (H - 2 * P);

	const path = $derived(series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.close).toFixed(1)}`).join(''));
	const rising = $derived(series.length > 1 && series[series.length - 1].close >= (wacc ?? series[0].close));
	const shown = $derived(hover !== null ? series[hover] : series[series.length - 1]);

	function move(e: PointerEvent) {
		const el = e.currentTarget as SVGElement;
		const r = el.getBoundingClientRect();
		const rel = ((e.clientX - r.left) / r.width) * W;
		hover = Math.max(0, Math.min(series.length - 1, Math.round(((rel - P) / (W - 2 * P)) * (series.length - 1))));
	}
</script>

<div class="chart">
	{#if shown}
		<p class="readout">
			<strong>{rs2(shown.close)}</strong>
			<span class="muted">{longDate(shown.date)}</span>
		</p>
	{/if}
	{#if series.length > 1}
		<svg
			viewBox="0 0 {W} {H}"
			preserveAspectRatio="none"
			role="img"
			aria-label="Closing price, {range}"
			onpointermove={move}
			onpointerdown={move}
			onpointerleave={() => (hover = null)}
		>
			{#if zone}
				<rect x={P} width={W - 2 * P} y={y(zone.high)} height={Math.max(1, y(zone.low) - y(zone.high))} class="zone" />
			{/if}
			{#each levels as l}
				<line x1={P} x2={W - P} y1={y(l.value)} y2={y(l.value)} class="level {l.tone}" />
			{/each}
			{#if wacc}
				<line x1={P} x2={W - P} y1={y(wacc)} y2={y(wacc)} class="wacc" />
			{/if}
			<path d={path} class="line" class:down={!rising} />
			{#if hover !== null}
				<line x1={x(hover)} x2={x(hover)} y1={P} y2={H - P} class="cursor" />
				<circle cx={x(hover)} cy={y(series[hover].close)} r="4" class="dot" class:down={!rising} />
			{/if}
		</svg>
		{#if levels.length || zone}
			<ul class="keys">
				{#if zone}<li><span class="key zone-key"></span>Buy zone {rs2(zone.low)}–{rs2(zone.high)}</li>{/if}
				{#each levels as l}<li><span class="key {l.tone}"></span>{l.label} {rs2(l.value)}</li>{/each}
			</ul>
		{/if}
		{#if wacc}
			<p class="legend muted">
				<span class="swatch"></span> Your cost {rs2(wacc)}{#if breakEven}, break-even after fees {rs2(breakEven)}{/if}
			</p>
		{/if}
	{:else}
		<p class="muted empty">Price history appears after the first daily sync.</p>
	{/if}
	<div class="ranges" role="group" aria-label="Chart range">
		{#each ranges as r}
			<button type="button" aria-pressed={range === r.key} onclick={() => (range = r.key)}>{r.key}</button>
		{/each}
	</div>
</div>

<style>
	.readout {
		display: flex;
		align-items: baseline;
		gap: 10px;
		padding: 0 var(--pad);
	}
	.readout strong {
		font-size: var(--t-lg);
		font-weight: 700;
	}
	.readout span {
		font-size: var(--t-sm);
	}
	svg {
		display: block;
		width: 100%;
		height: 190px;
		margin-top: 8px;
		touch-action: pan-y;
	}
	.line {
		fill: none;
		stroke: var(--up);
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
		stroke-linejoin: round;
	}
	.line.down,
	.dot.down {
		stroke: var(--down);
	}
	.wacc {
		stroke: var(--slate);
		stroke-width: 1;
		stroke-dasharray: 4 4;
		vector-effect: non-scaling-stroke;
	}
	.zone {
		fill: var(--blue-soft);
		opacity: 0.8;
	}
	.level {
		stroke-width: 1;
		stroke-dasharray: 2 3;
		vector-effect: non-scaling-stroke;
	}
	.level.up {
		stroke: var(--up);
	}
	.level.down {
		stroke: var(--down);
	}
	.level.blue {
		stroke: var(--blue);
	}
	.keys {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		margin: 0;
		padding: 6px var(--pad) 0;
		list-style: none;
		font-size: var(--t-xs);
		color: var(--slate);
	}
	.keys li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.key {
		width: 14px;
		border-top: 1.5px dashed currentColor;
	}
	.key.up {
		color: var(--up);
	}
	.key.down {
		color: var(--down);
	}
	.key.blue {
		color: var(--blue);
	}
	.zone-key {
		height: 8px;
		border: 0;
		border-radius: 2px;
		background: var(--blue-soft);
		box-shadow: inset 0 0 0 1px var(--blue);
	}
	.cursor {
		stroke: var(--line);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	.dot {
		fill: var(--sheet);
		stroke: var(--up);
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px var(--pad) 0;
		font-size: var(--t-xs);
	}
	.swatch {
		width: 16px;
		border-top: 1.5px dashed var(--slate);
	}
	.empty {
		padding: 40px var(--pad);
		font-size: var(--t-sm);
	}
	.ranges {
		display: flex;
		gap: 4px;
		padding: 12px var(--pad) 0;
	}
	.ranges button {
		flex: 1;
		min-height: 36px;
		border: 0;
		border-radius: 10px;
		background: transparent;
		color: var(--slate);
		font-weight: 600;
		font-size: var(--t-sm);
		cursor: pointer;
	}
	.ranges button[aria-pressed='true'] {
		background: var(--mist);
		color: var(--ink);
	}
</style>
