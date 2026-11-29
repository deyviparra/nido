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

/**
 * MCP del simulador de belo. Corre dentro del agente (canal `mock-belo`):
 * en local en :2000 y en Vercel en el dominio de producción del proyecto.
 */
export function mockBeloMcpUrl(): string {
  const explicit = process.env.BELO_PARTNER_MCP_URL?.trim();
  if (explicit) return explicit;
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelHost) return `https://${vercelHost}/eve/v1/mock-belo/mcp`;
  return `http://localhost:${process.env.PORT ?? 2000}/eve/v1/mock-belo/mcp`;
}
