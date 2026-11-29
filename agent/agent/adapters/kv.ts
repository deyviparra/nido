import { neon } from "@neondatabase/serverless";

/**
 * Almacenamiento clave-valor en Postgres (Neon) para la demo publicada.
 * Sin DATABASE_URL no hay backend remoto y Nido usa el archivo local de siempre.
 */
const url = process.env.DATABASE_URL?.trim();
const sql = url ? neon(url) : null;

export const hasRemoteStore = Boolean(sql);

export async function kvGet<T>(key: string): Promise<T | null> {
  if (!sql) return null;
  const rows = (await sql`SELECT value FROM nido_kv WHERE key = ${key}`) as Array<{ value: T }>;
  return rows[0]?.value ?? null;
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  if (!sql) return;
  await sql`
    INSERT INTO nido_kv (key, value, updated_at) VALUES (${key}, ${JSON.stringify(value)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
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
