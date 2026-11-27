<script lang="ts">
	import { onMount } from 'svelte';

	type State = 'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on' | 'busy';
	let status = $state<State>('loading');
	let note = $state('');

	const b64 = (s: string) => {
		const p = (s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
		return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
	};

	onMount(async () => {
		const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
		const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
		if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
			status = ios && !standalone ? 'ios-install' : 'unsupported';
			return;
		}
		if (Notification.permission === 'denied') {
			status = 'denied';
			return;
		}
		const reg = await navigator.serviceWorker.ready;
		status = (await reg.pushManager.getSubscription()) ? 'on' : 'off';
	});

	async function enable() {
		status = 'busy';
		note = '';
		try {
			if ((await Notification.requestPermission()) !== 'granted') {
				status = 'denied';
				return;
			}
			const { publicKey } = await (await fetch('/api/push')).json();
			const reg = await navigator.serviceWorker.ready;
			const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
			const res = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub) });
			if (!res.ok) throw new Error('Server refused the subscription');
			status = 'on';
			note = 'Notifications are on for this device.';
		} catch (err) {
			status = 'off';
			note = `Couldn’t turn on notifications: ${(err as Error).message}`;
		}
	}

	async function disable() {
		status = 'busy';
		const reg = await navigator.serviceWorker.ready;
		const sub = await reg.pushManager.getSubscription();
		if (sub) {
			await fetch('/api/push', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
			await sub.unsubscribe();
		}
		status = 'off';
		note = 'Notifications are off for this device.';
	}
</script>

<div class="push">
	{#if status === 'loading'}
		<p class="muted">Checking this device…</p>
	{:else if status === 'ios-install'}
		<p><strong>Add Kitta to your Home Screen first.</strong> In Safari, tap Share, then Add to Home Screen. Open Kitta from the new icon and come back here.</p>
	{:else if status === 'unsupported'}
		<p class="muted">This browser can’t receive push notifications. On Android use Chrome; on iPhone install Kitta to the Home Screen (iOS 16.4 or later).</p>
	{:else if status === 'denied'}
		<p class="muted">Notifications are blocked for this site. Allow them in your browser or phone settings, then reload.</p>
	{:else if status === 'on'}
		<button type="button" class="btn quiet" onclick={disable}>Turn off on this device</button>
	{:else}
		<button type="button" class="btn" disabled={status === 'busy'} onclick={enable}>{status === 'busy' ? 'Turning on…' : 'Turn on notifications'}</button>
	{/if}
	{#if note}<p class="muted small" role="status">{note}</p>{/if}
</div>

<style>
	.push {
		display: grid;
		gap: 8px;
		justify-items: start;
		font-size: var(--t-sm);
	}
	.small {
		font-size: var(--t-xs);
	}
</style>
