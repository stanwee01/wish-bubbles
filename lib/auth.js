// One-way check value for the site password. The password itself is never stored here:
// a browser proves it knows it by holding a token derived from it (PBKDF2), and we only keep sha256(token).
export const TOKEN_HASH = 'e781851d123753077294e42faa78692f1df6cf1ce1f054cbefe6fea5feac864f';
export const SALT = 'wish-bubbles-session-v1';
export const ITERATIONS = 100000;
export const COOKIE = 'wb';
export const PUBLIC_PATHS = new Set(['/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/sw.js', '/robots.txt']);

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}
export async function tokenFor(password) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations: ITERATIONS }, key, 256));
}
export function cookieToken(cookieHeader) {
  const m = (cookieHeader || '').match(/(?:^|;\s*)wb=([a-f0-9]{64})(?:;|$)/);
  return m ? m[1] : null;
}
export async function isAuthed(cookieHeader) {
  const t = cookieToken(cookieHeader);
  return !!t && (await sha256(t)) === TOKEN_HASH;
}
