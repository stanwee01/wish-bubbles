import { get, put } from '@vercel/blob';
import { isAuthed } from '../lib/auth.js';

// One JSON document holds the whole list. Each device sends what it has;
// the newest change per item wins (deletions are kept as dated "tombs").
const PATH = 'wish-bubbles/items.json';
const TOMB_DAYS = 90;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function load() {
  let r;
  try { r = await get(PATH, { access: 'private', useCache: false }); }
  catch (e) { if (e && /NotFound/i.test(e.name || e.constructor?.name || '')) return { items: {}, tombs: {} }; throw e; }
  if (!r || r.statusCode === 404) return { items: {}, tombs: {} };
  if (r.statusCode !== 200) throw new Error('blob read ' + r.statusCode);
  const doc = JSON.parse(await new Response(r.stream).text());
  return { items: doc.items || {}, tombs: doc.tombs || {} };
}

const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
function clean(it) {
  if (!it || typeof it.id !== 'string' || !/^[\w-]{1,48}$/.test(it.id) || typeof it.text !== 'string') return null;
  const out = { id: it.id, text: it.text.slice(0, 140), cat: String(it.cat || 'other').slice(0, 20), star: !!it.star, done: !!it.done, at: num(it.at), u: num(it.u) || num(it.at) };
  if (typeof it.emo === 'string' && it.emo) out.emo = it.emo.slice(0, 16);
  return out;
}

function merge(doc, inItems, inTombs) {
  for (const raw of inItems.slice(0, 3000)) {
    const it = clean(raw); if (!it) continue;
    const cur = doc.items[it.id], tomb = num(doc.tombs[it.id]);
    if (it.u > Math.max(cur ? cur.u : 0, tomb)) { doc.items[it.id] = it; delete doc.tombs[it.id]; }
  }
  for (const [id, t] of Object.entries(inTombs || {}).slice(0, 3000)) {
    if (!/^[\w-]{1,48}$/.test(id)) continue;
    const tu = num(t), cur = doc.items[id];
    if (cur && cur.u < tu) delete doc.items[id];
    if (!doc.items[id] && tu > num(doc.tombs[id])) doc.tombs[id] = tu;
  }
  const cutoff = Date.now() - TOMB_DAYS * 864e5;
  for (const [id, t] of Object.entries(doc.tombs)) if (t < cutoff) delete doc.tombs[id];
  return doc;
}

const out = doc => ({ items: Object.values(doc.items), tombs: doc.tombs, at: Date.now() });

export async function GET(request) {
  if (!(await isAuthed(request.headers.get('cookie')))) return json({ error: 'signed out' }, 401);
  try { return json(out(await load())); } catch (e) { return json({ error: 'storage unavailable' }, 503); }
}

export async function POST(request) {
  if (!(await isAuthed(request.headers.get('cookie')))) return json({ error: 'signed out' }, 401);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  try {
    const before = await load();
    const snapshot = JSON.stringify(before);
    const doc = merge(before, Array.isArray(body.items) ? body.items : [], body.tombs && typeof body.tombs === 'object' ? body.tombs : {});
    const text = JSON.stringify(doc);
    if (text !== snapshot) await put(PATH, text, { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
    return json(out(doc));
  } catch (e) { return json({ error: 'storage unavailable' }, 503); }
}
