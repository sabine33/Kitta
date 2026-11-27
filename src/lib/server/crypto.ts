import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from './env.ts';

function key(purpose: string): Buffer {
	return createHash('sha256').update(`${purpose}:${env.appSecret}`).digest();
}

/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export function encrypt(plain: string): string {
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', key('enc'), iv);
	const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
	return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function decrypt(payload: string): string {
	const buf = Buffer.from(payload, 'base64');
	const d = createDecipheriv('aes-256-gcm', key('enc'), buf.subarray(0, 12));
	d.setAuthTag(buf.subarray(12, 28));
	return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
}

const SESSION_DAYS = 30;

export function makeSession(): string {
	const exp = Date.now() + SESSION_DAYS * 864e5;
	const sig = createHmac('sha256', key('session')).update(String(exp)).digest('base64url');
	return `${exp}.${sig}`;
}

export function verifySession(token: string | undefined): boolean {
	if (!token) return false;
	const [exp, sig] = token.split('.');
	if (!exp || !sig || Number(exp) < Date.now()) return false;
	const expected = createHmac('sha256', key('session')).update(exp).digest('base64url');
	const a = Buffer.from(sig);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

export function safeEqual(a: string, b: string): boolean {
	const ha = createHash('sha256').update(a).digest();
	const hb = createHash('sha256').update(b).digest();
	return timingSafeEqual(ha, hb);
}

export const SESSION_MAX_AGE = SESSION_DAYS * 86400;
