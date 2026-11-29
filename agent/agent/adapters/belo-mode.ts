/**
 * Qué cuenta va contra belo real y cuál contra el simulador.
 * - Deyvi: real solo con BELO_USE_REAL_MCP=true (requiere `npm run oauth:belo`).
 * - Daniela: siempre simulada en esta demo (1 sola cuenta real disponible).
 */
export type BeloAccountMode = "real" | "demo";

export function isRealBelo(): boolean {
  return process.env.BELO_USE_REAL_MCP === "true";
}

export function beloModeFor(member: "deyvi" | "daniela"): BeloAccountMode {
  return member === "deyvi" && isRealBelo() ? "real" : "demo";
}

/** Base HTTP del simulador (sin /mcp), usada para sincronizar estados de transacciones simuladas. */
export function mockBeloBaseUrl(): string {
  const mcp = process.env.BELO_PARTNER_MCP_URL ?? "http://localhost:3101/mcp";
  return mcp.replace(/\/mcp\/?$/, "");
}
