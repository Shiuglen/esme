# Esme como agente ACP — diseño (pendiente de tu aprobación)

> 25 oct 2026, de noche. Capacidad #2 del mapa (`docs/investigacion/2026-10-25-capacidades-mineadas.md`), mineada de
> `opencode-sdk` y `agent-grok`: **Esme en todas partes**. Escrito mientras dormías; **no se ha expuesto nada**: esto es
> una puerta hacia fuera (otros programas pondrían trabajo en el Taller, que ejecuta código) y la decides tú.
> Lo único construido es la Fase 0, pura y sin red.

## Qué es y para qué

ACP (Agent Client Protocol) es el idioma en que los **editores** (Zed, JetBrains, Neovim…) hablan con agentes de código.
Hoy Esme lo habla **como cliente**: manda trabajo a sus motores (Claude, Gemini, Qwen…). Ser **agente** ACP es lo contrario:
que desde tu editor le escribas a Esme como a cualquier agente, y que detrás responda **toda Esme** —tu mente, su Taller,
el consejo antes de aplicar, el relevo entre motores—. Ningún editor tiene hoy un agente con memoria propia del usuario.

## Lo que ya existe (y no se reinventa)

| Pieza | Dónde | Qué hace |
|---|---|---|
| Puerta MCP | `daimon/gate.py` | memoria (`recall`, `remember`, `feedback`), navegador y REA para otras IAs |
| Agent Card (A2A) | `daimon/agent_card.py` → `/.well-known/agent-card.json` | pública, solo capacidades: cómo otro agente descubre a Esme |
| Puerta del Taller | `daimon/taller_cola.py` + rutas en `daimon/server.py` | `POST /taller/encargo` encola; **nunca crea una tarea**; tú apruebas en la app; 24 h de vida; 5 por hora; lo aceptado corre con acceso limitado y **sin credenciales** |
| Guardián del cerebro | `daimon/server.py` | solo loopback (127.0.0.1:47321); en cada petición, **token** Bearer + **Origin** y **host** permitidos (401/403 si no) |

La conclusión de mirar todo esto: **Esme ya tiene la puerta segura**. El agente ACP no necesita una puerta nueva: necesita
ser un cliente más de la que ya existe.

## La propuesta: `esme-acp`, un adaptador fino

```
 tu editor (Zed…) ──stdio · ACP──► esme-acp ──HTTP loopback · token──► cerebro de Esme (127.0.0.1:47321)
                                                                          │  POST /taller/encargo (cola)
                                                                          ▼
                                     la app (Electron) ◄── tarjeta «encargo de fuera» ── tú apruebas ── Taller
```

- **`esme-acp`** es un proceso pequeño que lanza el editor, como lanza cualquier agente ACP. Habla ACP por stdio con
  `AgentSideConnection` (el mismo SDK, `@agentclientprotocol/sdk`, que Esme ya usa del lado cliente).
- Del otro lado es **un cliente de la puerta del Taller**: cada mensaje del editor se vuelve un encargo en la cola.
- **No ejecuta nada. No crea tareas. No guarda el token en disco**: lo lee de `ESME_TOKEN`, que el editor le pasa en su
  configuración. Esme te da esa configuración lista para copiar, como ya hace hoy con la entrada MCP.

## Fases

### Fase 0 — la traducción, pura y sin red (✅ construida esta noche)

`app/src/main/esme-acp/traduccion.ts`, con TDD:
- **`encargoDesdePrompt`**: aplana el prompt ACP en el texto de un encargo. Texto tal cual; enlaces a ficheros como
  referencia; recursos con texto incluidos como contexto, y si no caben, citados por su ruta; imágenes y audio
  **mencionados** (la puerta aún no los lleva) en vez de perderse en silencio. Aplica **los mismos topes y los mismos
  mensajes** que la cola (`Con más detalle: mínimo 20 caracteres.`, `Encargo de más: hasta 20000…`), para que lo que el
  cerebro rechazaría se diga antes y con las mismas palabras. Un matiz, más estricto que la cola a propósito: el mínimo se
  mide sobre **tu orden**, no sobre el contexto añadido; la ruta del proyecto no convierte un «hazlo» en un encargo.
  Origen `acp:<editor>` y el proyecto abierto en el editor.
- **`actualizacionDeEncargo`**: traduce la vida del encargo (pendiente → aceptado · rechazado · caducado · rechazo de la
  puerta) a lo que el editor muestra y al `stopReason` de ACP: el turno solo sigue abierto mientras espera tu decisión.

### Fase 1 — encargar desde el editor (necesita tu aprobación)

- `esme-acp` de verdad: `initialize` (sin métodos de entrada: la autenticación es el token del entorno), `newSession`,
  `prompt` → `POST /taller/encargo` → espera tu decisión (la cola o el bus `/events`) → informa y cierra el turno.
- En Ajustes: interruptor **«Usar Esme desde tu editor»**, **apagado por defecto**, y **«Copiar configuración»** para Zed y
  JetBrains.
- La tarjeta del encargo en la app dice **de dónde viene** («desde Zed», y el proyecto).

### Fase 2 — pregúntale a tu mente desde el editor

Preguntas que no son tareas, respondidas con tu memoria sin pasar por el Taller. Necesita una ruta nueva **de solo
lectura** (sin herramientas, sin ejecutar nada) tras el mismo guardián. Diseño propio antes de construirla.

### Fase 3 — agente completo en tu editor

Esme trabajando en el proyecto abierto con las capacidades del cliente ACP (ficheros, terminal), y **cada acción pidiendo
permiso en el editor**. Diseño propio.

## Seguridad: invariantes que ninguna fase rompe

1. **Solo loopback**; token + Origin + host en cada petición (heredado del guardián).
2. **Ninguna tarea sin tu aprobación** en la app (heredado de la cola: la puerta nunca crea tareas).
3. **5 encargos por hora**; la puerta llena se dice, no choca en silencio (heredado).
4. Lo aceptado corre con **acceso limitado y sin credenciales** (heredado).
5. `esme-acp` **nunca escribe el token en disco**; se puede rotar desde la app.
6. Lo que llega del editor es un **dato** para que decidas: la tarjeta lo enseña tal cual, con su origen. Si trae
   instrucciones escondidas, las ves tú antes de que nada corra.
7. **Apagado por defecto.**

## Plan de pruebas

- **Fase 0**: unitarias puras, incluidas las fronteras de la cola (19 y 20 caracteres, 20 000), los bloques que no son
  texto, los recursos que no caben y el origen.
- **Fase 1**: integración con un cliente ACP falso (`ClientSideConnection`) contra `esme-acp` en un par de streams en
  memoria, y la cola real del cerebro en un directorio temporal (sin la app): prompt → encargo pendiente → aceptado /
  rechazado → `stopReason` correcto. Sin token, o con un Origin ajeno, la puerta da 401/403 y `esme-acp` lo dice claro.
- **Manual**: Zed con la configuración copiada.

## Preguntas para ti (antes de la Fase 1)

1. **¿Qué editor primero?** Zed habla ACP de serie; JetBrains también.
2. **¿Cuándo termina el turno del editor?** Al aceptar («Esme lo está haciendo; síguelo en la app»), que es lo simple y
   seguro, o al acabar la tarea, devolviendo resumen y diff al editor (necesita que la app le diga al cerebro qué tarea
   creó; es más trabajo, pero se siente mágico).
3. **¿Encargos por proyecto?** ¿La tarjeta debe distinguir de qué proyecto del editor viene cada uno?
