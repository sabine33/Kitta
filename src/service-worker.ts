// Makes Kitta installable, caches its hashed assets, and shows push notifications.
import { self as sw } from '$app/service-worker';
import { assets, immutable } from '$app/manifest';
import { version } from '$app/env';

const CACHE = `kitta-${version}`;
// Manifest paths are relative to the base path; resolve them to absolute pathnames.
const ASSETS = [...immutable, ...assets].map((a) => new URL(a.path as string, sw.location.href).pathname);

sw.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

// Static assets from cache; everything else (pages, data) always from the network.
sw.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (event.request.method !== 'GET' || url.origin !== sw.location.origin || !ASSETS.includes(url.pathname)) return;
	event.respondWith(caches.match(event.request).then((r) => r ?? fetch(event.request)));
});

sw.addEventListener('push', (event) => {
	const msg = event.data?.json() ?? { title: 'Kitta', body: '', url: '/', tag: 'kitta' };
	event.waitUntil(
		sw.registration.showNotification(msg.title, {
			body: msg.body,
			tag: msg.tag,
			icon: '/icon-192.png',
			badge: '/icon-192.png',
			data: { url: msg.url }
		})
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = (event.notification.data?.url as string) ?? '/';
	event.waitUntil(
		sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
			for (const c of list) {
				if ('focus' in c) {
					(c as WindowClient).navigate(url);
					return (c as WindowClient).focus();
				}
			}
			return sw.clients.openWindow(url);
		})
	);
});
