# Nido · Producto y arquitectura

## 1. La caja común del hogar

Cuando dos personas pagan el súper, el alquiler y los servicios desde sus propias cuentas, mantener un reparto justo exige recordar quién pagó y compensar diferencias. Nido usa un acuerdo del hogar para decidir qué cuenta conviene usar en el siguiente pago. Cada integrante conserva su dinero en belo y define con su pareja los límites de la caja.

Para belo, el prototipo explora cómo operar dos cuentas individuales bajo reglas comunes. El pitch documenta una transferencia por belotag de **1 USDC**, autorizada por el titular. La demo pública usa dos cuentas simuladas. [Pitch con pago real](https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk) · [Demo publicada](https://nido-web-eight.vercel.app)

## 2. Cómo funciona

### Acuerdo del hogar

La pareja puede partir del acuerdo sugerido, editar el formulario o describir sus reglas en el chat. El agente propone los cambios. El dominio valida el reparto, el presupuesto mensual, el umbral de aprobación, los topes por pago y los destinos. Los cupos individuales se derivan del presupuesto y el reparto. Cada propuesta tiene un identificador y reúne dos firmas con su hora. Cualquier modificación requiere ambas firmas antes de entrar en vigor. Cualquiera de los integrantes puede pausar la caja. [Propuestas y validación](../agent/agent/domain/mandate-draft.ts)

### Caja lógica y privacidad

El fondo es un registro de compromisos y gastos. El saldo disponible pertenece a cada titular en belo. El contrato MCP usado en el proyecto permitía leer alcancías y carecía de una operación para reservar fondos en una alcancía compartida. El cupo que muestra el hogar se calcula a partir del acuerdo y los pagos confirmados del ciclo. [Feedback sobre alcancías y permisos](./BELO-MCP-FEEDBACK.md)

| Superficie | Qué muestra | Control aplicado |
|---|---|---|
| Hogar | Acuerdo, gastos compartidos, reparto, aprobaciones y recibos. | El canal bloquea las lecturas de saldos, movimientos personales, alcancías, contactos y direcciones de depósito antes de llamar a belo. La consulta individual de una transacción requiere una cotización registrada en la caja. |
| Privado de Deyvi | Saldo y rendimiento de la cuenta de Deyvi, según la conexión configurada. | El contexto del integrante solo permite usar su propia conexión. |
| Privado de Daniela | Saldo y rendimiento de la cuenta simulada de Daniela. | Se aplica la misma barrera entre conexiones. |
| Actividad del hogar | Decisiones que afectan al hogar y estados de pago. | El servidor devuelve las entradas de auditoría del canal grupal. |

En la demo una persona puede representar ambos teléfonos. El servidor toma el integrante y el canal de las cabeceras del cliente. Las pruebas verifican el aislamiento de las herramientas para cada rol. Un servicio para personas distintas necesitaría sesiones autenticadas, autorización de membresía por hogar y credenciales OAuth separadas por titular.

### Cuenta elegida y moneda

Para un gasto compartido, el enrutador compara cómo quedaría el porcentaje acumulado del ciclo si pagara cada integrante. Recomienda el resultado más cercano a la meta y explica la proyección. Para el ajuste final entre integrantes usa como origen al que debe compensar el reparto. El cálculo de límites en USD usa una tabla de referencia determinística. Una moneda desconocida bloquea la propuesta. [Enrutador](../agent/agent/domain/router.ts) · [Reglas y tasas de referencia](../agent/agent/domain/mandate.ts)

El flujo probado de extremo a extremo usa `BELOTAG` con USDC. El editor también permite registrar destinos como email, CVU, CBU o alias, y la integración contempla cotizaciones de transferencias y pagos PIX con destino explícito. La disponibilidad de cada operación depende de la conexión y de la política del hogar. Los cambios de moneda y movimientos entre alcancías quedan fuera del acuerdo de pagos.

### Tres decisiones posibles

| Decisión del Juez | Qué ocurre |
|---|---|
| Dentro del acuerdo | Se cotiza el gasto desde la cuenta elegida. El titular autoriza el pago en belo. |
| Hace falta la pareja | Si el gasto supera el umbral o el cupo disponible de quien paga, el otro integrante debe aprobar ese gasto antes de cotizar. Después autoriza el titular en belo. |
| Bloqueado | Un destino sin autorizar, un monto superior al límite aplicable, una moneda desconocida, una pausa o un acuerdo sin firmar frenan la operación. Un destino nuevo puede proponerse y requiere dos firmas. |

El acuerdo sugerido asigna 60/40, compromete 2.000 USD al mes, pide el OK de la pareja por encima de 300 USD y fija 500 USD de límite general por pago. El alquiler tiene un máximo propio de 800 USD.

### Recibo y cierre

La cotización expone importe, destino, cuenta, comisión y vencimiento. El reparto cambia cuando la confirmación o la consulta de estado de belo indican que el pago tuvo éxito. En el simulador, el servidor observa el resultado de la autorización del teléfono y lo concilia con la cotización registrada. Rechazar el pago conserva los aportes anteriores.

El recibo del recorrido guiado muestra quién pagó, a quién, cuánto y por qué se eligió esa cuenta, junto con la referencia de belo. Si los aportes del ciclo difieren de la meta, el panel puede sugerir una transferencia entre los belotags de los integrantes. Un ajuste confirmado reasigna los aportes y mantiene el total de gastos del hogar. [Recorrido grabado](./demo-guiada.mp4)

## 3. Primer uso

1. Revisar el acuerdo sugerido, editarlo o usar **Escribir mis reglas** para preparar una propuesta con el modelo.
2. Firmar como los dos integrantes para activar la caja.
3. Con las dos cuentas simuladas, elegir **Pagar el súper** o **Pagar un sillón** en el chat del hogar. El flujo guiado pasa por el código de pagos y el simulador sin invocar un modelo. El texto libre del chat sí utiliza el modelo de Eve.

[Instalación y pasos del jurado](../README.md#probar-un-pago-en-esta-versión)

## 4. Un agente y un núcleo determinístico

| Pieza | Responsabilidad |
|---|---|
| Orquestador (Eve) | Interpreta lenguaje natural, propone reglas y gastos y explica resultados. |
| Enrutador y Juez | Eligen la cuenta, evalúan el acuerdo vigente y determinan las aprobaciones requeridas. |
| Shadow y política MCP | Controlan duplicados, lecturas privadas, cotizaciones y monedas autorizadas antes de confirmar. |
| Adaptadores de belo | Envían solicitudes por la conexión asignada y leen las respuestas. El primer integrante puede usar el MCP real mediante OAuth. El segundo usa el simulador. |
| Libro del hogar | Persiste gastos, firmas, cotizaciones y auditoría. Valida transiciones entre propuesta, aprobaciones, procesamiento y resultado. Un estado desconocido queda pendiente de conciliación. |

```mermaid
flowchart LR
    CHAT["Chat grupal o privado"] --> EVE["Agente Eve"]
    EVE --> DOM["Enrutador y reglas del acuerdo"]
    GUIA["Pago guiado en demo"] --> DOM
    DOM --> POLICY["Política de pago y privacidad"]
    POLICY --> MCP["MCP de belo con OAuth"]
    POLICY --> MOCK["Simulador de belo"]
    MCP --> LEDGER["Libro del hogar"]
    MOCK --> LEDGER
    LEDGER --> UI["Reparto, actividad y recibo"]
```

La ruta guiada se habilita únicamente con ambas cuentas simuladas. Para la operación real del pitch se configuró OAuth en la primera cuenta y el titular autorizó la transferencia en belo. En local, el proyecto usa el archivo del hogar. Con Postgres separa el estado por visitante y serializa los cambios de cada hogar. [Persistencia](../agent/agent/adapters/store.ts) · [Conexiones MCP](../agent/agent/connections)

## 5. Casos que afectan al resultado

- **Débito inesperado.** La política inspecciona `preview.debits` y frena la confirmación si incluye una moneda personal fuera de las autorizadas. El Juez evalúa el presupuesto por separado.
- **Confirmación por identificador.** Belo recibe `transactionId`. Nido guarda la cotización con cuenta, monto, moneda, destino y débitos para comprobar la autorización antes de confirmar.
- **Cotización vencida.** El pago grande pide primero el OK de la pareja. Si la cotización vence, se requiere otra vigente antes de pedir la autorización al titular.
- **Cambio durante un pago.** Quitar un destino requiere dos firmas. La política vuelve a revisar el acuerdo antes de cotizar o confirmar y bloquea las operaciones que hayan quedado fuera de sus reglas.
- **Rechazo o respuesta incierta.** Un rechazo o una expiración informados por belo se reflejan en el estado del gasto. Un resultado desconocido requiere consultar el estado antes de atribuirle un pago al hogar.
- **Duplicados y pausa.** La clave de duplicado incluye destino, monto, moneda y día UTC. Una pausa invalida cotizaciones y aprobaciones de pareja que todavía no se enviaron a belo. Una operación ya enviada conserva su seguimiento hasta que belo informe el resultado.
- **Liquidez de la cuenta.** El cupo de Nido expresa el compromiso del acuerdo. El saldo privado y la autorización final dependen de la cuenta de belo que va a pagar.

[Pruebas y alcance](./EVALS.md) · [Máquina de estados](../agent/agent/domain/state-machine.ts)
