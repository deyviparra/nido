/**
 * Cada visitante tiene su propio hogar de demo: un id aleatorio que vive en su navegador.
 * El agente lo recibe en X-Nido-Household y guarda ese hogar aparte (Postgres en la demo publicada).
 */
const KEY = "nido.household";
let memoryId: string | null = null;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
}

export function householdId(): string {
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored) return stored;
    const id = memoryId ?? newId();
    window.localStorage.setItem(KEY, id);
    return id;
  } catch {
    // Navegación privada o almacenamiento bloqueado: el hogar dura lo que dure la pestaña.
    memoryId ??= newId();
    return memoryId;
  }
}

export const householdHeader = (): Record<string, string> => ({ "X-Nido-Household": householdId() });
