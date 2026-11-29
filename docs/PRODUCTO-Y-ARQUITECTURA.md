# Nido · Definición de Producto y Arquitectura

## 1. Problema y valor real

En Latinoamérica las billeteras digitales no ofrecen cuentas compartidas, y una cuenta conjunta bancaria obliga a mezclar todo el dinero, hacer trámites y perder privacidad. Por eso las parejas y roomies terminan usando hojas de cálculo o apps como Splitwise que **anotan deudas pero no pagan nada**, generando fricción constante ("¿a quién le toca pagar esto?") y dejando dinero quieto en moneda local.

**Valor real de Nido:**
- **Para la pareja:** caja común sin cuenta conjunta, reparto automático justo (60/40, 50/50, etc.), soporte multi-moneda (uno cobra en USDC/USDT, el otro en moneda local) y privacidad garantizada por arquitectura.
- **Para belo (sponsor):** convierte cuentas individuales en el sistema operativo financiero del hogar (mayor retención y volumen), impulsa adquisición orgánica (para usar Nido tu pareja necesita cuenta en belo) y valida con un caso real qué primitivas debería incorporar el MCP de belo.

---

## 2. Funcionalidades del producto

### 2.1 Acuerdo del hogar (lenguaje natural → reglas en código)
- La pareja describe sus reglas en lenguaje natural (reparto, presupuesto mensual comprometido por persona, moneda base, destinatarios del hogar y umbrales).
- Nido traduce esas reglas a un **Mandato estructurado** (JSON en DB) que **ambos confirman**.
- Cualquier modificación posterior (incluido agregar o quitar destinos) es una **propuesta** que solo entra en vigor con la firma de ambos; cualquiera puede **pausar** al instante.

### 2.2 Caja del hogar en nuestra capa lógica (sub-ledger Nido)
- Dado que el MCP actual de belo expone `vaults` en modo **solo lectura** (`vaults:read`, sin `vaults:write` ni `sourceVaultId` en transferencias), Nido gestiona el Fondo Hogar como una **reserva lógica y libro de cuentas** respaldado por el saldo disponible de cada cuenta en belo.
- Nido consulta `belo_get_balances` (que ya reporta `yield.rate` y `earned` del saldo disponible) para validar suficiencia y mostrar el rendimiento generado por el dinero reservado.

### 2.3 Dos superficies de conversación: Chat Grupal + Chat Privado
| Superficie | Quién participa | Qué puede ver / hacer el agente | Restricciones en código |
|---|---|---|---|
| **Chat Grupal (Hogar)** | Deyvi + Daniela + Nido | Estado del Fondo Hogar, reparto acumulado (ej. 60/40), gastos compartidos, propuestas de pago, aprobaciones de pareja, recibos explicados, cierre de mes. | **Bloquea** `belo_list_contacts`, `belo_get_contact`, `belo_get_deposit_addresses`. **Filtra** `belo_get_balances` (solo suficiencia/tope del mandato, nunca saldo personal total) y `belo_list_transactions` (solo transacciones del ledger de Nido). |
| **Chat Privado (Deyvi)** | Solo Deyvi + Nido | Consultar su propio saldo y rendimiento real en belo, ajustar su tope mensual, recibir alertas privadas (ej. falta liquidez disponible para su próximo pago). | Solo accede a la conexión belo de Deyvi; nunca toca ni consulta nada de Daniela. |
| **Chat Privado (Daniela)** | Solo Daniela + Nido | Mismo alcance personal para Daniela. | Solo accede a la conexión belo de Daniela; nunca toca ni consulta nada de Deyvi. |

### 2.4 Enrutador de pagos 60/40 y Multi-moneda
- Cuando entra un gasto compartido, Nido calcula el acumulado del mes y elige **qué cuenta debe pagarlo** para acercar el total al reparto acordado.
- Siempre explica **por qué** eligió esa cuenta (ej. *"Paga Daniela porque Deyvi lleva 65% este mes; con este pago quedan 60/40"*).
- Soporta rieles reales del MCP de belo: `BELOTAG` / `EMAIL` (0% comisión, instantáneo), cripto on-chain (`belo_get_transfer_networks`), `ARGt` (`CVU`/`CBU`/`ALIAS`), `PIX` y `swaps` (`belo_preview_swap`).

### 2.5 Modelo de aprobaciones (3 escalones reales)
- **1 · Dentro de las reglas** (destino autorizado, hasta el umbral de la pareja, ej. 300 USD, y dentro del cupo): Nido cotiza y **confirma quien paga** en belo (link + código por mail en belo real; botón en el teléfono simulado en la demo).
- **2 · Pago grande o fuera de cupo** (más del umbral, o supera el cupo del ciclo de quien paga): primero **la pareja da su aprobación desde su teléfono en Nido**, después confirma quien paga en belo. La aprobación queda atada a ese gasto (mismo monto y destino): no se reutiliza.
- **3 · Bloqueado:** destino fuera de la lista, más del **límite por pago** (general o el propio del destino, ej. arriendo 800 USD), moneda no soportada, acuerdo sin firmar o en pausa. El Juez lo frena antes de cotizar y explica qué regla lo detuvo.
- **Destino nuevo:** no se paga. Nido ofrece **proponerlo**; entra a la lista solo con la firma de los dos.

### 2.6 Recibos explicados y cierre de mes
- El ledger **solo registra un pago como ejecutado** cuando `belo_get_transaction` devuelve `status: "success"`.
- Publica un recibo en lenguaje simple en el chat grupal (qué se pagó, quién pagó, comisión/tasa, cuánto queda del presupuesto y cómo quedó el 60/40).
- Al cierre de mes (o salida), si queda diferencia, Nido ofrece saldarla con **1 transferencia `BELOTAG` a 0% fee** o compensarla el mes siguiente.

---

## 3. Onboarding (un solo camino, ≈30 s)

1. **Cuéntale a Nido:** uno escribe las reglas de la casa en lenguaje natural; Nido arma una **propuesta de acuerdo** (reparto, presupuesto mensual del hogar con cupos derivados, umbral de aprobación, límite por pago, destinos). También se puede usar el acuerdo sugerido o **editarlo a mano**.
2. **Firman los dos:** la tarjeta del acuerdo junta la firma de cada integrante (con hora). Hasta que estén las dos, el acuerdo está en `draft` y **Nido no paga nada**.
3. **Cambios posteriores:** cualquier cambio de reglas o destinos vuelve a ser una propuesta que firman los dos. Pausar es unilateral e inmediato.

---

## 4. Arquitectura técnica (Hexagonal · 1 agente + núcleo determinístico)

Seguimos el principio **"Un prompt no es un sistema: la IA propone, el sistema valida y el humano decide"**, separando roles claros:

- **Orquestador (Agente Nido en Eve):** entiende lenguaje natural en el chat grupal y en los chats privados, propone acciones y explica recibos.
- **Explorer (Adaptadores MCP belo):** consulta saldos, cotizaciones y estados reales (`belo-real` contra `https://b2b.belo.app/mcp` y `belo-partner` para la segunda cuenta) pasando siempre por el filtro de privacidad por canal.
- **Shadow (Auditor silencioso en código):** verifica contradicciones antes de confirmar (pagos duplicados por idempotencia, `preview.debits` tocando monedas personales no autorizadas, intentos de fuga de privacidad).
- **Juez (Motor determinístico del Mandato):** aplica la máquina de estados estricta (`PROPUESTO → ESPERANDO_PAREJA → COTIZADO → ESPERANDO_BELO → PENDIENTE → CONFIRMADO | RECHAZADO | BLOQUEADO | DESCONOCIDO`) y decide si permite, pide firma o bloquea.

```mermaid
flowchart TB
    subgraph UI["Frontend Web (Demo)"]
        G["Chat Grupal (Deyvi + Daniela)"]
        PA["Chat Privado Deyvi"]
        PJ["Chat Privado Daniela"]
        DASH["Panel Fondo Hogar 60/40 + Auditoría"]
    end

    UI -->|"Identidad autenticada + canal"| EVE["Orquestador · Agente Nido (Eve)"]

    subgraph GUARD["Dominio Determinístico (Arquitectura Hexagonal)"]
        PRIV["Filtro de Privacidad por Canal"]
        SHADOW["Shadow · Auditor (duplicados, debits, fugas)"]
        RULES["Juez · Mandato + Máquina de Estados + Idempotencia"]
        LEDGER["Ledger 60/40 + Store de Previews (transactionId)"]
    end

    EVE --> PRIV
    EVE --> SHADOW
    SHADOW --> RULES
    RULES --> LEDGER

    PRIV -->|"Explorer · Cuenta Real (OAuth)"| REAL["MCP Real belo (b2b.belo.app/mcp)"]
    PRIV -->|"Explorer · Cuenta Pareja (Demo 1 belotag)"| MOCK["Mock belo (mismo contrato MCP)"]
```

**Nota para la demo con 1 belotag real:**
- La **Cuenta 1** corre 100% en vivo contra `https://b2b.belo.app/mcp` (OAuth real con refresh automático y notificaciones push reales en la app de belo).
- La **Cuenta 2** corre contra un simulador con el mismo contrato MCP para demostrar la coreografía multi-cuenta; en producción se reemplaza por el OAuth de la segunda persona sin cambiar la lógica.

---

## 5. Edge cases contemplados en el diseño

1. **Débito multi-moneda inesperado (`debits` split de belo):** al hacer `belo_preview_*`, belo puede completar un pago debitando otra moneda personal. El motor inspecciona `preview.debits` antes de permitir `belo_confirm_*` y bloquea si toca monedas no autorizadas o excede el presupuesto comprometido.
2. **`belo_confirm_*` ciego a monto y destino:** `belo_confirm_*` solo recibe `transactionId`. Nido guarda cada preview validado en su store (`transactionId → monto, moneda, destino, debits, usdEquivalent`) y valida contra ese registro al confirmar.
3. **Cotización vencida esperando a la pareja:** en Nivel 2 primero se obtiene la firma de la pareja en Nido; solo después se solicita el `belo_preview_*` fresco y se dispara el push al titular.
4. **Suplantación o prompt injection en el chat grupal:** la identidad viene del canal autenticado (no de texto tipo *"Soy Deyvi"*), las tools privadas están bloqueadas y la whitelist/topes se evalúan en código.
5. **Falta de liquidez en la cuenta a la que le toca por 60/40:** si el titular elegido no tiene disponible suficiente, Nido avisa en su **chat privado** sin exponer su saldo en el grupo y propone al grupo cubrir temporalmente con la otra cuenta (registrando el desbalance para compensarlo).
6. **Rechazo o expiración en la app de belo:** si `belo_get_transaction` termina en `failed` (`rejected` o `expired`), el ledger no descuenta el gasto ni altera el reparto 60/40.
7. **Pagos duplicados:** el ledger detecta solicitudes repetidas por destinatario + monto + ventana de tiempo o transacciones ya `awaiting_approval`/`pending`.
8. **Pausa de emergencia con aprobaciones abiertas:** pausar el mandato invalida al instante cualquier aprobación pendiente e impide llamar a `belo_confirm_*`.
