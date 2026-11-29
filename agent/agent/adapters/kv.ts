import { AsyncLocalStorage } from "node:async_hooks";
import { neon, Pool, type PoolClient } from "@neondatabase/serverless";

/**
 * Almacenamiento clave-valor en Postgres (Neon) para la demo publicada.
 * Sin DATABASE_URL no hay backend remoto y Nido usa el archivo local de siempre.
 */
const url = process.env.DATABASE_URL?.trim();
const sql = url ? neon(url) : null;
const pool = url ? new Pool({ connectionString: url, max: 4, idleTimeoutMillis: 10_000 }) : null;
const transaction = new AsyncLocalStorage<{ household: string; client: Pick<PoolClient, "query"> }>();

export const hasRemoteStore = Boolean(sql);

/** Serializa solo las escrituras de un hogar. El ledger y el simulador confirman o revierten juntos. */
export async function withHouseholdTransaction<T>(household: string, fn: () => T | Promise<T>): Promise<T> {
  if (!pool || transaction.getStore()?.household === household) return await fn();
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`nido:${household}`]);
    const result = await transaction.run({ household, client }, fn);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function kvGet<T>(key: string): Promise<T | null> {
  const active = transaction.getStore();
  if (active) return (await active.client.query<{ value: T }>("SELECT value FROM nido_kv WHERE key = $1", [key])).rows[0]?.value ?? null;
  if (!sql) return null;
  const rows = (await sql`SELECT value FROM nido_kv WHERE key = ${key}`) as Array<{ value: T }>;
  return rows[0]?.value ?? null;
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  const active = transaction.getStore();
  const upsert = `INSERT INTO nido_kv (key, value, updated_at) VALUES ($1, $2::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  const params = [key, JSON.stringify(value)];
  if (active) {
    await active.client.query(upsert, params);
    return;
  }
  if (!sql) return;
  await sql.query(upsert, params);
}

/** Suma 1 al contador y devuelve el valor nuevo (para límites de uso). */
export async function counterIncrement(key: string): Promise<number> {
  if (!sql) return 0;
  const rows = (await sql`
    INSERT INTO nido_counters (key, n, updated_at) VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET n = nido_counters.n + 1, updated_at = now()
    RETURNING n`) as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}

/** Id de hogar válido: lo genera el navegador (uuid). Evita claves arbitrarias en la base. */
export function normalizeHouseholdId(raw: unknown): string | undefined {
  const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return /^[a-z0-9-]{8,64}$/.test(id) ? id : undefined;
}
