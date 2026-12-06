import { next } from '@vercel/functions';
import { isAuthed, tokenFor, sha256, TOKEN_HASH, COOKIE, PUBLIC_PATHS } from './lib/auth.js';

export const config = { matcher: ['/:path*'] };

const YEAR = 60 * 60 * 24 * 365;

export default async function middleware(request) {
  const url = new URL(request.url);
  if (PUBLIC_PATHS.has(url.pathname)) return next();

  if (url.pathname === '/__login' && request.method === 'POST') {
    let pw = '';
    try { pw = String((await request.formData()).get('password') || ''); } catch (e) {}
    const token = pw ? await tokenFor(pw) : '';
    if (token && (await sha256(token)) === TOKEN_HASH) {
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/',
          'Set-Cookie': `${COOKIE}=${token}; Path=/; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Lax`,
          'Cache-Control': 'no-store',
        },
      });
    }
    await new Promise(r => setTimeout(r, 800)); // slow down guessing
    return loginPage(true);
  }

  if (await isAuthed(request.headers.get('cookie'))) return next({ headers: { 'x-wb-app': '1', 'Cache-Control': 'private, no-cache' } });
  if (url.pathname.startsWith('/api/')) return new Response('{"error":"signed out"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
  return loginPage(false);
}

function loginPage(wrong) {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta name="theme-color" content="#ffeadb"><title>Wish Bubbles</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest">
<style>
:root{color-scheme:light dark;--bg:light-dark(#ffeadb,#1d1420);--card:light-dark(#fff6ef,#2a1e2e);--ink:light-dark(#2b1d24,#f7ece6);--mute:light-dark(#7a6570,#b9a8b2);--line:light-dark(#f0d2bf,#3d2e42)}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif;padding:20px}
form{width:100%;max-width:340px;background:var(--card);border:1px solid var(--line);border-radius:28px;padding:28px 24px;text-align:center}
img{width:84px;height:84px;border-radius:22px;display:block;margin:0 auto 14px}
h1{font-size:24px;margin:0 0 4px}p{margin:0 0 18px;color:var(--mute);font-size:14px}
input{width:100%;height:52px;border-radius:26px;border:2px solid var(--line);background:var(--bg);color:var(--ink);padding:0 20px;font-size:17px}
input:focus{outline:none;border-color:#ff5d73}
button{width:100%;height:52px;margin-top:12px;border:0;border-radius:26px;background:#ff5d73;color:#fff;font-size:16px;font-weight:700}
.err{color:#e5484d;font-weight:600;margin:10px 0 0;font-size:14px}
</style></head><body>
<form method="post" action="/__login">
<img src="/icon-192.png" alt="">
<h1>Wish Bubbles</h1><p>Enter the password to open your list.</p>
<input type="password" name="password" autocomplete="current-password" aria-label="Password" placeholder="Password" required autofocus>
${wrong ? '<div class="err" role="alert">That password didn’t match.</div>' : ''}
<button>Open</button>
</form></body></html>`, { status: wrong ? 401 : 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
