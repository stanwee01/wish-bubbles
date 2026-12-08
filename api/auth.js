import { get } from '@vercel/blob';
import { sql, ensureSchema } from '../lib/db.js';
import { randomBytes } from 'node:crypto';
import { hashPassword, checkPassword, startSession, clearCookie, currentUser, tokenFrom, sha, json } from '../lib/session.js';
import { sendMail, mailReady } from '../lib/mail.js';

const SITE = 'https://wish-bubbles.vercel.app';
const cleanName = v => String(v || '').trim().replace(/\s+/g, ' ').slice(0, 40);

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

    if (action === 'rename') {
      const cu = await currentUser(request);
      if (!cu) return json({ error: 'Please log in again.' }, 401);
      const name = cleanName(body.name);
      await sql`UPDATE wb_users SET name = ${name || null} WHERE id = ${cu.id}`;
      return json({ user: { email: cu.email, name } });
    }

    if (action === 'forgot') {
      // Always answers the same way, so nobody can find out which emails have accounts.
      const email = String(body.email || '').trim().toLowerCase();
      if (!EMAIL.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
      if (!mailReady) return json({ error: 'Password reset by email isn’t switched on yet. Email stanwee.parreno@gmail.com for help.' }, 503);
      const key = sha('forgot:' + email);
      const f = (await sql`SELECT n FROM wb_login_fails WHERE key = ${key} AND first_at > now() - interval '1 hour'`)[0];
      const sent = { ok: true, message: 'If that email has an account, a reset link is on its way. Check your inbox (and spam).' };
      if (f && f.n >= 3) return json(sent);
      await sql`INSERT INTO wb_login_fails (key, n, first_at) VALUES (${key}, 1, now())
                ON CONFLICT (key) DO UPDATE SET
                  n = CASE WHEN wb_login_fails.first_at > now() - interval '1 hour' THEN wb_login_fails.n + 1 ELSE 1 END,
                  first_at = CASE WHEN wb_login_fails.first_at > now() - interval '1 hour' THEN wb_login_fails.first_at ELSE now() END`;
      const u = (await sql`SELECT id, name FROM wb_users WHERE email = ${email}`)[0];
      if (u) {
        const token = randomBytes(32).toString('hex');
        await sql`DELETE FROM wb_resets WHERE user_id = ${u.id} OR expires_at < now()`;
        await sql`INSERT INTO wb_resets (token_hash, user_id, expires_at) VALUES (${sha(token)}, ${u.id}, now() + interval '1 hour')`;
        const link = `${SITE}/reset#${token}`;
        const hi = u.name ? `Hi ${u.name},` : 'Hi,';
        try {
          await sendMail({
            to: email,
            subject: 'Reset your Wish Bubbles password',
            text: `${hi}\n\nSomeone (hopefully you) asked to reset the password for your Wish Bubbles account.\n\nSet a new password here (the link works for 1 hour):\n${link}\n\nIf you didn't ask for this, you can ignore this email. Your password won't change.\n\nWish Bubbles`,
            html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#2b1d24;max-width:480px">
<p>${hi.replace(/[<>&]/g, '')}</p><p>Someone (hopefully you) asked to reset the password for your <b>Wish Bubbles</b> account.</p>
<p><a href="${link}" style="display:inline-block;background:#ff5d73;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:24px">Set a new password</a></p>
<p style="color:#7a6570;font-size:14px">This link works for 1 hour. If you didn’t ask for this, ignore this email and your password won’t change.</p></div>`,
          });
        } catch (e) { console.error('reset mail failed', e); return json({ error: 'Couldn’t send the email right now. Try again in a few minutes.' }, 503); }
      }
      return json(sent);
    }

    if (action === 'reset') {
      const token = String(body.token || '');
      const pw = String(body.password || '');
      if (!/^[a-f0-9]{64}$/.test(token)) return json({ error: 'This reset link isn’t valid. Ask for a new one.' }, 400);
      if (pw.length < 8 || pw.length > 200) return json({ error: 'Password needs at least 8 characters.' }, 400);
      const r = (await sql`DELETE FROM wb_resets WHERE token_hash = ${sha(token)} RETURNING user_id, expires_at > now() AS fresh`)[0];
      if (!r || !r.fresh) return json({ error: 'This reset link has expired or was already used. Ask for a new one.' }, 400);
      await sql`UPDATE wb_users SET pw_hash = ${await hashPassword(pw)} WHERE id = ${r.user_id}`;
      await sql`DELETE FROM wb_sessions WHERE user_id = ${r.user_id}`;   // signs out every other device
      const u = (await sql`SELECT email, name FROM wb_users WHERE id = ${r.user_id}`)[0];
      await sql`DELETE FROM wb_login_fails WHERE key = ${sha('login:' + u.email)}`;
      return json({ user: { email: u.email, name: u.name || '' } }, 200, { 'Set-Cookie': await startSession(r.user_id) });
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
      const name = cleanName(body.name);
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
