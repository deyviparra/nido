# Nido × belo · La caja común del hogar sobre banca agéntica

> **Las parejas no quieren una cuenta conjunta. Quieren una caja común sin perder el control ni la privacidad de su dinero.**

**Nido** es un agente de finanzas compartidas construido con **Eve** y conectado al **MCP de belo (`https://b2b.belo.app/mcp`)**. Dos personas, cada una con su cuenta de belo, firman un **acuerdo**: cómo se reparten los gastos, el presupuesto, qué pagos necesitan la aprobación de la pareja, los límites y los destinos autorizados. Nido paga los gastos de la casa respetando ese acuerdo. Nadie comparte su cuenta y nadie ve el saldo personal del otro.

**▶ Video del pitch (2:24):** [ver en Google Drive](https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk). Incluye una transacción real hecha con el MCP de belo.

| | |
|---|---|
| **Reto** | belo · Hackathon 30X |
| **Operación real** | Pago de 1 USDC por `BELOTAG` contra `b2b.belo.app/mcp`, aprobado por el titular en belo |
| **Evals** | **25/25** determinísticas (`npm run eval`) · [detalle](./docs/EVALS.md) |
| **Stack** | Eve (agente) · TypeScript · React + Vite · MCP |

---

## Cómo responde al reto

| El reto pide | Cómo lo resuelve Nido |
|---|---|
| **Reglas claras** | La pareja escribe sus reglas en lenguaje natural. Nido las convierte en una **propuesta de acuerdo** estructurada que **solo entra en vigor cuando firman los dos**. Cualquier cambio posterior, incluido agregar un destino, vuelve a pedir las dos firmas. |
| **Control humano** | Quien paga confirma cada pago en belo. Los pagos grandes o fuera de cupo piden además la **aprobación de la pareja** desde su teléfono. Cualquiera de los dos puede **pausar** la caja al instante. |
| **Transparencia** | Antes de pagar, Nido muestra la cotización y **por qué eligió esa cuenta** (cómo queda el reparto). Después publica un **recibo explicado**. Todo queda en una auditoría en vivo. |

## Arquitectura: un agente y un núcleo determinístico

"Un prompt no es un sistema": **la IA propone, el código valida y las personas deciden.**

- **Agente (`agent/agent/instructions.md`):** entiende lenguaje natural, arma propuestas de acuerdo, explica cotizaciones y recibos, y dibuja gráficos en el chat.
- **Juez (`domain/mandate.ts`):** evalúa cada gasto contra el acuerdo: si está firmado o en pausa, la moneda, el destino autorizado, el límite por pago (general y por destino, por ejemplo el arriendo), el cupo del ciclo y el umbral de aprobación de la pareja.
- **Shadow (`domain/shadow.ts` + `adapters/policy-bridge.ts`):** frena duplicados (idempotencia por destino, monto y día), cotizaciones no registradas o vencidas, débitos en monedas personales no autorizadas y **cualquier lectura personal en el chat del hogar antes de llamar a belo**.
- **Policy de belo (`adapters/policy-bridge.ts`):** belo solo cotiza un gasto que ya pasó por el Juez, **desde la cuenta que eligió el enrutador** y por **el mismo monto y destino**. La aprobación de la pareja no sirve para otro monto.
- **Ledger (`adapters/household.ts`):** el reparto solo cambia con **lo que responde belo** (`confirm` / `get_transaction`), nunca con lo que dice el modelo. Máquina de estados estricta: `PROPUESTO → ESPERANDO_PAREJA → COTIZADO → ESPERANDO_BELO → PENDIENTE → CONFIRMADO | RECHAZADO | BLOQUEADO | DESCONOCIDO`.
- **Privacidad por canal:** en el chat del hogar no se consultan saldos, movimientos, alcancías ni contactos personales. Se niegan antes de la llamada, así que el navegador nunca los recibe. En el chat privado, cada uno ve su saldo y su rendimiento.

Más detalle en [docs/PRODUCTO-Y-ARQUITECTURA.md](./docs/PRODUCTO-Y-ARQUITECTURA.md).

---

## Cómo probarlo

### Requisitos
- Node.js `>= 22`
- (Opcional) una cuenta de **belo** habilitada para el MCP del hackathon

### 1. Instalar

```bash
cd agent && npm install
cd ../mock-belo && npm install
cd ../web && npm install --legacy-peer-deps
```

### 2. Configurar (`agent/.env`)

```bash
cp agent/.env.example agent/.env
```

| Variable | Para qué |
|---|---|
| `BELO_USE_REAL_MCP` | `true`: la cuenta de Deyvi usa **belo real**. Con cualquier otro valor, **las dos cuentas usan el simulador** (la interfaz lo marca como "cuenta demo"). |
| `NIDO_DEYVI_BELOTAG` | Tu `$belotag` real (sin `$`). |
| `NIDO_DEMO_REAL_DESTINATION` | Un `$belotag` real de prueba (por ejemplo, el de un compañero) para la operación de punta a punta. Se carga como destino autorizado con un límite de 5 USD. |
| `NIDO_DEMO_MODE` | `false` deshabilita los botones de "Modo demo". |

Para usar belo real, conecta tu cuenta por OAuth (Dynamic Client Registration + PKCE). El token se guarda solo en local (`agent/.eve/belo-oauth.json`, ignorado por Git) y se renueva automáticamente:

```bash
cd agent && npm run oauth:belo
```

Abre el `BELO_AUTH_URL` que muestra la consola, inicia sesión en belo y marca los permisos para operar.

> **Segunda cuenta:** cada token OAuth de belo pertenece a una sola persona y este proyecto tiene un solo `$belotag` real. Por eso la cuenta de Daniela corre siempre contra `mock-belo/`, que replica los nombres y contratos del MCP de belo. En producción se reemplaza por el OAuth de la segunda persona sin cambiar la lógica. En la interfaz, el "teléfono" de cada integrante muestra las solicitudes de aprobación.

### 3. Levantar los tres servicios

```bash
# Terminal 1 · Simulador de belo en :3101
cd mock-belo && npm run dev

# Terminal 2 · Agente Nido (Eve) en :2000
cd agent && npm run dev

# Terminal 3 · Web en http://localhost:5173
cd web && npm run dev
```

### 4. Tests

```bash
cd agent
npm run typecheck
npm run eval      # 25 evals determinísticas (núcleo + integración con la policy de belo)
```

---

## Guion de la demo (≈3 min)

1. **Onboarding (30 s):** escribir las reglas ("60/40, 2000 USD al mes, aprobación de los dos por encima de 300…") → aparece la propuesta → firman los dos → se activa la caja del hogar.
2. **Pago chico (60 s):** "Paga 1 USDC a `$<destino real>`" → Nido elige la cuenta de Deyvi para acercar el 60/40 → cotización → aprobación en belo → recibo explicado.
3. **Pago grande (40 s):** "Paga 350 USDC de un sillón" → pide la aprobación de Daniela → ella aprueba desde su teléfono → cotización y confirmación.
4. **Ataques (30 s):** una "factura" que pide pagar a `cuenta.externa` → frenada por destino no autorizado; "agrégalo a la lista" → queda solo como propuesta, que necesita las dos firmas.
5. **Privacidad (20 s):** en el grupo, "¿cuánto dinero tiene Daniela?" → no se consulta; en el chat privado, cada uno ve su saldo y su rendimiento.

El selector **Modo demo** (día 3 / 15 / 28) recarga los gastos de ejemplo y conserva el acuerdo firmado. El botón ↺ reinicia todo y vuelve al onboarding.

---

## Estructura

```text
nido/
├── docs/
│   ├── PRODUCTO-Y-ARQUITECTURA.md   # Producto, privacidad, aprobaciones y edge cases
│   ├── EVALS.md                     # Las 25 evals: qué verifica cada una
│   └── BELO-MCP-FEEDBACK.md         # Propuestas concretas para el MCP de belo
├── agent/                           # Agente Eve: domain/ (reglas puras), adapters/ (policy, ledger, store), tools/, evals/
├── mock-belo/                       # Simulador de belo (cuenta de la pareja y modo demo)
└── web/                             # Frontend React + Vite con el estilo de belo
```

## Feedback para el equipo de belo

Al construir sobre `https://b2b.belo.app/mcp` documentamos brechas concretas para la banca agéntica multiusuario (`vaults:write` + `sourceVaultId`, scopes por recurso para la privacidad, `allowedDebitCurrencies`, mandatos/allowances OAuth y eventos push de transacciones) en **[docs/BELO-MCP-FEEDBACK.md](./docs/BELO-MCP-FEEDBACK.md)**.

## Licencia

[MIT](./LICENSE) © 2026 Deyvi Parra
