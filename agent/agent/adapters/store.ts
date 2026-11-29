import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { AuditEntry, NidoDatabase, PreviewRecord } from "../domain/types.js";
import { createInitialDatabase, createRealisticSeedExpenses, cycleStartFor, demoRealRecipient, type MonthPhase } from "../domain/seed.js";

const DATA_DIR = path.resolve(process.env.NIDO_DATA_DIR ?? path.join(process.cwd(), "data"));
const DB_FILE = path.join(DATA_DIR, "nido-db.json");

let cachedDb: NidoDatabase | null = null;

function persist(db: NidoDatabase): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_FILE);
}

export function readDb(): NidoDatabase {
  if (cachedDb) return cachedDb;
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as NidoDatabase;
      // DB de una versión anterior (sin ciclo ni firmas): se regenera desde el seed.
      if (parsed?.mandate?.cycleStartedAt && parsed.mandate.signatures && "draft" in parsed) {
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
  cachedDb = fresh;
  persist(cachedDb);
  return cachedDb;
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
