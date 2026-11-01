# Esme v1 para colaboradores: una interfaz nueva y las plantillas como capacidades (31 oct 2026)

> Encargo de operador (31-oct): «el diseño sigue pegado a la Esme de siempre». Ventanal cambió la **piel**; la
> **estructura** (un muelle con secciones fijas y una portada de panel) seguía siendo la de octubre. Esta spec rompe
> la estructura. Alcance de este hilo: **(a) la interfaz nueva** y **(b) las plantillas como capacidades**, a nivel de
> diseño y de modelo. El inicio de sesión y la app de versiones («tipo DEP») los lleva otro hilo; el inventario de
> aplicaciones y la segunda pasada a X, otro. Aquí solo se citan donde se tocan.

## 1. Tres modelos de interfaz, radicalmente distintos

No son tres pieles: son tres respuestas distintas a «¿qué es Esme cuando la abres?». Los tres enseñan el mismo día de
trabajo (dos plantillas: *Auditoría ofensiva* y *Despacho*), para comparar la interfaz y no el contenido. Prototipos en
el laboratorio: `?pieza=v1&dir=oficio|mesa|bandeja&plantilla=hacker|abogada`. Código en
`app/src/renderer/laboratorio/v1/`. Capturas en `docs/vision/v1/`.

| | **Oficio** | **Mesa** | **Bandeja** |
|---|---|---|---|
| Qué es Esme | un puesto de trabajo que monta la plantilla | un espacio físico con objetos | una correspondencia ordenada por lo que pide de ti |
| Dónde está Esme | en la **muesca** de arriba: su estado y la barra de órdenes | en la hoja en blanco | en la barra ⌘K y en el margen |
| Los agentes | un equipo con puesto, cada uno con su aparato | aparatos encima de la mesa | anotaciones al margen |
| Lo que espera tu decisión | tarjetas arriba de «Hoy» | hojas en la bandeja de entrada | una tarjeta dentro del documento |
| De quién es la estructura | **de la plantilla** (secciones, paleta, agentes, órdenes, memoria) | de Esme | de Esme |
| Teclado / uso diario | muy bueno (⌘K, `/`, secciones) | pobre (arrastrar) | muy bueno |
| Pantalla pequeña | bien (el rail se pliega) | mal (lo espacial no cabe) | bien |
| Familia de tus guardados | D (objetos y láminas) + la muesca de lo no visual | D + F (objetos con peso, física) | E (pulido técnico) + el «inbox por demanda» de Deska |

### La elegida: **Oficio**, con lo mejor de las otras dos

1. **Es la única en la que la plantilla ES la interfaz.** Con Oficio, instalar «Despacho» o «Auditoría ofensiva» cambia
   las secciones, la paleta, los agentes, las órdenes y lo que se sabe; las capturas lo enseñan: la misma app parece dos
   productos. Es exactamente el encargo (b), y es lo que nadie hace: Claude Code, Cursor o Deska tienen *una* interfaz
   para todos.
2. **Sirve para trabajar a diario.** «Hoy» ordena por lo que pide de ti (lo de Bandeja, que también es la práctica del
   *inbox por demanda* de Deska); las decisiones son tarjetas con sus botones (la «aprobación como objeto»); y la barra
   de órdenes vive en la muesca, con el estado de Esme al lado.
3. **Escala a colaboradores.** El equipo humano está arriba a la derecha; cada colaborador puede tener otro oficio en la
   misma mente de equipo.
4. **Lo que no se pierde de las otras.** De **Bandeja**, la vista de documento: es lo que se ve al pulsar «Abrir» en un
   asunto (los agentes escriben en él y anotan al margen). **Mesa** queda como **vista que una plantilla puede aportar**
   (`views`), para quien quiera trabajar así; no es la casa porque lo espacial no aguanta el día a día ni el móvil.
5. **Rompe con lo anterior de verdad**: no hay muelle, ni portada de panel, ni red neuronal, ni «secciones de Esme». Lo
   que sobrevive son piezas probadas (el Taller, la mente, los aparatos de Lámina, el motor de pieles), ahora al
   servicio del oficio.

## 2. La anatomía de Oficio

```
┌ muesca ─────────────────────────────────────────────────────────────────────────────┐
│ [● Despacho ▾]        [● Pide algo, o escribe / …   2 te necesitan · 1 en marcha]  JS AN │
├ rail ──────┬ centro ─────────────────────────────────────────────┬ equipo ─────────────┤
│ Hoy        │ Hoy                                                 │ Tu equipo           │
│ Expedientes│  TE NECESITA · 2   [tarjeta con sus botones]        │  [aparato] Pasante  │
│ Plazos     │  EN MARCHA · TERMINADO · QUIETO  (filas)            │  …                  │
│ Escritos   │                                                     │ Lo que ya sabe      │
│ …          │                                                     │  [3 recuerdos]      │
│ [plantilla]│                                                     │                     │
└────────────┴─────────────────────────────────────────────────────┴─────────────────────┘
```

- **Muesca** (arriba, fija): a la izquierda, el selector de oficio (la plantilla activa; cambiar de oficio es cambiar de
  plantilla). En el centro, **Esme**: su punto vivo (respira solo cuando trabaja), la barra de órdenes (texto libre o
  `/` para las órdenes de la plantilla) y la cuenta de lo que te necesita. A la derecha, las personas del equipo.
- **Rail** (izquierda): las secciones **de la plantilla**, con su cuenta. Abajo, la ficha de la plantilla (cuántos
  agentes, órdenes y cosas sabidas) y «Cambiar de oficio».
- **Centro**: la sección. «Hoy» siempre existe y siempre manda: *te necesita* → *en marcha* → *terminado* → *quieto*.
  Abrir un asunto es su documento (lo de Bandeja).
- **Equipo** (derecha): los agentes de la plantilla con su aparato y su frase de ahora, y lo que la plantilla trae
  sabido. Se pliega en pantallas estrechas.
- **Reposo**: cero fotogramas. Solo respiran el punto de Esme y los pilotos de lo que trabaja (y nunca con «menos
  movimiento»).

## 3. Plantillas como capacidades

Una plantilla deja de ser una piel: es **un oficio entero** que se instala. Trae:

| Qué trae | Punto del kit v2 (`module.yaml` v2) | Cómo se ve en Oficio |
|---|---|---|
| su interfaz | `themes` (la piel) + **`oficio`** (nuevo, ver abajo) + `views` de los paquetes que usa | paleta, letra, rail y secciones |
| sus herramientas | `tools` (MCP o código) y `skills`, en paquetes | en las órdenes y en las sesiones de sus agentes |
| sus agentes | `agents` (+ `teams`) | la columna «Tu equipo» |
| sus prompts | `tasks` (con `inputs`) y `commands` | la barra `/` de la muesca |
| sus rutinas | `routines` | «Quieto» en Hoy, con su próxima vez |
| su memoria | `memory` en paquetes + recuerdos de partida | «Lo que ya sabe»; entran en la mente con su procedencia |
| sus ajustes | `settings` (`rumbo`, `budget_usd_per_day`…) | el rumbo de Esme mientras ese oficio está activo |
| sus permisos | `permissions` con alcance | se piden al instalar, como hoy en la Tienda |

**Lo que falta en el kit, y se propone** (PR aparte en `Shiuglen/esme-platform`, sobre la rama de paquetes v2): una clave
de datos `oficio` en las plantillas, porque hoy `settings` solo admite texto y número y una plantilla no puede declarar
sus secciones:

```yaml
oficio:
  piel: "esme.casa.piel-despacho"     # un `themes` de un paquete que la plantilla usa
  secciones:                          # en orden; «hoy» es obligatoria y va primera
    - { id: hoy,          nombre: "Hoy" }
    - { id: expedientes,  nombre: "Expedientes", vista: "esme.casa.carpetas/lista", filtro: "expediente" }
    - { id: plazos,       nombre: "Plazos",      vista: "esme.hoy/plazos" }
    - { id: escritos,     nombre: "Escritos",    vista: "esme.tareas", filtro: "escrito" }
  ordenes: [ "tarjetas", "burofax" ]  # ids de `commands` de la plantilla o de sus paquetes
```

Reglas (las mismas del kit): solo datos (respeta la regla 1: la plantilla no trae código); `vista` nombra una vista de un
paquete de `uses` o una vista de casa (`esme.hoy`, `esme.tareas`, `esme.memoria`, `esme.terminal`, `esme.lienzo`); `hoy` es obligatoria;
un id no se repite; lo que se nombra existe.

**Instalar una plantilla** (diseño): en la Tienda, la ficha enseña **la captura de su oficio** (como las de este
documento), lo que trae en la tabla de arriba y los permisos con su alcance. «Probar» la viste en vivo sin instalar nada
(como el ensayo de pieles); «Instalar» resuelve sus `uses` con el candado del kit y pide los permisos. Un colaborador
puede tener varios oficios y cambiar con el selector de la muesca.

Plantillas de casa para la v1: **Esme** (general: Hoy, Tareas, Memoria, Terminal), **Auditoría ofensiva** y **Despacho**.
La de auditoría lleva en su descripción y en su rumbo que es **solo con permiso firmado** (alcance en «Lo que ya sabe»).

## 3b. Instalar una plantilla es componerla, nunca un bloque cerrado (decisión de operador, 31-oct)

Toda plantilla se integra **como quiera cada persona**. La instalación (F4) nace en capas:

1. **La original queda intacta.** Lo que se instala de la Tienda (el manifiesto del kit con su versión y su huella) no se
   edita nunca; es la capa de abajo.
2. **Encima, la capa del usuario.** Un parche que puede **cambiar, quitar o añadir** cualquier parte: secciones, órdenes,
   agentes, piel, letra, sonido y piezas del lienzo. Lo que se ve es `original ⊕ capa`; quitar la capa devuelve la
   original. Cada cambio se guarda con su ruta (`oficio.secciones[escritos].nombre`), no como copia entera, para poder
   reaplicarlo.
3. **«Hacerla mía»** bifurca: copia `original ⊕ capa` en una **plantilla local editable** (id propio `esme.<yo>.<slug>`,
   con `deriva_de` y la versión de la que salió). Desde ahí, **«Publicar en la Tienda»**: cualquier usuario puede publicar
   sus plantillas, con el mismo escudo y juez que el resto (licencia, permisos declarados, firma).
4. **Al actualizarse la original**, la capa se reaplica sobre la versión nueva. Lo que sigue encajando se queda; lo que
   choca (la sección que cambiaste ya no existe, la orden se renombró) se enseña como **conflicto**, con las dos
   versiones y la elección a un clic. Nunca se pierde un cambio del usuario en silencio.
5. **Mezclar plantillas.** La capa puede traer piezas de otras plantillas instaladas (`<plantilla>/<parte>`: la sección
   «Plazos» de Despacho dentro de tu oficio de Esme). Cada pieza ajena conserva su procedencia y se actualiza con su
   plantilla.

Detrás de la costura de F4 (`validarPlantilla`, el almacén y el IPC `plantillas:*`) esto es: el almacén guarda
`{ original, capa, deriva_de? }` por plantilla y la app compone al leer; los conflictos son el resultado puro de
reaplicar una capa sobre otra versión, con pruebas.

La **plantilla espacial** (Vision Pro, Quest, gestos) se aparca: será una plantilla oficial de la Tienda más adelante y
no entra en la v1. El núcleo del Lienzo ya queda preparado (ver su spec, «Camino a lo espacial»).

## 4. Fases (cada una cerrada antes de la siguiente)

1. **F1 — El modelo** (puro, con TDD): `app/src/renderer/v1/plantilla.ts` lee y valida el `oficio` de una plantilla (con
   valores por defecto si falta), y `v1/asuntos.ts` convierte las tareas reales del Taller en asuntos ordenados por lo
   que piden (*te necesita* = esperando permiso o tu respuesta; *en marcha*; *terminado* = lista o aplicada hoy;
   *quieto* = rutinas y lo parado). Las tres plantillas de casa como datos.
2. **F2 — El armazón** en la app, detrás de un ajuste (`interfaz: 'oficio' | 'clasica'`): muesca, rail, Hoy con las
   tareas reales, equipo con sus aparatos. La interfaz clásica sigue entera.
3. **F3 — Abrir un asunto**: el documento (lo de Bandeja) con la tarjeta de decisión cableada a los permisos del Taller.
4. **F4 — Instalar plantillas**: la ficha en la Tienda y la resolución con el kit (cuando salga `esme-platform` v0.2.0,
   con los PR #2 y #3), **en capas** (ver §3b).
5. **F5 — Lienzo** (sustituye a Mesa, 31-oct): la vista `esme.lienzo` y la plantilla estrella «Lienzo». Spec propia:
   `2026-10-31-lienzo.md`.

## 5. Lo que no entra en este hilo
- Inicio de sesión y cuentas; la app de versiones con canales (otro hilo).
- El catálogo de lo pequeño de X y el inventario de aplicaciones (otro hilo); cuando estén en `docs/investigacion/`, sus
  microinteracciones se reparten por las fases de arriba.
