import { getKv } from '#lib/server/db.ts';
import type { Profile } from '#lib/server/sync.ts';

export async function load() {
	return {
		profile: (await getKv<Profile>('ms_profile')) ?? null,
		connected: Boolean(await getKv('ms_credentials'))
	};
}
