import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const sql = url ? neon(url) : null;

let ready = null;
// Creates the tables on first use (safe to run again).
export function ensureSchema() {
  if (!sql) throw new Error('DATABASE_URL is not set');
  ready ||= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS wb_users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      pw_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`ALTER TABLE wb_users ADD COLUMN IF NOT EXISTS name TEXT`;
    await sql`CREATE TABLE IF NOT EXISTS wb_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES wb_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`;
    await sql`CREATE TABLE IF NOT EXISTS wb_items (
      user_id BIGINT NOT NULL REFERENCES wb_users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      data JSONB,
      deleted BOOLEAN NOT NULL DEFAULT false,
      u BIGINT NOT NULL,
      PRIMARY KEY (user_id, id)
    )`;
    await sql`CREATE TABLE IF NOT EXISTS wb_resets (
      token_hash TEXT PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES wb_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`;
    await sql`CREATE TABLE IF NOT EXISTS wb_login_fails (
      key TEXT PRIMARY KEY,
      n INT NOT NULL,
      first_at TIMESTAMPTZ NOT NULL
    )`;
  })().catch(e => { ready = null; throw e; });
  return ready;
}
