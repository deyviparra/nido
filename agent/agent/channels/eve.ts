import { eveChannel } from "eve/channels/eve";
import { type AuthFn, localDev, vercelOidc } from "eve/channels/auth";
import { counterIncrement, hasRemoteStore, normalizeHouseholdId } from "../adapters/kv.js";

// Demo publicada: tope de mensajes por hogar y global por día (protege la cuota del modelo).
const MAX_POSTS_PER_HOUSEHOLD = Number(process.env.NIDO_MAX_POSTS_PER_HOUSEHOLD ?? 120);
const MAX_POSTS_TOTAL = Number(process.env.NIDO_MAX_POSTS_TOTAL ?? 3000);

async function withinDailyLimit(household: string): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const [mine, total] = await Promise.all([
    counterIncrement(`posts:${household}:${day}`),
    counterIncrement(`posts:all:${day}`),
  ]);
  return mine <= MAX_POSTS_PER_HOUSEHOLD && total <= MAX_POSTS_TOTAL;
}

/**
 * Autenticador de canal para Nido:
 * Resuelve la identidad autenticada (`deyvi` | `daniela`) y el canal (`group` | `private`)
 * desde headers del frontend/gateway, nunca desde texto libre del chat.
 */
function nidoChannelAuth(): AuthFn<Request> {
  return async (request) => {
    const user = request.headers.get("x-nido-user")?.trim().toLowerCase();
    const channel = request.headers.get("x-nido-channel")?.trim().toLowerCase() ?? "group";
    if (user !== "deyvi" && user !== "daniela") return null;
    if (channel !== "group" && channel !== "private") return null;
    // Demo publicada: cada visitante tiene su propio hogar (id generado por el navegador).
    const household = normalizeHouseholdId(request.headers.get("x-nido-household"));
    if (hasRemoteStore) {
      if (!household) return null;
      if (request.method === "POST" && !(await withinDailyLimit(household))) return null;
    }
    return {
      authenticator: "nido-channel",
      // El principal incluye el hogar: dos visitantes nunca comparten sesión ni identidad.
      principalId: household && hasRemoteStore ? `${user}@${household}` : user,
      principalType: "user",
      attributes: { channel, member: user, ...(household ? { household } : {}) },
    };
  };
}

// `localDev()` queda solo para las herramientas de desarrollo de Eve: una sesión sin X-Nido-User
// se resuelve como "local-dev", que es fail-closed (no accede a cuentas, no aprueba, no paga).
export default eveChannel({
  auth: [nidoChannelAuth(), vercelOidc(), localDev()],
});
