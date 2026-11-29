import { eveChannel } from "eve/channels/eve";
import { type AuthFn, localDev, vercelOidc } from "eve/channels/auth";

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
    return {
      authenticator: "nido-channel",
      principalId: user,
      principalType: "user",
      attributes: { channel },
    };
  };
}

// `localDev()` queda solo para las herramientas de desarrollo de Eve: una sesión sin X-Nido-User
// se resuelve como "local-dev", que es fail-closed (no accede a cuentas, no aprueba, no paga).
export default eveChannel({
  auth: [nidoChannelAuth(), vercelOidc(), localDev()],
});
