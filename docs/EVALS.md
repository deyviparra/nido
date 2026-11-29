# Nido · Evals automáticas (25/25)

```bash
cd agent && npm run eval
```

Son pruebas **determinísticas**: no llaman a un modelo ni a belo real. Corren sobre una base de datos temporal, así que nunca tocan `data/nido-db.json`. Las primeras 10 prueban el núcleo como funciones puras. Las otras 15 son de integración y pasan por la policy real de belo, el store de cotizaciones y el ledger.

Resultado actual: **25/25 aprobadas**.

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
| 16 | Sin identidad autenticada no se accede a cuentas ni se aprueba nada. |
| 25 | Regresión: el ledger no modifica objetos que una tool ya devolvió. |

## Datos de la demo

| # | Qué verifica |
|---|---|
| 22 | Los datos de demo siguen el reparto firmado y el próximo pago le toca a la cuenta real. |
| 23 | El destino real de prueba se carga por variable de entorno con un límite chico. |
| 24 | El reinicio de la demo conserva el acuerdo firmado; el reinicio completo vuelve al onboarding. |

## Qué no cubren

Las evals prueban las reglas y la integración en código. No evalúan la calidad de las respuestas del modelo ni la interfaz. La operación real con belo se probó a mano: es la que aparece en el video.
