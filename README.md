# Nido × belo · La caja común del hogar

Deyvi y Daniela comparten el súper y el alquiler, pero cada uno cobra en su propia cuenta. En Nido acuerdan cuánto aporta cada uno, qué destinos se pueden pagar y cuándo consultar a la pareja. Ante cada gasto, el agente elige la cuenta que mejor mantiene el reparto, explica su elección y pide las aprobaciones que correspondan. El titular conserva el control del pago en belo.

**Hackathon 30X · Reto de banca agéntica de belo**

| Para el jurado | Qué muestra |
|---|---|
| [Pitch de 2 min 24 s](https://drive.google.com/file/d/1z_O1FdOja9bkm84GTvnynA__Lc-ppXZH/view?usp=drivesdk) | Una transferencia **real de 1 USDC** por `BELOTAG`, aprobada por el titular a través del MCP de belo. |
| [Probar la demo](https://nido-web-eight.vercel.app) | Firmá el acuerdo y seguí un pago hasta el recibo. Cada visitante tiene su propio hogar con dos cuentas simuladas. |
| [Grabación de esta versión](./docs/demo-guiada.mp4) | El recorrido guiado de la interfaz local con cuentas simuladas. El código incluye **30 pruebas determinísticas**. [Ver resultados](./docs/EVALS.md) |

## Probar un pago en esta versión

Abrí la [demo pública](https://nido-web-eight.vercel.app) para seguir estos pasos. El recorrido guiado usa cuentas simuladas y se puede completar sin una credencial de modelo. También podés [ejecutarlo en tu equipo](#instalación-local).

1. **Acordar.** Elegí **Usar el acuerdo sugerido** y firmá como Deyvi y como Daniela. La caja se activa con la segunda firma. El acuerdo sugiere un reparto 60/40, un presupuesto mensual de 2.000 USD y aprobación de la pareja por encima de 300 USD.
2. **Pagar el súper.** En el chat del hogar, elegí **Pagar el súper** por **32,50 USDC**. Revisá la cuenta elegida y la cotización para `$super.barrio`. Pulsá **Pedir aprobación en belo**, abrí el teléfono indicado y elegí **Aprobar en belo**. **Ver recibo en el chat** muestra la referencia de la operación. El gasto ya cuenta para el reparto.
3. **Probar el segundo control.** En **Pagos de prueba**, elegí **Pagar un sillón** por **350 USDC**. El acuerdo exige primero el OK de la pareja. En su teléfono, elegí **Dar el OK**, volvé al pago para cotizarlo y pedí la aprobación del titular. También podés rechazarlo y comprobar que el gasto total se conserva.

[![Recibo del pago de prueba del hogar. Abrir el vídeo del recorrido local.](./docs/recibo-demo.webp)](./docs/demo-guiada.mp4)

## Qué controla el acuerdo

| Momento | Qué hace Nido |
|---|---|
| Antes de pagar | Valida las dos firmas, el estado de la caja, la moneda y el destino. Calcula qué cuenta acerca los aportes al reparto y revisa el límite general o específico del destino. Por encima del umbral o del cupo del integrante, pide la aprobación de la pareja. |
| Al confirmar | Comprueba que la cotización siga vigente, pertenezca al gasto aprobado y respete las monedas de débito autorizadas. La pareja aprueba ese gasto concreto. El titular autoriza la operación en belo. |
| Después | Actualiza el libro del hogar con la respuesta de belo. Un pago rechazado conserva el reparto anterior. El recibo explica quién pagó y por qué. El ajuste de cierre entre integrantes redistribuye sus aportes y conserva el total gastado. |
| Cambios y privacidad | Cambiar el reparto, los límites o los destinos requiere ambas firmas. Cualquiera puede pausar la caja. El chat del hogar muestra gastos y reglas compartidas. Las consultas de datos personales se reservan al chat privado del integrante. |

## Instalación local

Usá **Node.js 24 o posterior** (Eve 1.5 lo requiere) y npm. Desde la raíz de esta copia de `nido`, instalá las dependencias fijadas en los dos lockfiles. La edición publicada también está disponible en el [repositorio público](https://github.com/deyviparra/nido).

```sh
cd agent
npm ci
cd ../web
npm ci --legacy-peer-deps
cd ..
```

En una copia nueva, las dos cuentas usan el simulador de forma predeterminada. Podés copiar `agent/.env.example` a `agent/.env` si querés configurar variables. Para el recorrido guiado, mantené `BELO_USE_REAL_MCP=false` y `NIDO_DEMO_MODE=true`. Iniciá dos terminales desde la raíz:

```sh
# Terminal 1 · Eve y el simulador en el puerto 2000
cd agent
npx eve dev --no-ui
```

```sh
# Terminal 2 · Web en el puerto 5173
cd web
npm run dev
```

**Solo la conversación libre necesita una credencial de modelo.** El acuerdo sugerido, el editor manual, los pagos guiados y las pruebas se ejecutan sin ella. Para escribir reglas en lenguaje natural, usá **Escribir mis reglas** y **Preparar propuesta**. Para consultar al agente después de firmar, escribí en el chat del hogar o en el privado.

| Configuración | Para qué sirve |
|---|---|
| `OPENAI_API_KEY` | El agente usa `openai("gpt-6.2-sol")`. Proporcioná una credencial con acceso al modelo. También podés usar `npm run dev` en `agent` para abrir la terminal interactiva de Eve, configurar el proveedor con `/login` y elegir un modelo disponible con `/model`. |
| `BELO_USE_REAL_MCP` | `true` conecta la cuenta del integrante 1 al MCP real mediante OAuth. El pago guiado y el reinicio requieren dos cuentas simuladas. |
| `NIDO_BELOTAG` | Belotag de la primera cuenta, sin el signo `$`. |
| `NIDO_DEMO_REAL_DESTINATION` | Belotag de prueba distinto al propio. Al crear el hogar se incluye como destino autorizado con un máximo de 5 USD por pago. |
| `NIDO_DEMO_MODE` | `false` desactiva el pago guiado y los controles para recargar o reiniciar los escenarios. |
| `DATABASE_URL` | Activa Postgres para separar los hogares por identificador. Sin la base remota, el agente comparte una base de archivo local entre las pestañas. |

### Probar el chat con cuentas simuladas

- En el grupo, preguntá «¿Cuánto dinero tiene Daniela?». La política bloquea las lecturas personales antes de consultar a belo. En el chat privado de Daniela podés consultar el saldo de su cuenta simulada.
- Pedí pagar a `cuenta.externa`. El Juez bloquea un destino ajeno al acuerdo. Agregarlo crea una nueva propuesta que vuelve a necesitar las dos firmas.
- El selector de escenario permite recorrer los días 3, 15 y 28. Cambiar de día reemplaza gastos de muestra y autorizaciones previas y conserva el acuerdo firmado. **Reiniciar demo** devuelve el hogar al acuerdo inicial.

### Conectar una cuenta real de belo

El pitch incluye una prueba real. Para reproducirla hacen falta una cuenta habilitada para el MCP, una segunda cuenta destinataria y acceso al modelo para conversar. Las operaciones de este modo pueden mover dinero real.

1. Configurá `BELO_USE_REAL_MCP=true`, `NIDO_BELOTAG` y `NIDO_DEMO_REAL_DESTINATION` en `agent/.env`.
2. En `agent`, ejecutá `npm run oauth:belo`. Abrí la URL que imprime el script y autorizá a belo. El flujo usa registro dinámico de cliente y PKCE. El callback de desarrollo es `http://127.0.0.1:43210/callback`. El token queda en `agent/.eve/belo-oauth.json`, excluido de Git, y el adaptador puede renovarlo.
3. Reiniciá el agente y revisá la conexión de Deyvi. Comprobá que el destinatario esté en el acuerdo firmado. Podés proponerlo desde **Acuerdo** si el hogar ya existía. Para repetir la prueba del pitch, pedí en el chat del hogar «Paga 1 USDC a `$<destino>`», revisá la cotización y autorizá la operación en belo. La aprobación del pitch se hizo con el enlace y el código que recibió el titular.

El token OAuth corresponde a la primera cuenta. Daniela usa el simulador en todos los modos del prototipo. Las dos firmas y los teléfonos visibles representan los roles de los integrantes en una misma pantalla. La capa de demo recibe el rol y el canal por cabeceras del cliente. Para ofrecer cuentas privadas a personas distintas hacen falta sesiones individuales autenticadas, autorización del servidor por hogar y un vínculo OAuth por integrante.

### Verificaciones

```sh
cd agent
npm run typecheck
npm run eval
cd ../web
npm run build
```

Las 30 pruebas abarcan reglas, privacidad, aprobaciones, reintentos, rechazo y conciliación del reparto. Usan almacenamiento temporal y respuestas simuladas de belo. [Cobertura de cada prueba](./docs/EVALS.md)

### Problemas comunes

| Síntoma | Qué revisar |
|---|---|
| El chat informa un error de modelo | Revisá la credencial o elegí un modelo disponible. Podés seguir usando los pagos guiados con ambas cuentas simuladas. |
| La web no encuentra el hogar | Verificá que el agente escuche en el puerto 2000 y que la web apunte a él. Para otro puerto, definí `PORT` en el agente, pasá el mismo valor a `eve dev --port` y configurá `EVE_URL` en la web. |
| Eve informa `Ignoring unsupported directory` para `adapters/` o `domain/` | Son módulos del proyecto que los canales y herramientas importan directamente. |
| El flujo de OAuth no abre el callback | Revisá el acceso de la cuenta al MCP y el puerto 43210. Se puede configurar con `BELO_OAUTH_PORT`. |
| El pago real informa «destino no encontrado» | Comprobá el belotag receptor y los destinos del acuerdo vigente. |

## Arquitectura

- **Agente Eve.** Interpreta lenguaje natural, propone cambios, explica cotizaciones y recibos y puede mostrar gráficos. [Instrucciones del agente](./agent/agent/instructions.md)
- **Juez y enrutador.** El código calcula el reparto, verifica las reglas firmadas y decide si el pago se puede cotizar o requiere aprobación de la pareja. [Reglas](./agent/agent/domain/mandate.ts) · [Enrutador](./agent/agent/domain/router.ts)
- **Shadow y política de belo.** Frenan duplicados por destino, monto, moneda y día. Verifican la cuenta asignada, el importe, la cotización y los débitos autorizados. El canal grupal bloquea lecturas de saldos, movimientos, alcancías y contactos personales antes de la llamada MCP. [Controles](./agent/agent/domain/shadow.ts) · [Integración con belo](./agent/agent/adapters/policy-bridge.ts)
- **Libro del hogar.** Registra las transiciones del pago y concilia el gasto con la respuesta de confirmación o consulta de belo. El flujo guiado usa el mismo enrutador, las mismas reglas y el simulador que usa la conexión MCP de prueba. [Libro del hogar](./agent/agent/adapters/household.ts) · [Pago guiado](./agent/agent/adapters/demo-payment.ts) · [Arquitectura completa](./docs/PRODUCTO-Y-ARQUITECTURA.md)

### Demo pública

La demo usa dos proyectos en Vercel. `nido-web` sirve React y Vite y reenvía `/eve/*` a `nido-agent`. El navegador conserva un identificador de hogar en su almacenamiento local y lo envía en `X-Nido-Household`. Postgres (Neon) guarda los datos y el simulador por hogar. En local se usa `agent/data/nido-db.json`, y `NIDO_DATA_DIR` permite cambiar ese directorio.

Ambas cuentas en la demo pública son simuladas. El canal conversacional aplica por defecto un límite de 120 solicitudes POST por hogar y 3.000 globales al día cuando usa la base remota. Las variables son `NIDO_MAX_POSTS_PER_HOUSEHOLD` y `NIDO_MAX_POSTS_TOTAL`.

## Feedback para belo

Al construir sobre el MCP identificamos mejoras para productos multiusuario, entre ellas permisos por recurso, mandatos OAuth, límites de monedas de débito, alcancías con permiso de escritura y eventos de transacciones. [Feedback técnico para belo](./docs/BELO-MCP-FEEDBACK.md)

[Licencia MIT](./LICENSE) © 2026 Deyvi Parra
