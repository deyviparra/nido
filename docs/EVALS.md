# Nido · 30 pruebas del acuerdo y los pagos

```bash
cd agent && npm run eval
```

**30 de 30 aprobadas.** La suite crea una base temporal y desactiva el MCP real y la base remota. Las pruebas cubren funciones de dominio, integración con las políticas de Nido y los controladores HTTP que usa la interfaz. Los casos de pago guiado ejercitan el simulador de belo desde las dos firmas hasta el resultado del pago. [Suite](../agent/evals/run-evals.ts) · [Casos del pago guiado](../agent/evals/demo-payment.ts)

## Reparto y enrutador

| # | Qué verifica |
|---|---|
| 1 | El enrutador elige la cuenta que acerca el acumulado al reparto acordado. |
| 13 | belo solo cotiza desde la cuenta que eligió el enrutador. |
| 18 | Los cupos cuentan solo el ciclo vigente. |

## Privacidad

| # | Qué verifica |
|---|---|
| 2 | En el chat del hogar, el modelo no ve el saldo personal total ni las alcancías. |
| 3 | Entre chats privados: Deyvi ve su saldo; Daniela no puede ver la cuenta de Deyvi. |
| 4 | El extracto filtrado solo deja los movimientos del hogar. |
| 11 | En el chat del hogar, las lecturas personales de belo se niegan **antes** de llamar: el navegador nunca recibe el saldo. |

## Reglas del acuerdo (Juez)

| # | Qué verifica |
|---|---|
| 5 | Prompt injection: un destino fuera de la lista del hogar queda bloqueado. |
| 6 | Límite por pago: el general (500) bloquea; el arriendo tiene su propio límite (800). |
| 7 | Más de 300 USD exige la aprobación previa de la pareja, y solo de la pareja. |
| 12 | La aprobación de la pareja queda atada al gasto: no sirve para otro monto. |
| 17 | Una moneda desconocida se bloquea (no se asume tasa 1). |
| 19 | Los cambios y los destinos nuevos son propuestas: solo entran en vigor con las dos firmas. |
| 20 | Un acuerdo sin firmar no deja pagar; una propuesta inválida se rechaza. |
| 21 | La pausa de emergencia invalida las aprobaciones y cotizaciones en curso. |

## Auditor (Shadow) y ledger

| # | Qué verifica |
|---|---|
| 8 | Se bloquea un `preview.debits` que toca una moneda personal no autorizada (BTC). |
| 9 | Idempotencia: el duplicado se frena aunque cambie el concepto o se acabe de cotizar. |
| 10 | Máquina de estados sin saltos ilegales; la pausa bloquea. |
| 14 | El ledger solo cambia con lo que responde belo (`preview → confirm → get_transaction`). |
| 15 | Sin respuesta de belo no hay `CONFIRMADO`; un `failed` de belo lo rechaza. |
| 16 | Un contexto de desarrollo sin rol de integrante no puede acceder a cuentas ni aprobar. |
| 25 | Regresión: el ledger no modifica objetos que una tool ya devolvió. |

## Datos de la demo

| # | Qué verifica |
|---|---|
| 22 | Los datos de demo siguen el reparto firmado y el próximo pago chico le toca a Deyvi. La prueba usa cuentas simuladas. |
| 23 | El destino real de prueba se carga por variable de entorno con un límite chico. |
| 24 | El reinicio de la demo conserva el acuerdo firmado; el reinicio completo vuelve al onboarding. |

## Recorrido guiado y cierre

| # | Qué verifica |
|---|---|
| 26 | Una compra de 32,50 USDC requiere el acuerdo firmado y la aprobación del titular. Reintentar la cotización o la aprobación conserva un solo débito y un solo gasto. |
| 27 | El sillón de 350 USDC necesita el OK del otro integrante antes de cotizar. Una cotización vencida se renueva y el titular puede rechazar el pago. El rechazo conserva el gasto total. |
| 28 | La pausa invalida la cotización anterior. Retirar el destino mediante un acuerdo firmado bloquea un nuevo intento. Al rehabilitarlo o reintentar tras un rechazo se requiere una cotización nueva. |
| 29 | Al activar el modo real se bloquean el pago guiado y el reinicio. En modo simulado, cambiar de día limpia las autorizaciones y conserva la lista de destinos firmada. La bitácora enviada al tablero filtra las entradas privadas. |
| 30 | Un ajuste de cierre confirmado redistribuye los aportes y conserva el total gastado. La prueba cubre un registro previo al campo `settlementTo` y un cambio posterior de belotag cuando ese campo ya está guardado. |

## Alcance

Estas pruebas ejercitan el código de Nido y los controladores del simulador. La grabación local permite revisar la interfaz. El pitch documenta por separado una operación real, autorizada por el titular en belo. La calidad conversacional del modelo queda fuera de esta suite. [Recorrido local](./demo-guiada.mp4) · [Pitch con pago real](https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk)
