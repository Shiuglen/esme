# Proyectos: Esme orquesta equipos de agentes (31 oct 2026)

> Encargo de operador (30-oct): «esto de proyectos y esto de orquestación de cloud me encanta, entonces quiero que lo reflejes
> también dentro de ESME… que tenga este poder… escalarlo aún más». Lo que operador usa hoy en la nube: una coordinadora que
> conversa contigo y abre hilos; cada hilo, un agente con su motor trabajando en paralelo (en la nube o en el PC); una
> memoria compartida; listas de pasos, decisiones con opción recomendada, avisos que despiertan a quien toca y una
> biblioteca de resultados. Esta spec lo trae a Esme y lo supera.

## 1. Qué es un proyecto
Un **objetivo** con su **coordinadora** (la que conversa contigo, propone el plan y reparte el trabajo), sus **hilos**
(cada uno, una o varias tareas del Taller con su motor, en tu PC o en otra máquina tuya), su **memoria** (una nota por
tema, con versión y autor), sus **decisiones** (una pregunta, de dos a cuatro opciones, una recomendada) y su
**biblioteca** (lo que entregó cada hilo: commits, ramas, ficheros, enlaces, PR).

Un hilo **no reinventa el Taller**: es una tarea del Taller vista con los ojos del proyecto. Hereda todo lo que el
Taller ya sabe hacer: copia aislada (worktree), relevo automático cuando un motor se queda sin cuota, consejo antes de
traer los cambios, herencia de la mente, jaula de credenciales, permisos, corrección en caliente, desglose y cascada.

## 2. Lo que lo hace mejor que lo que usas hoy
| | La orquestación en la nube | Proyectos en Esme |
|---|---|---|
| Cuándo arranca un hilo | lo decide un modelo, en prosa | **una regla probada** (plan.ts): dependencias, cupo, zonas, presupuesto, decisiones que bloquean, y primero la **ruta crítica** |
| Dos agentes en lo mismo | nadie lo ve hasta el conflicto | **zonas** declaradas que no corren a la vez, y un **radar** de lo que de verdad tocó cada uno (mismo fichero, fuera de su zona) antes de traer nada |
| Qué agente | uno | **cualquier motor por hilo** (Claude Code, Gemini, Qwen, OpenCode, Cline, Esme misma), lo gratis primero, con relevo y consejo |
| «Hecho» | cuando el agente dice que acabó | solo cuando **está entregado**: con cambios sin traer es «para revisar» |
| Qué hay que mirar | mensajes repartidos por hilos | **una bandeja** ordenada por lo que más cuesta dejar esperando |
| Memoria | ficheros sueltos | notas por tema con versión y autor, **más** tu mente (la herencia) y la del equipo |
| Gasto | no se ve | uso por hilo y por coordinadora, **tope de presupuesto** que pregunta antes de seguir |
| Dónde vive | en un servidor ajeno | en **tu** equipo; el proyecto es un registro que se muda a tu servidor (el 101) o se lee desde el móvil |
| Cómo empezar | en blanco | **plantillas de proyecto** (siete de casa, las tuyas, y mañana las de la Tienda) |

## 3. Arquitectura
```
 tú ──► Coordinadora (un modelo con herramientas: crear hilo, preguntar, anotar, ajustar)
              │ propone                                ▲ la despiertan: un hilo acabó, falló, te espera; tu mensaje; tu decisión
              ▼                                        │
 Registro (eventos.jsonl, con sobre y cadena) ◄── Director (determinista) ──► Taller (tareas, motores, copias)
              │ se reproduce                     plan.ts decide qué arranca     ▲ cambio / evento de cada tarea
              ▼                                                                 │ hilo-de-tareas.ts lo traduce
 Estado (reductor.ts) ──► Bandeja · Vista · Contexto de cada hilo ──────────────┘
```
- **El proyecto es su registro** (`<datos de Esme>/proyectos/<id>/eventos.jsonl`): solo se añade, con el mismo sobre y
  la misma cadena de huellas que las sesiones del kit (`estandar/sesion.spec.yaml`). Compatible byte a byte en los dos
  sentidos (prueba con un registro sellado por el código del kit). Un solo escritor (el dueño, con época): mudar el
  proyecto al 101 es un `traspaso` y un `dueno` nuevo, no copiar estado.
- **El estado no se guarda**: sale del reductor. Lo que no se puede aplicar se cuenta y se sigue (un tipo del futuro no
  rompe un aparato viejo). Un hilo solo depende de hilos que ya existen: **no puede haber ciclos**.
- **El director** escucha al Taller, apunta en el registro solo lo que cambió y arranca lo que el plan diga. No decide
  nada que no sea una regla.
- **La coordinadora** decide lo que es juicio (qué hilos, qué encargo, qué preguntar), con las mismas herramientas que
  tendría una persona, y según la **autonomía** del proyecto: *pregunta* (enseña el plan y espera tu sí), *equilibrio*
  (lanza lo reversible y pregunta lo que no) o *manos libres* (decide todo lo reversible y te cuenta). Lo irreversible
  siempre pregunta.

## 4. Los estados de un hilo
`en-cola` (espera dependencias, hueco o zona) → `trabajando` ↔ `te-espera` (un permiso, una respuesta) →
`para-revisar` (acabó con cambios sin traer) → `hecho` (traído, o no había nada que traer). Aparte: `fallido` (con su
motivo, y solo si ningún relevo pudo seguir) y `parado`. Un hilo cuya dependencia falló queda **bloqueado** y la bandeja
pregunta: reintentar, seguir sin ella o parar.

## 5. Lo que recibe el agente de un hilo (contexto.ts)
El objetivo y las reglas del proyecto, la autonomía en una frase, **su parte** y sus zonas, lo que le dejaron los hilos
de los que depende (estado, entregas, ficheros), quién más trabaja ahora y en qué, y lo que el proyecto ya sabe (de la
nota más nueva a la más vieja, dentro de un presupuesto; el encargo nunca se recorta). Al acabar, sus líneas
«Nota: tema: texto» entran en la memoria del proyecto.

## 6. Con la interfaz nueva (Oficio, spec 2026-10-31-esme-v1-colaboradores)
- Arriba en **«Hoy»**, «De tus proyectos»: cada asunto urgente de la bandeja (hilo que te espera, decisión que bloquea,
  choque, algo por revisar) con su proyecto, contestable sin salir (elegir, traer a casa, reintentar, abrir en el
  Taller) y «Ver el proyecto». Un hilo que te espera por un permiso **no sale dos veces**: ese permiso ya está en Hoy
  como tarea, con sus botones de verdad (`sinRepetir`).
- «Proyectos» es una **vista de casa** (`esme.proyectos`) que cualquier plantilla de oficio puede poner en su rail; la
  de Esme la trae detrás de Hoy.
- En la interfaz clásica, Proyectos es una página más (Ctrl 7).

## 7. Fases (cada una cerrada antes de la siguiente)
1. **F1 — El núcleo** ✅ (puro, TDD, mutantes): modelo, reductor, registro compatible con el kit, plan, choques,
   bandeja, puente con el Taller, contexto y plantillas.
2. **F2 — El director y el almacén** ✅: el registro en disco (un escritor, apagones), el director contra un Taller falso
   en las pruebas y el real en la app, los canales IPC, el testigo entre hilos y hablarle a un hilo que trabaja.
3. **F3 — La coordinadora** ✅: un modelo con herramientas (crear hilo, mensaje a un hilo, preguntar, anotar, ajustar,
   parar, reintentar, cerrar), despertada por la bandeja; probada con un modelo falso. Las opciones de una decisión
   hacen lo que dicen.
4. **F4 — La vista** ✅: la página Proyectos (lista, nuevo desde plantilla con sus huecos, y el proyecto abierto:
   conversación con la coordinadora, «Te necesita», hilos por fases con su lista de pasos, autonomía, cupo y tope,
   memoria y biblioteca), «De tus proyectos» en Hoy, y su pieza en el laboratorio (`?pieza=proyectos`, con `&abrir=orquesta`,
   `&nuevo`, `&vacio`, `&hoy` y `&tema=dia`). Comprobada en Chromium sin interfaz a 1440, 820 y 375 px, de noche y de día.
5. **F5 — Otras máquinas**: hilos que corren en el 101 o en un VPS (`ejecutor`), y mudar el proyecto entero.
6. **F6 — Plantillas en la Tienda**: `kind: template` del kit v2 con su plan de hilos.
7. **F7 — Con personas**: proyectos de equipo sobre la mente de equipo y el tablero (C3).

## 8. Lo que no entra, y por qué
- Que un modelo decida cuándo arranca un hilo: es una regla, y una regla se prueba.
- Fusionar los cambios de dos hilos solo: se avisa del choque y lo traes tú (el Taller ya sabe aplicar con deshacer).
- Lanzar trabajo en máquinas ajenas: solo las tuyas.
