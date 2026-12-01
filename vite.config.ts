import nodeAdapter from '@sveltejs/adapter-node';
import vercelAdapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Vercel sets VERCEL=1 during its builds; everywhere else (Docker, Dokploy) builds a Node server.
const onVercel = Boolean(process.env.VERCEL);

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: onVercel ? vercelAdapter({ runtime: 'nodejs22.x', regions: ['bom1'] }) : nodeAdapter({ out: 'build' })
		})
	]
});
