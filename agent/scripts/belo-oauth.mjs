import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const MCP_URL = "https://b2b.belo.app/mcp";
const RESOURCE_URL = "https://b2b.belo.app";
const PROTECTED_RESOURCE_URL = "https://b2b.belo.app/.well-known/oauth-protected-resource";
const AUTH_SERVER_METADATA_URL = "https://bifrost.belo.app/.well-known/oauth-authorization-server";

const CALLBACK_PORT = Number(process.env.BELO_OAUTH_PORT ?? 43210);
const REDIRECT_URI = `http://127.0.0.1:${CALLBACK_PORT}/callback`;

const EVE_DIR = path.resolve(process.cwd(), ".eve");
const TOKEN_FILE = path.join(EVE_DIR, "belo-oauth.json");
const INTROSPECT_FILE = path.join(EVE_DIR, "belo-mcp-introspection.json");

function base64Url(buf) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createPkce() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}: ${text}`);
  }
  return json;
}

async function mcpRpc(accessToken, method, params = {}, sessionId = undefined) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${accessToken}`,
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;

  const body = {
    jsonrpc: "2.0",
    id: crypto.randomUUID(),
    method,
    params,
  };

  const res = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const nextSessionId = res.headers.get("mcp-session-id") ?? sessionId;
  const contentType = res.headers.get("content-type") ?? "";
  const raw = await res.text();

  if (!res.ok) {
    throw new Error(`MCP ${method} failed (HTTP ${res.status}): ${raw}`);
  }

  let payload;
  if (contentType.includes("text/event-stream")) {
    const dataLines = raw
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    const last = dataLines[dataLines.length - 1];
    payload = last ? JSON.parse(last) : { raw };
  } else {
    payload = raw ? JSON.parse(raw) : null;
  }

  return { payload, sessionId: nextSessionId };
}

async function inspectMcp(accessToken) {
  console.log("\n[belo-oauth] Conectando a", MCP_URL, "...");
  const init = await mcpRpc(accessToken, "initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "nido-eve-inspector", version: "0.1.0" },
  });
  const sid = init.sessionId;
  console.log("[belo-oauth] initialize OK. Session ID:", sid ?? "(stateless)");

  // Send notifications/initialized (best-effort)
  await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${accessToken}`,
      ...(sid ? { "Mcp-Session-Id": sid } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  }).catch(() => {});

  const tools = await mcpRpc(accessToken, "tools/list", {}, sid);
  let resources = null;
  try {
    resources = (await mcpRpc(accessToken, "resources/list", {}, sid)).payload;
  } catch (e) {
    resources = { error: e.message };
  }
  let prompts = null;
  try {
    prompts = (await mcpRpc(accessToken, "prompts/list", {}, sid)).payload;
  } catch (e) {
    prompts = { error: e.message };
  }

  const report = {
    inspectedAt: new Date().toISOString(),
    mcpUrl: MCP_URL,
    initialize: init.payload,
    tools: tools.payload,
    resources,
    prompts,
  };

  fs.mkdirSync(EVE_DIR, { recursive: true });
  fs.writeFileSync(INTROSPECT_FILE, JSON.stringify(report, null, 2), "utf8");
  const toolList = tools.payload?.result?.tools ?? [];
  console.log(`[belo-oauth] Inspección guardada en ${INTROSPECT_FILE}`);
  console.log(`[belo-oauth] Total de tools descubiertas: ${toolList.length}`);
  for (const t of toolList) {
    console.log(`  - ${t.name}: ${(t.description ?? "").split("\n")[0]}`);
  }
}

async function main() {
  // If --inspect-only and token already exists, just run inspection
  if (process.argv.includes("--inspect-only") && fs.existsSync(TOKEN_FILE)) {
    const saved = JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8"));
    await inspectMcp(saved.access_token);
    return;
  }

  const protectedMeta = await fetchJson(PROTECTED_RESOURCE_URL);
  const authMeta = await fetchJson(AUTH_SERVER_METADATA_URL);

  const scopes = Array.from(
    new Set([...(protectedMeta.scopes_supported ?? []), ...(authMeta.scopes_supported ?? [])]),
  );

  // Dynamic Client Registration
  const regBody = {
    client_name: "Nido Eve Agent",
    redirect_uris: [REDIRECT_URI],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
  const client = await fetchJson(authMeta.registration_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(regBody),
  });

  const { verifier, challenge } = createPkce();
  const state = base64Url(crypto.randomBytes(16));

  const authUrl = new URL(authMeta.authorization_endpoint);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", client.client_id);
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("scope", scopes.join(" "));
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("resource", RESOURCE_URL);

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", `http://127.0.0.1:${CALLBACK_PORT}`);
    if (u.pathname !== "/callback") {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const err = u.searchParams.get("error");
    if (err) {
      const desc = u.searchParams.get("error_description") ?? "";
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<h2>Error OAuth: ${err}</h2><p>${desc}</p>`);
      console.error("[belo-oauth] Error OAuth:", err, desc);
      server.close();
      process.exit(1);
    }

    const code = u.searchParams.get("code");
    const returnedState = u.searchParams.get("state");
    if (!code || returnedState !== state) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Invalid state or missing code.");
      return;
    }

    try {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: client.client_id,
        code_verifier: verifier,
        resource: RESOURCE_URL,
      });

      const tokenRes = await fetchJson(authMeta.token_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });

      const expiresAt = tokenRes.expires_in
        ? Date.now() + Number(tokenRes.expires_in) * 1000
        : undefined;

      const saved = {
        client_id: client.client_id,
        token_endpoint: authMeta.token_endpoint,
        resource: RESOURCE_URL,
        scope: tokenRes.scope ?? scopes.join(" "),
        access_token: tokenRes.access_token,
        refresh_token: tokenRes.refresh_token,
        token_type: tokenRes.token_type ?? "Bearer",
        expires_at: expiresAt,
        obtained_at: new Date().toISOString(),
      };

      fs.mkdirSync(EVE_DIR, { recursive: true });
      fs.writeFileSync(TOKEN_FILE, JSON.stringify(saved, null, 2), "utf8");

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<h2>¡Listo! Belo conectado a Nido / Eve</h2><p>Ya puedes cerrar esta pestaña y volver a T3 Code.</p>",
      );

      console.log("[belo-oauth] Token guardado en", TOKEN_FILE);
      console.log("[belo-oauth] Scopes otorgados:", saved.scope);
      await inspectMcp(saved.access_token);
      server.close();
      process.exit(0);
    } catch (e) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Error intercambiando token: " + e.message);
      console.error("[belo-oauth] Error:", e);
      server.close();
      process.exit(1);
    }
  });

  server.listen(CALLBACK_PORT, "127.0.0.1", () => {
    console.log("BELO_AUTH_URL=" + authUrl.toString());
    console.log("BELO_SCOPES=" + scopes.join(" "));
    console.log(`[belo-oauth] Esperando callback en ${REDIRECT_URI} ...`);
  });
}

main().catch((err) => {
  console.error("[belo-oauth] Fatal:", err);
  process.exit(1);
});
