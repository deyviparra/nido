import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { hasRemoteStore, kvGet, kvSet } from "./kv.js";
import type { AuditEntry, NidoDatabase, PreviewRecord } from "../domain/types.js";
import { createInitialDatabase, createRealisticSeedExpenses, cycleStartFor, demoRealRecipient, type MonthPhase } from "../domain/seed.js";

const DATA_DIR = path.resolve(process.env.NIDO_DATA_DIR ?? path.join(process.cwd(), "data"));
const DB_FILE = path.join(DATA_DIR, "nido-db.json");

let cachedDb: NidoDatabase | null = null;

/**
 * Hogar activo de la petición en curso (demo publicada: un hogar por visitante, guardado en Postgres).
 * Sin scope (desarrollo local y evals) se usa el archivo `data/nido-db.json` como siempre.
 */
interface HouseholdScope {
  householdId: string;
  db: NidoDatabase;
  dirty: boolean;
}
const scopeStorage = new AsyncLocalStorage<HouseholdScope>();

function isCurrentDb(parsed: NidoDatabase | null | undefined): parsed is NidoDatabase {
  // DB de una versión anterior (sin ciclo ni firmas): se regenera desde el seed.
  return Boolean(parsed?.mandate?.cycleStartedAt && parsed.mandate.signatures && "draft" in parsed);
}

export function currentHouseholdId(): string | undefined {
  return scopeStorage.getStore()?.householdId;
}

/**
 * Corre `fn` con el hogar `householdId` cargado. Al terminar guarda los cambios.
 * Sin base remota (o sin id) no hace nada especial: Nido usa el archivo local.
 */
export async function withHousehold<T>(householdId: string | undefined, fn: () => T | Promise<T>): Promise<T> {
  const existing = scopeStorage.getStore();
  if (!hasRemoteStore || !householdId || existing?.householdId === householdId) return await fn();
  const stored = await kvGet<NidoDatabase>(`household:${householdId}`);
  const scope: HouseholdScope = isCurrentDb(stored)
    ? { householdId, db: stored, dirty: false }
    : { householdId, db: createInitialDatabase(), dirty: true };
  try {
    return await scopeStorage.run(scope, fn);
  } finally {
    if (scope.dirty) await kvSet(`household:${householdId}`, scope.db);
  }
}

function persist(db: NidoDatabase): void {
  const scope = scopeStorage.getStore();
  if (scope) {
    scope.db = db;
    scope.dirty = true;
    return;
  }
  if (hasRemoteStore) return; // Demo publicada: sin hogar no se escribe a disco (en Vercel es de solo lectura)
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_FILE);
}

export function readDb(): NidoDatabase {
  const scope = scopeStorage.getStore();
  if (scope) return scope.db;
  if (hasRemoteStore) console.warn("[nido] readDb() fuera de un hogar: se usa un hogar en memoria", new Error().stack?.split(/\r?\n/)[2]?.trim());
  if (cachedDb) return cachedDb;
  try {
    if (!hasRemoteStore && fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as NidoDatabase;
      if (isCurrentDb(parsed)) {
        cachedDb = parsed;
        return cachedDb;
      }
    }
  } catch {
    // Fallback al seed inicial si el archivo está corrupto
  }
  cachedDb = createInitialDatabase();
  persist(cachedDb);
  return cachedDb;
}

export function mutateDb<T>(fn: (db: NidoDatabase) => T): T {
  const db = readDb();
  const result = fn(db);
  persist(db);
  return result;
}

/**
 * Recarga los datos de demo para un escenario del mes.
 * - full=false: conserva el acuerdo firmado y el borrador; solo cambia gastos y ciclo.
 * - full=true: vuelve todo al inicio (acuerdo sin firmar → onboarding).
 */
export function resetDb(phase: MonthPhase = "end", options: { full?: boolean } = {}): NidoDatabase {
  const prev = readDb();
  const fresh = createInitialDatabase(phase);
  if (!options.full) {
    fresh.mandate = { ...prev.mandate, cycleStartedAt: cycleStartFor(phase) };
    fresh.draft = prev.draft;
    // Los gastos de ejemplo siguen el reparto que firmaron
    fresh.expenses = createRealisticSeedExpenses(phase, Date.now(), prev.mandate.members.deyvi.sharePercent);
    // Si se configuró un destino real después de firmar, lo sumamos sin pedir firmas de nuevo
    const real = demoRealRecipient();
    if (real && !fresh.mandate.whitelist.some((w) => w.id === real.id || w.address.toLowerCase() === real.address.toLowerCase())) {
      fresh.mandate.whitelist = [real, ...fresh.mandate.whitelist];
    }
    fresh.auditLog[0].detail = `Datos de demo recargados (escenario ${phase}). El acuerdo firmado se conserva.`;
  }
  if (!scopeStorage.getStore()) cachedDb = fresh;
  persist(fresh);
  return fresh;
}

/** Solo para tests: descarta el cache en memoria. */
export function __resetCacheForTests(db?: NidoDatabase): void {
  cachedDb = db ?? null;
}

export function appendAudit(entry: Omit<AuditEntry, "id" | "timestamp">): AuditEntry {
  return mutateDb((db) => {
    const full: AuditEntry = {
      id: "aud_" + crypto.randomBytes(4).toString("hex"),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    db.auditLog.unshift(full);
    if (db.auditLog.length > 200) db.auditLog.length = 200;
    return full;
  });
}

export function savePreviewRecord(record: PreviewRecord): PreviewRecord {
  return mutateDb((db) => {
    db.previews[record.transactionId] = record;
    return record;
  });
}
