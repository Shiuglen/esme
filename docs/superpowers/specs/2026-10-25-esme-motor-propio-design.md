# Esme, motor propio — diseño

> 25 oct 2026. Dirección del creador, en vivo: «Esme tiene que ser agente y todo: **no somos algo propio**», «hay que
> tener **disponibilidad**», «ser lo menos limitados posible». Hoy el Taller dirige motores ajenos (Claude Code, Gemini
> CLI, Qwen Code, OpenCode): cuando a uno se le acaba la cuota o la cuenta, el trabajo depende de otro ajeno. Esto hace
> que **Esme misma** trabaje.

## La idea en una línea

Un motor más del Taller —**Esme**— que no lanza ningún programa ajeno: su bucle de agente vive dentro de la app, habla
con **cualquier modelo de cualquier proveedor que tengas** (tus claves, lo gratis de OpenRouter, lo local) y trabaja en
la misma copia aislada que los demás.

## Por qué así (lo que ya existe y no se reinventa)

| Pieza | Dónde | Qué aporta |
|---|---|---|
| La interfaz de un motor | `taller.ts`: `SesionMotor` (`preguntar`, `cancelar`, `cerrar`, `configurar`) + eventos + permisos | El motor propio la implementa **dentro del proceso**: hereda el relevo, el consejo, la corrección en caliente, el desglose y su cascada, la herencia de tu mente, la copia aislada y los modos de acceso. Nada de eso se toca. |
| La disponibilidad | `taller.ts` → `preguntar`: ante la cuota agotada pasa a un gratis **de otro proveedor** (`gratisDeOtroProveedor`); ante un límite de ritmo, a otro gratis (`otroModeloGratis`); lo temporal se reintenta; si no queda nada, el relevo | El motor propio solo **anuncia sus modelos** (`opciones`, ids `proveedor/modelo`) y cambia de modelo en `configurar`: la cascada ya está hecha. |
| El bucle de agente | `chat.ts`: `streamText` del AI SDK 7 con herramientas; `bombear` (los errores del proveedor llegan como parte del flujo) | El mismo SDK y la misma lección: un error del proveedor se lanza tal cual para que el Taller lo clasifique (`fallos.ts`). |
| Los modelos | `providers.ts` (`makeModel`: 14 proveedores, compatibles con OpenAI incluidos) + el catálogo de models.dev (qué modelo admite herramientas, cuál es gratis) | La lista del motor: los que **admiten herramientas** y para los que tienes clave, lo gratis primero. |
| El entorno sin secretos | `sesion-acp.ts` → `entornoDelAgente` | Las órdenes del motor propio corren con el mismo entorno enjaulado que los motores ajenos. |

## Las piezas nuevas (`app/src/main/motor-propio/`)

1. **`herramientas.ts`** — las manos de Esme en la copia: `leer`, `listar`, `buscar`, `escribir`, `editar` y
   `ejecutar`. Todas **enjauladas en la copia** (una ruta que sale de ella, también por un enlace simbólico, se rechaza).
   Lo que escribe o ejecuta pide permiso por el canal de siempre (`alPedirPermiso` con su clase: el modo de acceso de la
   tarea decide qué se aprueba solo). Las órdenes, con tiempo máximo y salida recortada.
2. **`traductor.ts`** (puro) — las partes del flujo del SDK → los eventos del Taller: texto, pensamiento, cada
   herramienta con su título, clase y estado (`pending` → `completed`/`failed`), el uso acumulado y el error del
   proveedor.
3. **`sesion.ts`** — `abrirSesionPropia`: la `SesionMotor`. Guarda la conversación entre turnos (un turno se confirma
   solo si acaba bien: el reintento del Taller **no duplica tu mensaje**), cancela con `AbortSignal`, cambia de modelo
   en `configurar`.
4. **`modelos.ts`** (puro) — la lista que se anuncia: por cada proveedor con clave, sus modelos con herramientas; lo
   gratis primero; ids `proveedor/modelo`.
5. **Cableado** — `ipc-taller.ts`: Esme aparece en el registro de motores (lista si tienes algún proveedor útil) y el
   Taller recibe un `abrirSesion` que despacha: el motor `esme` → `abrirSesionPropia`; el resto → ACP.

## Invariantes

1. **Nada sale de la copia**: ni lectura ni escritura fuera de ella (jaula probada con `..`, rutas absolutas y enlaces).
2. **Nada actúa sin permiso** salvo lo que tu modo de acceso permite: la misma regla que los motores ajenos.
3. **Sin secretos en el entorno** de las órdenes (`entornoDelAgente`).
4. **Nunca de pago sin elegirlo tú**: la cascada automática solo pasa a gratis (la regla de `gratis.ts`).
5. **Un fallo del proveedor se dice**, no se traga (la lección de `bombear`).

## Plan de pruebas

Cada pieza con TDD y sin red: las herramientas en una carpeta temporal (jaula, permisos, tiempo máximo); el traductor
con flujos sintéticos; la sesión con un `correr` falso (conversación entre turnos, reintento sin duplicar, cancelar,
cambio de modelo, error del proveedor); y **una tarea entera del Taller** con el motor propio y un modelo falso: relevo,
desglose y permisos funcionando con Esme como con cualquier otro.

## Después (no en esta vuelta)

- `recordar`: que Esme consulte tu mente **a mitad de la tarea** (hoy la recibe al empezar, por la herencia).
- Su propia cara en el Taller (el bichito de la casa trabajando) y el selector de modelo con su catálogo.
- Prueba real con tus claves: la hace la app, no yo (no toco secretos).
