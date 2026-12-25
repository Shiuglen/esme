# Documentación de Esme

Índice de la documentación pública técnica, especificaciones de arquitectura, investigación y bancos de evaluación de **Esme** (`daimon-esme`).

## Guías principales

- [**Visión, arquitectura y estado del producto**](ESME.md) — Resumen de la arquitectura (`daimon/`, `app/`, `faro/`), principios de diseño y capacidades actuales.
- [**Concurrencia en el Taller**](TALLER-CONCURRENCY.md) — Contrato para ejecutar varios agentes en paralelo sobre copias aisladas (`git worktree`) con cerrojo en el repositorio principal.
- [**Firma y compilación de instaladores**](FIRMA.md) — Firma propia Ed25519, certificados de Windows/macOS, notarización y compilación multiplataforma desde Linux.
- [**Guía de desarrollo (`CLAUDE.md`)**](../CLAUDE.md) — Estructura del repositorio, comandos de pruebas y convenciones de ingeniería.

---

## Bancos de evaluación y medidas (`resultados/`)

### Memoria y recuperación
- [El banco de la memoria: Esme contra mem0](resultados/2026-10-20-banco-memoria.md) — Comparativa reproducible con el mismo corpus, codificador y presupuesto (0,929 vs 0,857 con un 25 % menos de contexto).
- [Prueba 0 v2 — preguntas literales](resultados/2026-10-12-prueba0-v2-original.md) y [paráfrasis](resultados/2026-10-12-prueba0-v2-parafrasis.md) — Resultados agregados y repetibilidad del examen inicial.
- [Sin límites: topes eliminados de la mente](resultados/2026-10-20-limites-eliminados.md) — Ablación de parámetros del Tálamo y distinción entre límites de recurso y guardas de seguridad.
- [El suelo del tálamo](resultados/2026-10-21-el-suelo-del-talamo.md) — Análisis del corte adaptativo y la introducción de `min_candidatos`.
- [El banco de los hechos que cambian](resultados/2026-11-13-banco-hechos.md) — Vigencia, sustitución y resolución de contradicciones por ámbito.
- [Los umbrales de los hechos con la lente real](resultados/2026-11-14-umbrales-hechos.md) — Calibración de similitud frente a notas reales y validación de migración de mente.
- [El banco de las tareas parecidas](resultados/2026-11-14-banco-episodios.md) — Recuperación de correcciones y episodios previos entre sesiones y proyectos.

### Coste, caché, escalera y sesiones
- [Equivalencia económica](resultados/2026-10-20-equivalencia-economica.md) — Coste equivalente en APIs de pago y servicios de memoria en la nube frente a ejecución local.
- [El número de la caché](resultados/2026-10-21-el-numero-de-la-cache.md) — Medición del acierto de caché y corrección del conteo acumulado en el Taller.
- [El gasto de las sesiones](resultados/2026-11-12-gasto-sesiones.md) — Desglose empírico del peso de contexto, relectura de caché y mochila inicial.
- [La mochila de Claude Code](resultados/2026-11-12-mochila.md) y [las herramientas justas](resultados/2026-11-12-herramientas-justas.md) — Reducción de fichas fijas por turno enumerando herramientas de trabajo.
- [El relevo por contexto](resultados/2026-11-12-relevo-contexto.md) — Regla de apertura de nueva conversación con nota de traspaso al superar umbral o caducar caché.
- [La escalera de modelos](resultados/2026-11-12-escalera.md) — Arranque en modelos ligeros con escalado guiado por comprobación real.

### Rendimiento, consumo y plataforma
- [Consumo en reposo y trabajando](resultados/2026-10-20-reposo.md) — Medición de memoria real (PSS) y CPU en reposo.
- [La reserva de memoria (renderer y ONNX)](resultados/2026-10-21-la-reserva.md) — Plegado en lote (579× más rápido) y desactivación del arena de ONNX (−57 % de pico de RAM).
- [La voz local medida](resultados/2026-10-20-voz.md) — Benchmarks de `faster-whisper` (CPU/GPU) y Piper TTS en español.
- [El modelo local](resultados/2026-10-24-el-modelo-local.md) — Evaluación de `llama-server` en CPU y opciones locales WebGPU.
- [Adopción de copias existentes (`worktree`)](resultados/2026-10-23-la-copia-que-ya-existe-se-adopte.md) — Reutilización segura de ramas `esme/<tarea-id>` tras reinicios.
- [La puerta externa del Taller](resultados/2026-10-23-la-puerta-del-taller.md) — Cola de encargos externos con aprobación obligatoria en la app.
- [La vista de procesos](resultados/2026-10-23-la-vista-de-los-procesos.md) — Monitorización de presión de memoria y detención segura de subprocesos.
- [Las gráficas de Uso](resultados/2026-11-12-graficas.md) — Evaluación de librerías de visualización accesibles en React 19 y validación de contraste.

### Automejora y evaluación de agentes
- [El banco de tareas de evaluación](resultados/2026-11-13-banco.md) — Conjunto fijo de 30 tareas reales del repositorio (20 vistas, 10 apartadas) con verificación determinista.
- [La regla del taller de noche](resultados/2026-11-13-regla-de-noche.md) — Simulación Monte Carlo (20.000 noches) con Wilcoxon y McNemar para evitar falsos positivos al promover cambios.

---

## Especificaciones de diseño (`superpowers/specs/`)

### Núcleo y arquitectura
- [Daimon — especificación de diseño](superpowers/specs/2026-10-11-daimon-design.md) — Arquitectura general del sistema cognitivo (Lente, Hipocampo, Corteza, Tálamo, Prefrontal, Sistema inmune).
- [Esme, motor propio](superpowers/specs/2026-10-25-esme-motor-propio-design.md) — Motor de agente nativo agnóstico de proveedor.
- [Esme como agente ACP](superpowers/specs/2026-10-25-esme-agente-acp-design.md) — Exposición de Esme como agente ACP para editores externos.
- [Esme para las IAs: la puerta de fuera](superpowers/specs/2026-11-13-esme-para-las-ias.md) — Integración MCP y A2A hacia agentes externos.
- [El Parlamento Live](superpowers/specs/2026-10-21-parlamento-live.md) — Contraste y deliberación entre múltiples modelos.
- [Proyectos: orquestación de equipos de agentes](superpowers/specs/2026-10-31-proyectos.md) — Coordinadora, hilos paralelos, zonas y registro por eventos.
- [Dónde trabaja cada tarea](superpowers/specs/2026-11-13-donde-trabaja.md) — Ejecución local, en contenedor, por SSH o remota.

### Interfaz, pieles y experiencia
- [Daimon App v1](superpowers/specs/2026-10-11-app-v1-design.md) y [La Ventana](superpowers/specs/2026-10-12-la-ventana.md) — Primer diseño de la app de escritorio.
- [«Tinta y Luz»: identidad visual](superpowers/specs/2026-10-12-tinta-y-luz.md) — Epistemología visual y materiales de la mente.
- [Pieles: Esme maleable](superpowers/specs/2026-10-17-pieles.md) — Sistema declarativo de temas intercambiables.
- [Noctiluca: sistema de tokens y contraste](superpowers/specs/2026-10-25-esme-diseno-predeterminado.md) — Tokens OKLCH, DTCG 2025.10 y verificación automática WCAG.
- [Oficio y plantillas componibles](superpowers/specs/2026-10-31-esme-v1-colaboradores.md) — Modelo de interfaz orientada a oficios y plantillas por capas.
- [El Lienzo](superpowers/specs/2026-10-31-lienzo.md) — Espacio visual basado en JSON Canvas 1.0 con flujos ejecutables.

### Capacidades, herramientas y verificación
- [Las manos de Esme](superpowers/specs/2026-10-18-manos.md) — Herramientas MCP, permisos y forja.
- [Capacidades con fiabilidad medida](superpowers/specs/2026-11-13-capacidades.md) — Modelo unificado de herramientas y capacidades.
- [Cliente MCP](superpowers/specs/2026-11-13-cliente-mcp.md) — Compatibilidad de versiones, tareas largas y ficha medida de servidores.
- [El navegador de verdad](superpowers/specs/2026-11-13-navegador-de-verdad.md) — Navegación aislada por referencias con permisos y rastro.
- [El escritorio aislado](superpowers/specs/2026-11-13-escritorio-aislado.md) — Pantalla aislada (Xvfb) controlada por visión con rastro y juez independiente.
- [Investigar comprobado](superpowers/specs/2026-11-13-investigar-comprobado.md) — Verificación mecánica literal de citas frente a fuentes descargadas.
- [Revisión con prueba](superpowers/specs/2026-11-13-revision-con-prueba.md) — Revisión de código respaldada por ejecución verificable.
- [Documentos, hojas y diapositivas con recibo](superpowers/specs/2026-11-13-documentos.md) — Generación y verificación de documentos Office.
- [Imagen, voz y vídeo con recibo](superpowers/specs/2026-11-13-medios.md) — Producción multimedia verificada.
- [Hablar con Esme](superpowers/specs/2026-11-13-voz.md) — Integración de voz local y en tiempo real.
- [Mensajería (Telegram y ntfy)](superpowers/specs/2026-11-13-mensajeria.md) — Encargar y aprobar desde el móvil.

### Distribución, cuentas y empresa
- [La Tienda de Esme](superpowers/specs/2026-10-18-la-tienda.md) — Catálogo firmado de pieles, herramientas, agentes y apps.
- [Versiones multiplataforma](superpowers/specs/2026-10-18-versiones.md) — Empaquetado autónomo con Python embebido para Linux, Windows y macOS.
- [Planes y licencias](superpowers/specs/2026-10-17-planes-y-licencias.md) — Verificación offline de licencias firmadas con Ed25519.
- [Esme Dev y el Faro](superpowers/specs/2026-10-31-esme-dev-y-faro.md) — Cuentas sin contraseña, RFC 8628, canales y manifiestos firmados.
- [Empresa: políticas firmadas para organizaciones](superpowers/specs/2026-11-13-empresa.md) — Reglas corporativas de proveedores, datos, gasto y auditoría encadenada.

---

## Investigación técnica (`investigacion/`)

- [Arquitectura de la app](investigacion/2026-10-11-app-arquitectura.md) — Análisis inicial del stack (Electron, ACP, terminales PTY, AI SDK, seguridad loopback).
- [Estado del arte de apps de IA de escritorio](investigacion/2026-10-18-estado-del-arte-ia.md) — Comparativa de capacidades, estándares abiertos (MCP Apps, ACP, Skills) y librerías.
- [Agent Skills para la Tienda y el Taller](investigacion/2026-10-19-skills.md) — Formato `SKILL.md`, registros públicos, licencias y diseño de instalación segura.
- [La memoria entra sola (`sesion` y protocolo MCP)](investigacion/2026-10-20-la-memoria-entra-sola.md) — Diseño de inyección proactiva de memoria sin proxy MITM.
- [Análisis de TencentDB Agent Memory](investigacion/2026-10-20-tencentdb-agent-memory.md) — Revisión de arquitectura de memoria por capas (L0–L3, gate JEV, saliencia).
- [Agentes de código abiertos para el motor propio](investigacion/2026-10-25-agentes-abiertos-para-el-motor-propio.md) — Revisión de prácticas y diseño en agentes open source (OpenCode, Gemini CLI, Qwen Code, Cline, Goose, Codex, Aider).
- [Lienzos infinitos open source](investigacion/2026-10-31-lienzos-infinitos.md) — Evaluación de formatos abiertos y adopción de JSON Canvas 1.0.
- [Puertas oficiales de proveedores y suscripciones](investigacion/2026-11-12-puertas-oficiales.md) — Revisión de términos oficiales de acceso para Claude, ChatGPT/Codex, Gemini, Grok, Qwen, Copilot y Z.ai.
