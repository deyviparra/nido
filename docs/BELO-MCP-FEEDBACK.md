# Feedback Técnico y Propuestas para el MCP de belo

> Documento generado a partir de la integración e introspección real de `https://b2b.belo.app/mcp` (v0.1.0) durante el desarrollo de **Nido** (banca agéntica multi-usuario para gastos compartidos del hogar).

## 1. Lo que ya funciona excelente en el MCP actual

- **OAuth 2.1 con Dynamic Client Registration + PKCE (`bifrost.belo.app`):** la conexión desde un agente propio (Eve) funciona limpia sin configuraciones manuales, con `refresh_token` funcional (~60 min de TTL).
- **Flujo de 2 pasos (`preview` → `confirm`) con push nativo en la app:** da una base de seguridad sólida porque ninguna operación irreversible se ejecuta sin confirmación del titular.
- **Montos como strings decimales + `debits` explícito:** evitar floats y transparentar de qué balances sale cada pago (`debits`) es una excelente decisión de diseño financiero.
- **Riqueza de datos en `belo_get_balances` y `belo_list_transactions`:** exponer `yield.rate`, `earned` (`today`/`month`/`total`) y `receipt` estructurado permite construir explicabilidad real para el usuario final.
- **Transferencias `BELOTAG` a 0% comisión e instantáneas:** habilita cierres de mes y liquidaciones entre personas sin fricción.

---

## 2. Brechas encontradas al construir banca agéntica multi-usuario (y cómo las resolvimos hoy)

Al conectar cuentas personales a un agente compartido (parejas, roomies, familias, equipos chicos), encontramos **6 limitaciones concretas** en el MCP actual que tuvimos que resolver en la capa lógica de Nido y que representan oportunidades directas de producto para el MCP de belo:

### 1. Alcancías (`vaults`) en modo solo lectura y sin débito directo
- **Observación real:** Aunque `/.well-known/oauth-protected-resource` anuncia `vaults:write`, las cuentas personales solo reciben `vaults:read` y `belo_list_vaults` indica *"Read-only: this server cannot move money into or out of a vault"*. Además, `belo_preview_transfer` / `belo_preview_pix_payout` no aceptan un `sourceVaultId`.
- **Workaround en Nido:** Manejamos el "Fondo Hogar" como un sub-ledger lógico sobre el saldo disponible, validando límites en código.
- **Propuesta para belo MCP:** Habilitar `vaults:write` (depositar/retirar entre disponible y alcancía con aprobación) y un parámetro opcional `sourceVaultId` en `belo_preview_transfer` / `belo_preview_pix_payout` para aislar fondos por propósito a nivel nativo.

### 2. Scopes de lectura "todo o nada" (riesgo de privacidad en agentes compartidos)
- **Observación real:** `account:read`, `transactions:read` y `vaults:read` exponen **toda** la cuenta personal del usuario (todas las monedas, todas las alcancías, todo el historial del ledger y toda la agenda).
- **Workaround en Nido:** Bloqueamos `belo_list_contacts`/`belo_get_deposit_addresses` en el chat grupal y filtramos en código (`toModelOutput`) los balances, alcancías y transacciones antes de que lleguen al LLM.
- **Propuesta para belo MCP:** Scopes acotados por recurso o etiqueta (ej. `vault:<id>:read`, `transactions:agent_only:read` para ver solo movimientos originados por el mismo cliente OAuth) para garantizar privacidad por defecto desde el servidor de belo.

### 3. Control de moneda de débito (evitar `debits` split sobre ahorros personales)
- **Observación real:** Si la moneda principal no alcanza, belo puede partir el débito tomando de otra moneda disponible de la cuenta.
- **Workaround en Nido:** Inspeccionamos `preview.debits` antes de permitir `belo_confirm_*` y bloqueamos si intenta tocar una moneda no autorizada por el mandato.
- **Propuesta para belo MCP:** Parámetro opcional `allowedDebitCurrencies: string[]` en `belo_preview_transfer` / `belo_preview_pix_payout` para que el servidor rechace automáticamente cualquier auto-conversión no deseada.

### 4. Mandatos con límites pre-aprobados (micro-pagos sin fricción)
- **Observación real:** Hoy **toda** operación (`belo_confirm_*`) requiere push en la app del titular, incluso un servicio recurrente de 10 USD a un destinatario habitual.
- **Workaround en Nido:** Nido automatiza la decisión 60/40, auditoría y armado de la cotización, dejando al titular un solo toque en belo (y exigiendo firma previa de la pareja para montos altos).
- **Propuesta para belo MCP:** Primitiva de **Mandato / Allowance OAuth** (ej. *hasta 80 USD/operación, tope 300 USD/mes, solo a una whitelist de destinos*) donde belo permita ejecución directa dentro del mandato y exija push solo fuera de esos límites.

### 5. Webhooks / eventos push hacia el agente (evitar polling de `belo_get_transaction`)
- **Observación real:** Tras `belo_confirm_*`, el agente debe hacer polling repetido a `belo_get_transaction` hasta ver `success` o `failed` (`rejected`/`expired`).
- **Propuesta para belo MCP:** Soporte de notificaciones/eventos MCP (o webhook firmado por transacción) para despertar al agente exactamente cuando el usuario aprueba o rechaza en la app de belo, y cuando llega un depósito entrante.

### 6. Cobertura de rieles locales LATAM y tarjetas personales
- **Observación real:** En cuentas personales no están habilitadas las herramientas de tarjetas (`cards:read/write`), y en `belo_list_contacts` se indica que rieles como **`BREB` (Colombia)** o `INTERNATIONAL_ACCOUNT` aún no son pagables vía MCP (solo `BELOTAG`, cripto on-chain, `ARGt` CVU/CBU/Alias y `PIX`).
- **Propuesta para belo MCP:** Priorizar `BREB` para Colombia y habilitar lectura/emisión de tarjetas virtuales por propósito (ej. tarjeta "Hogar" con tope) para completar casos de uso de gastos cotidianos en comercios físicos.
