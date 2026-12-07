import { randomBytes, createHash, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { sql, ensureSchema } from './db.js';

const scrypt = promisify(_scrypt);
export const COOKIE = 'wb_s';
const DAYS = 180;

export const sha = t => createHash('sha256').update(t).digest('hex');

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function checkPassword(pw, stored) {
  const [kind, s, k] = String(stored).split('$');
  if (kind !== 'scrypt' || !s || !k) return false;
  const want = Buffer.from(k, 'base64');
  const got = await scrypt(pw, Buffer.from(s, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(got, want);
}

export async function startSession(userId) {
  const token = randomBytes(32).toString('hex');
  await sql`INSERT INTO wb_sessions (token_hash, user_id, expires_at) VALUES (${sha(token)}, ${userId}, now() + make_interval(days => ${DAYS}))`;
  return `${COOKIE}=${token}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export function tokenFrom(request) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)wb_s=([a-f0-9]{64})(?:;|$)/);
  return m ? m[1] : null;
}
export async function currentUser(request) {
  const t = tokenFrom(request);
  if (!t) return null;
  await ensureSchema();
  const rows = await sql`SELECT u.id, u.email, u.name FROM wb_sessions s JOIN wb_users u ON u.id = s.user_id
                         WHERE s.token_hash = ${sha(t)} AND s.expires_at > now()`;
  return rows[0] || null;
}

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
