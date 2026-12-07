import { get } from '@vercel/blob';
import { sql, ensureSchema } from '../lib/db.js';
import { hashPassword, checkPassword, startSession, clearCookie, currentUser, tokenFrom, sha, json } from '../lib/session.js';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const wait = ms => new Promise(r => setTimeout(r, ms));

// GET /api/auth -> who is signed in
export async function GET(request) {
  try {
    const u = await currentUser(request);
    return u ? json({ user: { email: u.email, name: u.name || '' } }) : json({ user: null });
  } catch (e) { return json({ error: 'Accounts are not available right now.' }, 503); }
}

// POST /api/auth {action: signup|login|logout, email, password}
export async function POST(request) {
  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: 'Bad request' }, 400); }
  const action = body.action;
  try {
    await ensureSchema();
    if (action === 'logout') {
      const t = tokenFrom(request);
      if (t) await sql`DELETE FROM wb_sessions WHERE token_hash = ${sha(t)}`;
      return json({ ok: true }, 200, { 'Set-Cookie': clearCookie });
    }

    if (action === 'delete') {
      // Deletes the account and everything in it. Needs the password, whether signed in or not.
      const pw = String(body.password || '');
      let email = String(body.email || '').trim().toLowerCase();
      if (!email) { const cu = await currentUser(request); if (cu) email = cu.email; }
      if (!EMAIL.test(email) || !pw) return json({ error: 'Enter your email and password.' }, 400);
      const key = sha('login:' + email);
      const f = (await sql`SELECT n FROM wb_login_fails WHERE key = ${key} AND first_at > now() - interval '15 minutes'`)[0];
      if (f && f.n >= 8) return json({ error: 'Too many tries. Wait 15 minutes and try again.' }, 429);
      const u = (await sql`SELECT id, pw_hash FROM wb_users WHERE email = ${email}`)[0];
      if (!u || !(await checkPassword(pw, u.pw_hash))) {
        await sql`INSERT INTO wb_login_fails (key, n, first_at) VALUES (${key}, 1, now())
                  ON CONFLICT (key) DO UPDATE SET n = wb_login_fails.n + 1`;
        await wait(600);
        return json({ error: 'Wrong email or password.' }, 401);
      }
      await sql`DELETE FROM wb_items WHERE user_id = ${u.id}`;
      await sql`DELETE FROM wb_sessions WHERE user_id = ${u.id}`;
      await sql`DELETE FROM wb_users WHERE id = ${u.id}`;
      return json({ ok: true, deleted: true }, 200, { 'Set-Cookie': clearCookie });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const pw = String(body.password || '');
    if (!EMAIL.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
    if (pw.length < 8 || pw.length > 200) return json({ error: 'Password needs at least 8 characters.' }, 400);

    if (action === 'signup') {
      const first = (await sql`SELECT count(*)::int AS n FROM wb_users`)[0].n === 0;
      const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const hash = await hashPassword(pw);
      const rows = await sql`INSERT INTO wb_users (email, pw_hash, name) VALUES (${email}, ${hash}, ${name || null}) ON CONFLICT (email) DO NOTHING RETURNING id`;
      if (!rows.length) return json({ error: 'That email already has an account. Log in instead.' }, 409);
      const id = rows[0].id;
      if (first) await importOldList(id);   // the very first account inherits the old shared list
      return json({ user: { email, name } }, 200, { 'Set-Cookie': await startSession(id) });
    }

    if (action === 'login') {
      const key = sha('login:' + email);
      const f = (await sql`SELECT n, first_at FROM wb_login_fails WHERE key = ${key} AND first_at > now() - interval '15 minutes'`)[0];
      if (f && f.n >= 8) return json({ error: 'Too many tries. Wait 15 minutes and try again.' }, 429);
      const u = (await sql`SELECT id, pw_hash, name FROM wb_users WHERE email = ${email}`)[0];
      if (!u || !(await checkPassword(pw, u.pw_hash))) {
        await sql`INSERT INTO wb_login_fails (key, n, first_at) VALUES (${key}, 1, now())
                  ON CONFLICT (key) DO UPDATE SET
                    n = CASE WHEN wb_login_fails.first_at > now() - interval '15 minutes' THEN wb_login_fails.n + 1 ELSE 1 END,
                    first_at = CASE WHEN wb_login_fails.first_at > now() - interval '15 minutes' THEN wb_login_fails.first_at ELSE now() END`;
        await wait(600);
        return json({ error: 'Wrong email or password.' }, 401);
      }
      await sql`DELETE FROM wb_login_fails WHERE key = ${key}`;
      return json({ user: { email, name: u.name || '' } }, 200, { 'Set-Cookie': await startSession(u.id) });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'Accounts are not available right now.' }, 503);
  }
}

async function importOldList(userId) {
  try {
    const r = await get('wish-bubbles/items.json', { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200) return;
    const doc = JSON.parse(await new Response(r.stream).text());
    for (const it of Object.values(doc.items || {})) {
      if (!it || typeof it.id !== 'string') continue;
      await sql`INSERT INTO wb_items (user_id, id, data, deleted, u) VALUES (${userId}, ${it.id}, ${JSON.stringify(it)}::jsonb, false, ${Math.round(it.u || it.at || Date.now())})
                ON CONFLICT DO NOTHING`;
    }
  } catch (e) { console.error('old list import skipped', e); }
}
