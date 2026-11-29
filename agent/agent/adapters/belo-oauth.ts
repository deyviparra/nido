import fs from "node:fs";
import path from "node:path";

export interface StoredBeloOAuth {
  client_id: string;
  token_endpoint: string;
  resource: string;
  scope: string;
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  expires_at?: number;
  obtained_at?: string;
}

const TOKEN_FILE = path.resolve(process.cwd(), ".eve", "belo-oauth.json");
const REFRESH_SKEW_MS = 60_000;

function readStoredToken(): StoredBeloOAuth {
  if (!fs.existsSync(TOKEN_FILE)) {
    throw new Error(
      `No hay sesión OAuth de Belo en ${TOKEN_FILE}. Ejecuta "npm run oauth:belo" para iniciar sesión.`,
    );
  }
  return JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8")) as StoredBeloOAuth;
}

function writeStoredToken(data: StoredBeloOAuth): void {
  fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(data, null, 2), "utf8");
}

export async function getBeloAccessToken(): Promise<{ token: string; expiresAt?: number }> {
  const stored = readStoredToken();
  const isExpired =
    typeof stored.expires_at === "number" && Date.now() >= stored.expires_at - REFRESH_SKEW_MS;

  if (!isExpired && stored.access_token) {
    return { token: stored.access_token, expiresAt: stored.expires_at };
  }

  if (!stored.refresh_token) {
    throw new Error(
      "El access_token de Belo venció y no hay refresh_token. Re-autentica con 'npm run oauth:belo'.",
    );
  }

  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: stored.refresh_token,
    client_id: stored.client_id,
    resource: stored.resource,
  });

  const res = await fetch(stored.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`No se pudo refrescar el token de Belo (HTTP ${res.status}): ${body}`);
  }

  const refreshed = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
  };

  const next: StoredBeloOAuth = {
    ...stored,
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token ?? stored.refresh_token,
    scope: refreshed.scope ?? stored.scope,
    token_type: refreshed.token_type ?? stored.token_type,
    expires_at: refreshed.expires_in ? Date.now() + Number(refreshed.expires_in) * 1000 : undefined,
    obtained_at: new Date().toISOString(),
  };

  writeStoredToken(next);
  return { token: next.access_token, expiresAt: next.expires_at };
}
