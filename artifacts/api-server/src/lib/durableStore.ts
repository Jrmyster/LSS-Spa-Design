import { pool } from "@workspace/db";

// Runtime data belongs in PostgreSQL, never the deployment's ephemeral disk.
let ready: Promise<void> | undefined;
export function initializeStorage(): Promise<void> {
  return ready ??= pool.query(`
    CREATE TABLE IF NOT EXISTS lss_runtime_state (
      key text PRIMARY KEY, value jsonb NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lss_admin_sessions (
      token_hash text PRIMARY KEY, credential_version text NOT NULL,
      expires_at timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lss_request_limits (
      key text PRIMARY KEY, attempts integer NOT NULL, expires_at timestamptz NOT NULL
    );
  `).then(() => undefined).catch(error => { ready = undefined; throw error; });
}

export async function readState<T>(key: string, initial: T): Promise<T> {
  await initializeStorage();
  const result = await pool.query("SELECT value FROM lss_runtime_state WHERE key = $1", [key]);
  return result.rows[0]?.value ?? initial;
}

export async function updateState<T, R>(key: string, initial: T, update: (value: T) => R): Promise<R> {
  await initializeStorage();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO lss_runtime_state(key, value) VALUES ($1, $2::jsonb) ON CONFLICT DO NOTHING", [key, JSON.stringify(initial)]);
    const result = await client.query("SELECT value FROM lss_runtime_state WHERE key = $1 FOR UPDATE", [key]);
    const value: T = result.rows[0].value;
    const response = update(value);
    await client.query("UPDATE lss_runtime_state SET value = $2::jsonb WHERE key = $1", [key, JSON.stringify(value)]);
    await client.query("COMMIT");
    return response;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error; // Never claim a submission succeeded when storage failed.
  } finally { client.release(); }
}

export async function consumeLimit(key: string, limit: number, seconds: number): Promise<boolean> {
  await initializeStorage();
  const result = await pool.query(`
    INSERT INTO lss_request_limits(key, attempts, expires_at)
    VALUES ($1, 1, now() + ($2 * interval '1 second'))
    ON CONFLICT(key) DO UPDATE SET
      attempts = CASE WHEN lss_request_limits.expires_at <= now() THEN 1 ELSE lss_request_limits.attempts + 1 END,
      expires_at = CASE WHEN lss_request_limits.expires_at <= now() THEN EXCLUDED.expires_at ELSE lss_request_limits.expires_at END
    RETURNING attempts`, [key, seconds]);
  return result.rows[0].attempts <= limit;
}
