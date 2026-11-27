<script lang="ts">
	import { ACTION_LABEL, type HoldingPlan } from '../analysis.ts';
	import { rs, rs2, signed, tone } from '../format.ts';

	let { plan }: { plan: HoldingPlan } = $props();
	const targetLabel = $derived(plan.action === 'sell-on-bounce' ? 'Sell at' : 'Review at');
</script>

<div class="plan">
	<p class="head"><span class="tag {plan.action}">{ACTION_LABEL[plan.action]}</span></p>
	<h3>{plan.headline}</h3>
	<ul class="why">
		{#each plan.reasons as r}<li>{r}</li>{/each}
	</ul>
	<dl>
		{#if plan.action === 'add' && plan.price && plan.priceHigh}
			<div><dt>Limit order</dt><dd>{rs2(plan.price)}–{rs2(plan.priceHigh)}</dd></div>
			{#if plan.newWacc}<div><dt>WACC after adding</dt><dd>{rs2(plan.newWacc)}</dd></div>{/if}
		{/if}
		<div>
			<dt>Protective stop</dt>
			<dd>{rs2(plan.stop)}</dd>
			{#if plan.netAtStop !== null}<dd class="sub {tone(plan.netAtStop)}">{signed(plan.netAtStop)} if sold there</dd>{/if}
		</div>
		<div>
			<dt>{targetLabel}</dt>
			<dd>{rs2(plan.target)}</dd>
			{#if plan.netAtTarget !== null}<dd class="sub {tone(plan.netAtTarget)}">{signed(plan.netAtTarget)} if sold there</dd>{/if}
		</div>
	</dl>
	{#if plan.taxNote}<p class="tax">{plan.taxNote}</p>{/if}
	<p class="foot muted">Amounts are net of commission, SEBON, DP charge and CGT, for all units.</p>
</div>

<style>
	.head {
		margin-bottom: 8px;
	}
	h3 {
		font-size: var(--t-lg);
		font-weight: 700;
		line-height: 1.25;
	}
	.why {
		margin: 10px 0 0;
		padding-left: 18px;
		font-size: var(--t-sm);
		color: var(--slate);
		display: grid;
		gap: 4px;
	}
	dl {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px 16px;
		margin: 16px 0 0;
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	dt {
		font-size: var(--t-xs);
		color: var(--slate);
	}
	dd {
		margin: 2px 0 0;
		font-weight: 650;
	}
	dd.sub {
		margin: 0;
		font-size: var(--t-xs);
		font-weight: 600;
	}
	.tax {
		margin-top: 14px;
		padding: 10px 12px;
		border-radius: var(--r-control);
		background: var(--blue-soft);
		color: var(--blue);
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.foot {
		margin-top: 12px;
		font-size: var(--t-xs);
	}
</style>
