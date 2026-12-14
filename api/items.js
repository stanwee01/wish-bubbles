import { sql, ensureSchema } from '../lib/db.js';
import { currentUser, json } from '../lib/session.js';

// Each signed-in person has their own list. Devices send what they have;
// the newest change per item wins, and deletions are kept for 30 days as
// empty dated markers (id + time only) so other devices remove them too.
const num = v => (typeof v === 'number' && isFinite(v) ? Math.round(v) : 0);
const ID = /^[\w-]{1,48}$/;
function clean(it) {
  if (!it || typeof it.id !== 'string' || !ID.test(it.id)) return null;
  // a page (a named group of bubbles); bubbles with no page are on the main page
  if (it.kind === 'page') return typeof it.name === 'string' && it.name.trim()
    ? { id: it.id, kind: 'page', name: it.name.trim().slice(0, 40), at: num(it.at), u: num(it.u) || num(it.at) } : null;
  if (typeof it.text !== 'string') return null;
  const out = { id: it.id, text: it.text.slice(0, 140), cat: String(it.cat || 'other').slice(0, 20), star: !!it.star, done: !!it.done, at: num(it.at), u: num(it.u) || num(it.at) };
  if (typeof it.emo === 'string' && it.emo) out.emo = it.emo.slice(0, 16);
  if (typeof it.page === 'string' && ID.test(it.page)) out.page = it.page;
  return out;
}

// Apps from before pages (v < 2) aren't sent page rows, which they would show as empty bubbles.
async function listFor(userId, v = 1) {
  const rows = await sql`SELECT id, data, deleted, u FROM wb_items WHERE user_id = ${userId}`;
  const items = [], tombs = {};
  for (const r of rows) {
    if (r.deleted) tombs[r.id] = Number(r.u);
    else if (r.data && (r.data.kind !== 'page' || v >= 2)) items.push({ ...r.data, u: Number(r.u) });
  }
  return { items, tombs, at: Date.now() };
}

export async function GET(request) {
  try {
    const u = await currentUser(request);
    if (!u) return json({ error: 'signed out' }, 401);
    return json(await listFor(u.id, Number(new URL(request.url).searchParams.get('v')) || 1));
  } catch (e) { console.error(e); return json({ error: 'storage unavailable' }, 503); }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  try {
    const u = await currentUser(request);
    if (!u) return json({ error: 'signed out' }, 401);
    const best = new Map();   // one change per item id: the newest
    for (const raw of (Array.isArray(body.items) ? body.items : []).slice(0, 3000)) {
      const it = clean(raw); if (!it) continue;
      const cur = best.get(it.id); if (!cur || it.u > cur.u) best.set(it.id, { data: JSON.stringify(it), deleted: false, u: it.u });
    }
    for (const [id, t] of Object.entries(body.tombs && typeof body.tombs === 'object' ? body.tombs : {}).slice(0, 3000)) {
      if (!/^[\w-]{1,48}$/.test(id)) continue;
      const cur = best.get(id); if (!cur || num(t) > cur.u) best.set(id, { data: null, deleted: true, u: num(t) });
    }
    const ids = [...best.keys()], datas = ids.map(k => best.get(k).data), dels = ids.map(k => best.get(k).deleted), us = ids.map(k => best.get(k).u);
    if (ids.length) {
      // newest change per item wins
      await sql`INSERT INTO wb_items (user_id, id, data, deleted, u)
        SELECT ${u.id}, x.id, x.data::jsonb, x.deleted, x.u
        FROM unnest(${ids}::text[], ${datas}::text[], ${dels}::bool[], ${us}::bigint[]) AS x(id, data, deleted, u)
        ON CONFLICT (user_id, id) DO UPDATE
          SET data = CASE WHEN EXCLUDED.deleted THEN NULL ELSE COALESCE(EXCLUDED.data, wb_items.data) END, deleted = EXCLUDED.deleted, u = EXCLUDED.u
          WHERE EXCLUDED.u > wb_items.u`;
    }
    // a deleted item keeps only its id and time (so other devices don't bring it back), never its text
    await sql`UPDATE wb_items SET data = NULL WHERE user_id = ${u.id} AND deleted AND data IS NOT NULL`;
    await sql`DELETE FROM wb_items WHERE user_id = ${u.id} AND deleted AND u < ${Date.now() - 30 * 864e5}`;
    return json(await listFor(u.id, num(body.v) || 1));
  } catch (e) { console.error(e); return json({ error: 'storage unavailable' }, 503); }
}
