# Nido × belo · La caja común del hogar sobre banca agéntica

> **Las parejas no quieren una cuenta conjunta. Quieren una caja común sin perder el control ni la privacidad de su dinero.**

**Nido** es un agente de finanzas compartidas construido con **Eve** y conectado al **MCP de belo (`https://b2b.belo.app/mcp`)**. Dos personas, cada una con su cuenta de belo, firman un **acuerdo**: cómo se reparten los gastos, el presupuesto, qué pagos necesitan la aprobación de la pareja, los límites y los destinos autorizados. Nido paga los gastos de la casa respetando ese acuerdo. Nadie comparte su cuenta y nadie ve el saldo personal del otro.

**▶ Probar la demo:** **https://nido-web-eight.vercel.app**. Corre con las dos cuentas simuladas y cada visitante tiene su propio hogar, así que no hace falta instalar nada ni tener cuenta de belo.

**▶ Video del pitch (2:24):** [ver en Google Drive](https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk). Incluye una transacción real hecha con el MCP de belo.

| | |
|---|---|
| **Reto** | belo · Hackathon 30X |
| **Operación real** | Pago de 1 USDC por `BELOTAG` contra `b2b.belo.app/mcp`, aprobado por el titular en belo |
| **Evals** | **25/25** determinísticas (`npm run eval`) · [detalle](./docs/EVALS.md) |
| **Demo en línea** | [nido-web-eight.vercel.app](https://nido-web-eight.vercel.app) (Vercel + Neon, cuentas simuladas) |
| **Stack** | Eve (agente) · TypeScript · React + Vite · MCP · Postgres (Neon) |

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

La forma más rápida es la [demo en línea](https://nido-web-eight.vercel.app). Para correrlo en tu computadora hay dos opciones:

- **A · Modo demo (≈10 min, sin cuenta de belo):** las dos cuentas usan el simulador de belo que trae el agente (`agent/agent/adapters/mock-belo.ts`), con los mismos nombres y contratos de las tools del MCP real. Sirve para recorrer todo el flujo sin mover dinero.
- **B · Con tu cuenta real de belo:** tu cuenta pasa a `https://b2b.belo.app/mcp` y los pagos son reales. Es lo que muestra el video.

### Requisitos

- **Node.js `>= 22`** y Git.
- **Una credencial de modelo para Eve.** El agente usa `openai("gpt-6.2-sol")` (`agent/agent/agent.ts`), así que lo más directo es una `OPENAI_API_KEY`. Eve también acepta una cuenta de Vercel o una key de AI Gateway, OpenAI o Anthropic desde `/login` (ver paso 3).
- Solo para la opción B: una cuenta de **belo** habilitada para el MCP del hackathon y un segundo `$belotag` real que pueda recibir 1 USDC de prueba.

### 1. Clonar e instalar

```bash
git clone https://github.com/deyviparra/nido && cd nido
cd agent && npm install
cd ../web && npm install --legacy-peer-deps
cd ..
```

### 2. Configurar `agent/.env`

```bash
cp agent/.env.example agent/.env
```

Para la opción A no hace falta cambiar nada: por defecto `BELO_USE_REAL_MCP=false` y las dos cuentas usan el simulador.

| Variable | Para qué |
|---|---|
| `OPENAI_API_KEY` | Credencial del modelo. Puedes ponerla aquí, exportarla en la terminal o usar `/login` (paso 3). |
| `BELO_USE_REAL_MCP` | `true` conecta la cuenta del integrante 1 a **belo real**. Con cualquier otro valor, las dos cuentas usan el simulador y la interfaz las marca como "cuenta demo". |
| `NIDO_BELOTAG` | Tu `$belotag` (sin `$`): el de la cuenta que conectas por OAuth. En la interfaz aparece como el integrante 1 del hogar. |
| `NIDO_DEMO_REAL_DESTINATION` | Un `$belotag` real **distinto al tuyo** que reciba el pago de prueba. Se carga como destino autorizado con un límite de 5 USD por pago. |
| `NIDO_DEMO_MODE` | `false` oculta los botones de "Modo demo". |

### 3. Levantar el agente y la web

Cada uno en su propia terminal:

```bash
# Terminal 1 · Agente Nido (Eve) en :2000, con el simulador de belo adentro
cd agent && npm run dev

# Terminal 2 · Web en http://localhost:5173
cd web && npm run dev
```

La terminal 1 abre la **interfaz de terminal de Eve**:

- Si Eve no encuentra una credencial de modelo, abre `/login`. Elige **OpenAI API Key** (u otra opción) y pega la key. Eve la guarda en el almacén seguro del sistema operativo, nunca en el proyecto.
- `/model` cambia el modelo si tu key no tiene acceso a `gpt-6.2-sol`.
- No hace falta chatear en la terminal: la demo se usa desde la web. Para correr el agente sin esa interfaz: `npx eve dev --no-ui`.
- Los avisos `Ignoring unsupported directory "adapters/"` y `"domain/"` son normales: son módulos propios que Eve no tiene que descubrir.

Abre **http://localhost:5173**. Verás el onboarding: toca el ejemplo de reglas (o "Usar el acuerdo sugerido"), firma con los dos integrantes y sigue el [guion de la demo](#guion-de-la-demo-3-min).

### 4. (Opción B) Conectar tu cuenta real de belo

1. En `agent/.env`: `BELO_USE_REAL_MCP=true`, tu belotag en `NIDO_BELOTAG` y el belotag de destino en `NIDO_DEMO_REAL_DESTINATION`.
2. Conecta la cuenta por OAuth (Dynamic Client Registration + PKCE, sin configurar nada a mano):

   ```bash
   cd agent && npm run oauth:belo
   ```

   La consola muestra un `BELO_AUTH_URL`. Ábrelo, inicia sesión en belo y acepta los permisos para operar. Cuando belo vuelve a `http://127.0.0.1:43210/callback`, el script guarda el token en `agent/.eve/belo-oauth.json` (ignorado por Git) y lista las tools del MCP que encontró. Después Nido renueva el token solo.
3. Reinicia el agente (terminal 1) para que tome la nueva configuración.
4. En la web, la cuenta del integrante 1 deja de decir "cuenta demo". Pídele en el chat del hogar: *"Paga 1 USDC a `$<destino>`"*. Nido cotiza en belo y **belo te pide aprobar la operación** (llega un enlace y un código a tu correo). Cuando apruebas, el pago se confirma y el reparto se actualiza con la respuesta de belo.

> **La segunda cuenta sigue simulada.** Cada token OAuth de belo pertenece a una sola persona, así que el integrante 2 (Daniela) corre siempre contra el simulador. Su "teléfono" en la interfaz muestra las solicitudes de aprobación. En producción se reemplaza por el OAuth de la segunda persona sin cambiar la lógica.

### 5. Tests

```bash
cd agent
npm run typecheck
npm run eval      # 25 evals determinísticas (núcleo + integración con la policy de belo)
```

Las evals no necesitan credenciales de modelo ni de belo.

### Problemas comunes

| Síntoma | Qué hacer |
|---|---|
| El chat no responde o Eve muestra un error de modelo | Revisa la credencial con `/login` en la terminal de Eve, o elige otro modelo con `/model`. |
| La web carga pero no muestra datos | Revisa que el agente (`:2000`) esté corriendo. |
| `npm run oauth:belo` falla | Revisa que tu cuenta de belo esté habilitada para el MCP del hackathon y que el puerto `43210` esté libre (o cámbialo con `BELO_OAUTH_PORT`). |
| El pago real falla con "destino no encontrado" | `NIDO_DEMO_REAL_DESTINATION` no es un belotag que exista. |
| Puertos ocupados | `PORT=… npx eve dev --port …` en `agent` (el mismo número en los dos) y `EVE_URL=http://localhost:… npm run dev` en `web`. |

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
├── agent/                           # Agente Eve: domain/ (reglas puras), adapters/ (policy, ledger, store, simulador de belo), tools/, channels/, evals/
└── web/                             # Frontend React + Vite con el estilo de belo
```

## Cómo está publicada la demo

- **Dos proyectos en Vercel:** `nido-agent` (el agente Eve, desplegado con `eve deploy`) y `nido-web` (la web estática). `web/vercel.json` reenvía `/eve/*` al agente.
- **Un hogar por visitante:** el navegador genera un id aleatorio y lo manda en `X-Nido-Household`. El acuerdo, los gastos y el estado del simulador de cada hogar se guardan aparte en Postgres (Neon, `DATABASE_URL`). Sin `DATABASE_URL`, como en local, Nido usa el archivo `agent/data/nido-db.json`.
- **Solo cuentas simuladas:** la demo pública no se conecta a belo real (`BELO_USE_REAL_MCP=false`). La operación real está en el video.
- **Límite de uso:** cada hogar puede enviar hasta 120 mensajes por día y la demo completa hasta 3000 (`NIDO_MAX_POSTS_PER_HOUSEHOLD`, `NIDO_MAX_POSTS_TOTAL`), para proteger la cuota del modelo.

## Feedback para el equipo de belo

Al construir sobre `https://b2b.belo.app/mcp` documentamos brechas concretas para la banca agéntica multiusuario (`vaults:write` + `sourceVaultId`, scopes por recurso para la privacidad, `allowedDebitCurrencies`, mandatos/allowances OAuth y eventos push de transacciones) en **[docs/BELO-MCP-FEEDBACK.md](./docs/BELO-MCP-FEEDBACK.md)**.

## Licencia

[MIT](./LICENSE) © 2026 Deyvi Parra
