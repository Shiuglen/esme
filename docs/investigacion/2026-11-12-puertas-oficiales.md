# Por qué puerta entra lo que la persona ya paga (12-nov-2026)

operador pidió conectar en Esme todas las suscripciones (Claude, ChatGPT, Grok y las demás) y las claves de API. Antes de construir se leyó lo que dice cada proveedor en su fuente primaria. Todo lo de esta página se leyó el 12-nov-2026 desde el PC de operador, porque la sesión en la nube no llega a varios de estos sitios. Lo que no se pudo leer está marcado.

Lo que sale de aquí vive en el código como datos: `app/src/main/conexiones/fichas.ts`. Cada puerta lleva su frase, su fuente y el día en que se leyó, y el panel las enseña en «Lo que permite…».

## La regla

Una suscripción no se «importa» copiando su token. Entra por una puerta que su proveedor abre:

1. **Su programa oficial** con el inicio de sesión de la persona. Esme lo lanza, no lo modifica y no ve la sesión.
2. **Su inicio de sesión para apps**, si el proveedor lo ofrece.
3. **Su clave de API**, que casi siempre se paga aparte.

Nunca un proxy que convierte una suscripción en API. Es lo que los proveedores prohíben con más claridad y lo que más cuentas cierra.

## Proveedor por proveedor

| Proveedor | Su programa oficial | Su inicio de sesión dentro de Esme | Su clave |
|---|---|---|---|
| Claude (Anthropic) | Sí: Claude Code sin modificar, con Pro, Max, Team o Enterprise | **No lo permite** | Sí, se paga aparte |
| ChatGPT (OpenAI) | Sí: Codex, con los planes que lo incluyen | **Sí, con condiciones** (ver abajo). Esme aún no lo usa | Sí, se paga aparte |
| Gemini (Google) | Sí: Gemini CLI con la cuenta de Google | **No lo permite** y avisa de que puede costar la cuenta | Sí, en Google AI Studio |
| Grok (xAI) | Sí: Grok Build, pensado para usarse desde otras apps | Solo abierto a OpenCode y Kilo Code; anuncia más | Sí, se paga por uso |
| GitHub Copilot | Sí: `copilot --acp`, en vista previa pública | No hay | No hay |
| Qwen (Alibaba) | Sí: Qwen Code, ahora con suscripción | No hay | Coding Plan de Alibaba |
| Z.ai (GLM Coding Plan) | Vale dentro de los programas que Z.ai admite. Esme aún no lo prepara | No hay | La del propio plan |
| Cursor, Kimi, Mistral | Sí (leído el 12-oct, sin releer hoy) | Sin mirar | Mistral, sí |

### Claude
- Fuente: https://code.claude.com/docs/en/legal-and-compliance
- Anthropic no deja que una app de terceros ofrezca el inicio de sesión de Claude.ai ni que encamine peticiones con las credenciales de un plan. Sí deja que la persona entre en Claude Code, sin modificar. Los límites del plan suponen un uso individual corriente.
- Lo que queda del plan: Claude Code lo cuenta en su salida (`rate_limit_event`, con estado, hora de renovación y a veces cuánto llevas). Fuente: https://code.claude.com/docs/en/agent-sdk/typescript. Esme lo lee al vuelo y no pregunta nada.
- **Comprobado con la cuenta de operador** (Claude Code 2.1.319, una pregunta mínima, 12-nov): el aviso llega en cada turno, nombra la ventana (`five_hour`) y trae además `unifiedWindows`, que no está en la documentación: la ventana de 5 horas y la de la semana, cada una con su fracción gastada (0,39 es un 39 %) y su hora de renovación. El lector lee las dos. También dice si se está gastando uso extra (`isUsingOverage`); Esme aún no lo enseña.

### ChatGPT
- Fuentes: https://developers.openai.com/codex/auth, https://developers.openai.com/siwc/quickstart, https://developers.openai.com/siwc/token-sharing-open-source y los «Sign in with ChatGPT Terms» de openai.com, en vigor desde el 4-nov-2026.
- Codex entra con el plan de ChatGPT (`codex login`). Es la puerta que Esme usa hoy.
- **OpenAI ofrece «Continuar con ChatGPT» a otras apps, con el plan de la persona.** Dice: «ChatGPT plan usage is available to all open-source partners and selected private clients». Para apps de código abierto que corren en el equipo de la persona hay guía pública. Para apps de pago o alojadas en remoto, un formulario de interés: https://openai.com/form/sign-in-with-chatgpt-interest/
- Lo que exige, y que marca a Esme:
  - **No se puede cobrar.** La persona debe poder usar su plan sin pagarle a la app ni subir a una versión de pago.
  - Las peticiones salen del equipo de la persona, o de una máquina remota que solo ella controla.
  - Prohibido crear varias cuentas, repartir uso, rotar cuentas o saltarse los límites de cualquier otra forma. Prohibido juntar, ceder, revender o compartir el uso de un plan. Prohibido usar el plan de una persona para atender a otra.
  - El uso en segundo plano pide consentimiento expreso.
  - Solo la app conectada: no se puede ofrecer como una API de uso general.
- Lo que queda del plan: Codex lo apunta en sus sesiones (`rate_limits`, con dos ventanas, su porcentaje y su hora de renovación). Fuente: `protocol.rs` de openai/codex. Esme lee solo el final de las sesiones recientes.
- **Sin comprobar:** el PC de operador no tiene Codex, así que el lector está probado contra la forma que publica OpenAI, no contra una sesión suya.

### Gemini
- Fuente: https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md
- Google dice que acceder a los servicios de Gemini CLI con software de terceros (pone de ejemplo usar su OAuth desde otra herramienta) incumple sus condiciones y es motivo de suspensión. Solo queda su programa oficial y la clave.

### Grok
- Fuentes: https://docs.x.ai/build/overview, https://x.ai/news/grok-opencode
- Grok Build es el programa oficial de xAI y se puede usar desde otras apps (`grok agent stdio`). Se entra con `grok login`.
- El inicio de sesión con la suscripción (SuperGrok o X Premium+) dentro de otra app solo está abierto a OpenCode y Kilo Code. xAI dice que vienen más.
- **Sin comprobar:** la página de Grok Build no enumera los planes; los nombres salen de las notas de xAI sobre OpenCode y Kilo.

### Qwen
- Fuente: https://github.com/QwenLM/qwen-code/blob/main/docs/users/configuration/auth.md
- La entrada gratis con Qwen OAuth ya no figura. Ahora es «Qwen Account with Subscription» (Plus o Pro de chat.qwen.ai) o la clave del Coding Plan de Alibaba. Esme decía «Qwen · tu cuenta»; ahora dice «Qwen · tu suscripción».

### GitHub Copilot y Z.ai
- Copilot: https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server. En vista previa pública.
- Z.ai: https://docs.z.ai/devpack/overview. El GLM Coding Plan vale dentro de los programas que Z.ai admite (Claude Code, Codex, OpenCode, Cline y otros), con ventana de 5 horas y semanal. Esme aún no lo configura sola.

### Lo que no se leyó
- El saldo de una clave. De OpenRouter sí se leyó después (https://openrouter.ai/docs/api/reference/limits): `GET /api/v1/key` devuelve el tope de esa clave si lo tiene (`limit`, `limit_remaining`, que es `null` si no hay tope), lo gastado hoy (`usage_daily`), lo gastado en total (`usage`) y si la cuenta es gratis (`is_free_tier`). **No da el saldo de la cuenta**, que es lo que la gente quiere saber; eso va por otro punto de su API que no se ha leído. Por eso el panel no enseña saldos todavía: con lo leído solo saldría el tope de la clave, que casi nadie pone.
- Cursor, Kimi y Mistral: sus fichas llevan la lectura del 12-oct.

## Lo que esto le pide a operador

1. **«Continuar con ChatGPT» es posible si el cliente de Esme es de código abierto**, o si OpenAI acepta a Esme por el formulario. El repositorio es privado hoy. Es una decisión de producto, no técnica.
2. **Nunca se podrá cobrar por usar el plan de ChatGPT dentro de Esme.** Lo que Esme cobre tiene que ser otra cosa: la memoria, el equipo, el ordenador en la nube.
3. **El relevo es entre proveedores, no entre cuentas del mismo.** Rotar dos cuentas de ChatGPT para esquivar el límite está prohibido con esas palabras. Pasar de Claude a ChatGPT cuando Claude se agota no lo está.
4. **El ordenador de Esme en la nube** encaja con OpenAI solo si es una máquina que controla esa persona. Ya era la decisión del 7-nov.

## Las librerías del panel

operador pidió librerías reales antes que piezas a mano. Se midió en npm el 12-nov:

| Para | Elegida | Las otras | Por qué |
|---|---|---|---|
| Iconos de proveedor | `@lobehub/icons-static-svg` 1.102.0 (MIT, 0 dependencias, 994 iconos) | `simple-icons` 16.37.0 (CC0, 16 MB), `@lobehub/icons` 6.15.0 (React, 10 MB), `@thesvg/icons` 4.0.5 (19 MB) | Tiene 33 de los 34 nombres que Esme necesita; `simple-icons` tiene 15. Son SVG sueltos: solo se empaquetan los 18 que se usan |
| Medidor de la ventana | `Meter` de `@base-ui/react` 1.9.0 (ya instalado) | `@radix-ui/react-progress` 1.2.1, `react-aria-components` 1.22.1, `@ark-ui/react` 5.40.0 (69 dependencias), `@tremor/react` 3.18.7, `@heroui/progress`, `@mantine/core` 9.8.0 | Es un medidor de verdad (`role="meter"`), no una barra de progreso de una tarea. No añade peso |
| Desplegable «Lo que permite…» | `Collapsible` de Radix (ya instalado) | | Ya estaba |
| Horas y plazos | `Intl` del navegador | | Sin dependencia |

No se consultó el registro de shadcn: desde la nube está bloqueado.

## Lo que puede ser un estándar

La ficha es un formato pequeño y declarativo: proveedor, puertas, estado de cada una, frase, fuente y fecha. Hoy vive en un fichero de TypeScript. Si se saca a JSON con su esquema, cualquiera puede proponer la ficha de un proveedor nuevo con su fuente, y otras apps pueden leerla. No existe nada así: cada herramienta lleva estas reglas escondidas en su código o no las lleva. Queda como propuesta, sin construir.
