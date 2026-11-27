<script lang="ts">
	import { enhance } from '$app/forms';
	import Chart from '#lib/components/Chart.svelte';
	import PlanCard from '#lib/components/PlanCard.svelte';
	import { KIND_LABEL } from '#lib/analysis.ts';
	import { compact, longDate, pct, rs, rs2, signed, tone } from '#lib/format.ts';

	let { data } = $props();
	const i = $derived(data.idea);
	const d = $derived(i.data);
	const st = $derived(d.setup);
	const t = $derived(data.trade);
	const off = (x: number) => pct((x / i.ltp - 1) * 100);
	const p0 = (x: number) => (x * 100).toFixed(0) + '%';
	const p1 = (x: number) => (x * 100).toFixed(1) + '%';

	const levels = $derived(
		st
			? [
					{ value: st.stop, label: 'Stop', tone: 'down' as const },
					{ value: st.target1, label: 'Sell half', tone: 'up' as const },
					{ value: st.target2, label: 'Stretched above', tone: 'blue' as const }
				]
			: data.plan
				? [
						{ value: data.plan.stop, label: 'Stop', tone: 'down' as const },
						{ value: data.plan.target, label: data.plan.action === 'sell-on-bounce' ? 'Sell at' : 'Review at', tone: 'up' as const }
					]
				: []
	);
	const parts = $derived([
		{ label: 'Value', v: d.parts.value, max: 40 },
		{ label: 'Safety', v: d.parts.safety, max: 30 },
		{ label: 'Liquidity', v: d.parts.liquidity, max: 15 },
		{ label: 'Trend', v: d.parts.trend, max: 15 }
	]);
	const capped = $derived({ risk: '', allocation: `capped at ${data.settings.maxPositionPct}% of your capital`, cash: 'capped by your available cash' });
</script>

<svelte:head><title>{i.symbol}</title></svelte:head>

<a class="back" href="/ideas">
	<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
	Ideas
</a>

<header>
	<div class="title">
		<h1>{i.symbol}</h1>
		<span class="score"><strong>{i.score}</strong><span class="muted">/100</span></span>
	</div>
	<p class="muted">{i.name}, {i.sector}</p>
	<p class="price">
		<strong>{rs2(i.ltp)}</strong>
		{#if i.pct !== null}<span class={tone(i.pct)}>{pct(i.pct)} today</span>{/if}
	</p>
	<p class="tags">
		{#if st}<span class="tag add">Buy idea</span><span class="tag">{KIND_LABEL[st.kind]}</span>
		{:else if d.blocked}<span class="tag trim">Wait</span><span class="tag">{d.blocked}</span>
		{:else}<span class="tag">No buy signal</span>{/if}
	</p>
</header>

<section class="sheet chart-sheet">
	<Chart points={data.points} wacc={data.held?.wacc ?? null} {levels} zone={st ? { low: st.entryLow, high: st.entryHigh } : null} />
</section>

{#if data.plan}
	<section class="sheet block">
		<h2>Your {data.held?.qty} units</h2>
		<PlanCard plan={data.plan} />
		<a class="link" href="/holdings/{i.symbol}">Position and sell breakdown</a>
	</section>
{/if}

{#if st && t}
	<section class="sheet block">
		<h2>The trade</h2>
		<ol class="steps">
			<li>
				<strong>Place a limit buy at {rs2(st.entryLow)}–{rs2(st.entryHigh)}</strong>
				<span class="muted">{off(st.entryLow)} to {off(st.entryHigh)} from now. Most fills happen within two weeks; if it isn’t filled by then, skip it.</span>
			</li>
			<li>
				{#if t.sizing.qty}
					<strong>Buy {t.sizing.qty} kitta, about Rs {rs(t.cost)} with charges</strong>
					<span class="muted">Risks Rs {rs(-t.netAtStop)} if the stop is hit, {data.settings.riskPct}% of your capital{t.sizing.cappedBy && t.sizing.cappedBy !== 'risk' ? `, ${capped[t.sizing.cappedBy]}` : ''}.{data.meta && data.meta.mood.sizeFactor < 1 ? ` Reduced for the ${data.meta.mood.level} market.` : ''}</span>
				{:else}
					<strong>Size: none right now</strong>
					<span class="muted">Your position limit or cash setting leaves no room. Change them in Account.</span>
				{/if}
			</li>
			<li>
				<strong>Protective stop {rs2(st.stop)}</strong>
				<span class="muted">{p0(1 - st.stop / t.mid)} under the entry. Sell if it closes below. This caps a bad outcome; it is not where you expect the price to go.</span>
			</li>
			<li>
				<strong>Sell half at {rs2(st.target1)}</strong>
				<span class="muted">{off(st.target1)} from now.{t.half ? ` ${t.half} units there net about Rs ${rs(t.netHalfAtT1)} after fees and CGT.` : ''} Then raise the stop to your entry.</span>
			</li>
			<li>
				<strong>Sell the rest above {rs2(st.target2)}</strong>
				<span class="muted">Past this the stock is stretched, the state that lagged the market afterwards. Or hold it while it stays calm.</span>
			</li>
		</ol>
		{#if st.cautions.length}
			<ul class="cautions">{#each st.cautions as c}<li>{c}</li>{/each}</ul>
		{/if}
	</section>
{/if}

{#if d.swing?.buy || data.swing}
	<section class="sheet block">
		<h2>Swing trade</h2>
		{#if data.swing}
			{@const sw = data.swing}
			<p class="swing-status">
				{#if sw.exit === 'rsi'}<span class="tag sell">Sell tomorrow</span> RSI closed at {sw.rsi.toFixed(0)}, back above 50.
				{:else if sw.exit === 'time'}<span class="tag sell">Sell tomorrow</span> {sw.sessions} sessions without a rebound; the rule says exit.
				{:else}<span class="tag">Hold</span> RSI {sw.rsi.toFixed(0)}. Sell when it closes above 50 (session {sw.sessions} of 60 max).{/if}
			</p>
			<p class="muted small-p">Bought at {rs2(sw.entryPrice)} on {longDate(sw.entryDate)}{sw.qty ? `, ${sw.qty} units` : ''}. Now {rs2(sw.ltp)} (<span class={tone(sw.ltp - sw.entryPrice)}>{pct((sw.ltp / sw.entryPrice - 1) * 100)}</span> before charges).</p>
			<form method="POST" action="?/untrack" use:enhance><button class="btn quiet">Stop tracking</button></form>
		{:else}
			<p>Oversold: RSI {d.snap.rsi.toFixed(0)}. The swing rule buys near tomorrow’s close and sells the day after RSI closes above 50, usually within 2–4 weeks.</p>
			{#if d.swing.bt.trades >= 3}
				<p class="muted small-p">On {i.symbol}: {d.swing.bt.trades} past swings, {p0(d.swing.bt.winRate)} profitable, {p1(d.swing.bt.avgReturn)} average after fees and tax.</p>
			{:else}
				<p class="muted small-p">Too few past swings on {i.symbol} to judge it alone ({d.swing.bt.trades}).</p>
			{/if}
			<form method="POST" action="?/track" use:enhance class="track">
				<div class="field"><label for="bp">Bought at</label><input id="bp" name="price" type="number" step="0.1" inputmode="decimal" value={i.ltp} required /></div>
				<div class="field"><label for="bq">Units</label><input id="bq" name="qty" type="number" inputmode="numeric" min="10" step="10" placeholder="Optional" /></div>
				<button class="btn">I bought it, track the exit</button>
			</form>
		{/if}
	</section>
{/if}

<section class="sheet block">
	<h2>Why {i.score}</h2>
	<ul class="parts">
		{#each parts as p}
			<li>
				<span>{p.label}</span>
				<span class="bar" aria-hidden="true"><span style:width="{(p.v / p.max) * 100}%"></span></span>
				<span class="num">{p.v}<span class="muted">/{p.max}</span></span>
			</li>
		{/each}
	</ul>
	{#if st}
		<ul class="why">{#each st.reasons as r}<li>{r}</li>{/each}</ul>
	{/if}
</section>

<section class="sheet block">
	<h2>Track record on {i.symbol}</h2>
	{#if d.bt.trades >= 3}
		<p class="record">
			Kitta’s dip entry, replayed on this stock: <strong>{d.bt.trades} trades</strong>, {p0(d.bt.winRate)} profitable,
			<strong class={tone(d.bt.avgReturn)}>{p1(d.bt.avgReturn)}</strong> average over 90 sessions after fees and tax.
			Buying at the close on the same days averaged <span class={tone(d.btClose.avgReturn)}>{p1(d.btClose.avgReturn)}</span>.
		</p>
	{:else}
		<p class="muted record">Not enough history on this stock to replay the rule ({d.bt.trades} trades).</p>
	{/if}
</section>

<section class="sheet block">
	<h2>Numbers</h2>
	<dl class="grid">
		<div><dt>P/E</dt><dd>{d.pe ? d.pe.toFixed(1) : '—'}{#if d.sectorPe}<small>sector {d.sectorPe.toFixed(1)}</small>{/if}</dd></div>
		<div><dt>EPS</dt><dd>{d.f?.eps ?? '—'}{#if d.f?.epsGrowth !== null && d.f?.epsGrowth !== undefined}<small class={tone(d.f.epsGrowth)}>{signed(d.f.epsGrowth * 100, (n) => n.toFixed(0))}% on last year</small>{/if}</dd></div>
		<div><dt>Price to book</dt><dd>{d.f?.bvps ? (i.ltp / d.f.bvps).toFixed(2) : '—'}</dd></div>
		<div><dt>52-week range</dt><dd>{rs(d.snap.low52)}–{rs(d.snap.high52)}</dd></div>
		<div><dt>3-month change</dt><dd class={tone(d.snap.ret3m)}>{pct(d.snap.ret3m * 100)}</dd></div>
		<div><dt>Typical daily move</dt><dd>{p1(d.snap.vol)}</dd></div>
		<div><dt>RSI (14)</dt><dd>{d.snap.rsi.toFixed(0)}</dd></div>
		<div><dt>Daily turnover</dt><dd>Rs {compact(d.snap.turnover20)}</dd></div>
	</dl>
	{#if d.f?.period}<p class="hint muted">Financials from the {d.f.period} report.</p>{/if}
	{#if d.adjustments.length}
		<p class="hint muted">Chart adjusted for bonus or right shares on {d.adjustments.map((a) => longDate(a.date)).join(', ')}.</p>
	{/if}
</section>

{#if !i.held}
	<a class="btn quiet alertlink" href="/alerts?symbol={i.symbol}">Alert me at a price</a>
	<form method="POST" action="?/watch" use:enhance class="watch">
		<button class="btn {i.watched ? 'quiet' : ''}">{i.watched ? 'Stop watching' : 'Watch for the buy zone'}</button>
		<p class="muted">{i.watched ? 'You get an alert when the price enters the buy zone.' : 'Get an alert when the price enters the buy zone. Turn on notifications in Alerts.'}</p>
	</form>
{/if}

<p class="disclaimer muted">Signals come from past prices and reported financials. They can be wrong. Not investment advice.</p>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-height: 40px;
		padding: 0 4px;
		font-weight: 600;
		font-size: var(--t-sm);
		color: var(--blue);
	}
	header {
		padding: 4px 8px 18px;
	}
	.title {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
	}
	h1 {
		font-size: var(--t-hero);
		font-stretch: 66%;
		font-weight: 800;
		line-height: 1;
	}
	.score strong {
		font-size: var(--t-2xl);
		font-stretch: 70%;
		font-weight: 800;
	}
	header > .muted {
		margin-top: 4px;
		font-size: var(--t-sm);
	}
	.price {
		display: flex;
		align-items: baseline;
		gap: 10px;
		margin-top: 12px;
	}
	.price strong {
		font-size: var(--t-xl);
		font-weight: 700;
	}
	.price span {
		font-weight: 600;
		font-size: var(--t-sm);
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 12px;
	}
	.chart-sheet {
		padding: 18px 0 14px;
		margin-bottom: 12px;
	}
	.block {
		padding: 18px var(--pad);
		margin-bottom: 12px;
	}
	h2 {
		font-size: var(--t-md);
		font-weight: 700;
		margin-bottom: 14px;
	}
	.link {
		display: inline-flex;
		min-height: 40px;
		align-items: center;
		margin-top: 8px;
		font-size: var(--t-sm);
		font-weight: 650;
		color: var(--blue);
	}
	.steps {
		margin: 0;
		padding-left: 22px;
		display: grid;
		gap: 14px;
	}
	.steps li {
		padding-left: 4px;
	}
	.steps li::marker {
		font-weight: 800;
		color: var(--blue);
	}
	.steps strong,
	.steps span {
		display: block;
	}
	.steps span {
		margin-top: 2px;
		font-size: var(--t-sm);
	}
	.cautions {
		margin: 16px 0 0;
		padding: 12px 12px 12px 30px;
		border-radius: var(--r-control);
		background: var(--down-soft);
		color: var(--down);
		font-size: var(--t-sm);
		font-weight: 600;
	}
	.parts {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 10px;
		font-size: var(--t-sm);
	}
	.parts li {
		display: grid;
		grid-template-columns: 76px 1fr 48px;
		align-items: center;
		gap: 10px;
	}
	.bar {
		height: 8px;
		border-radius: 4px;
		background: var(--mist);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--ink);
		border-radius: 4px;
	}
	.num {
		text-align: right;
		font-weight: 650;
	}
	.why {
		margin: 16px 0 0;
		padding-left: 18px;
		font-size: var(--t-sm);
		color: var(--slate);
		display: grid;
		gap: 4px;
	}
	.record {
		font-size: var(--t-sm);
		max-width: 60ch;
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px 16px;
		margin: 0;
	}
	dt {
		font-size: var(--t-xs);
		color: var(--slate);
	}
	dd {
		margin: 2px 0 0;
		font-weight: 650;
	}
	dd small {
		display: block;
		font-weight: 500;
		font-size: var(--t-xs);
	}
	dd small:not(.up):not(.down) {
		color: var(--slate);
	}
	.hint {
		margin-top: 14px;
		font-size: var(--t-xs);
	}
	.alertlink {
		width: 100%;
		margin-top: 12px;
	}
	.watch {
		display: grid;
		gap: 8px;
		margin: 8px 0 0;
		padding: 0 4px;
	}
	.watch p {
		font-size: var(--t-xs);
	}
	.swing-status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		font-size: var(--t-sm);
	}
	.small-p {
		margin: 8px 0 12px;
		font-size: var(--t-sm);
	}
	.track {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
		margin-top: 12px;
	}
	.track .btn {
		grid-column: 1 / -1;
	}
	.disclaimer {
		margin: 20px 8px 0;
		font-size: var(--t-xs);
	}
</style>
