# Esme: visión, arquitectura y estado del producto

> Documento de referencia del producto y su arquitectura. Para el índice completo de especificaciones, investigación y bancos de evaluación, consulta [`docs/README.md`](README.md).

## La promesa

**«Todas tus IAs, una sola mente».**

Esme es un sistema cognitivo local con memoria propia y una aplicación de escritorio que envuelve a *cualquier* IA. Tu trabajo sigue aunque se agote la cuota de un proveedor, tu memoria viaja contigo de un motor a otro con procedencia verificable, y cada cambio en tu código se revisa y se puede deshacer.

## Principios de diseño

- **Privado y local por diseño:** la memoria vive en tu equipo, sin cuentas obligatorias ni nube requerida. Los secretos se redactan antes de persistirse (`[SECRET_REDACTED]`) y las credenciales viven en el llavero del sistema.
- **Medir antes de dar por bueno:** las mejoras de recuperación, enrutado, ahorro de contexto o consumo se respaldan con bancos reproducibles en [`docs/resultados/`](resultados/).
- **Consumo casi nulo en reposo:** cero animaciones en reposo, liberación automática de la Lente ONNX y modelos de voz tras inactividad, y medición de memoria real por PSS (`scripts/medir_reposo.py`).
- **Agnóstico de modelos y proveedores:** conecta suscripciones a través de sus programas oficiales (Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline), claves de API (OpenRouter, proveedores compatibles con OpenAI/Anthropic) o el motor propio de Esme.
- **Maleable:** pieles basadas en tokens con verificación automática de contraste (WCAG AA/AAA), vista previa en vivo y deshacer.
- **Seguridad primero:** cada tarea del Taller corre en una copia aislada (`git worktree`), con permisos explícitos para acciones sensibles y separación estricta entre datos no confiables y ejecución.

## Arquitectura

| Capa | Ubicación | Responsabilidad |
|---|---|---|
| **Cerebro / Mente** | `daimon/` | Codificador local ONNX (`lens.py`), Hipocampo asociativo multi-salto con borrado en cascada (`hippocampus.py`), Tálamo con ranker aprendido y corte adaptativo (`thalamus.py`), hechos con vigencia y episodios (`hechos.py`, `episodios.py`), Sueño (`suenio.py`), puerta MCP (`gate.py`) y servidor HTTP + Agent Card (`server.py`, `agent_card.py`). |
| **Aplicación de escritorio** | `app/` | Electron + React 19 + TypeScript: interfaz *Oficio*, Taller multi-agente en copias aisladas, relevo automático por cuota o contexto, escalera de modelos, panel de Uso, cliente MCP, navegador/escritorio aislado y sistema de pieles. |
| **Faro (opcional)** | `faro/` | Servidor autoalojado (Node + Hono + SQLite) para autenticación sin contraseña (passkeys, correo, OAuth), emparejamiento de dispositivos (RFC 8628), canales y versiones firmadas con Ed25519. |
| **Kit público** | `esme-platform` | Contratos, esquemas de paquetes, validador y utilidades del ecosistema de extensiones. |

## Capacidades principales

- **Memoria viva y puerta MCP (`daimon/`):**
  - Exposición estándar mediante `recall`, `remember`, `feedback` y `sesion` para cualquier cliente MCP (Claude Code, Codex, OpenCode, Cursor, Cline, Goose, agentes propios).
  - Gestión de hechos vigentes con sustitución, caducidad, detección de conflictos, procedencia por autor/IA y recuperación de episodios de tareas parecidas.
  - Rendimiento medido frente a `mem0` en igualdad de corpus, codificador y presupuesto: **0,929** vs **0,857** de acierto con un **25 % menos de contexto** ([`resultados/2026-10-20-banco-memoria.md`](resultados/2026-10-20-banco-memoria.md)).
- **El Taller (`app/src/main/taller/`):**
  - Ejecución en copias aisladas (`git worktree` o copias de carpeta) con vista previa de cambios, aplicación y deshacer completo.
  - Concurrencia segura entre múltiples agentes bajo contrato y cerrojo ([`TALLER-CONCURRENCY.md`](TALLER-CONCURRENCY.md)).
  - **Relevo automático:** si un proveedor agota su cuota, pasa el parche y el estado real a otro proveedor disponible; si el contexto crece demasiado o la caché caduca, inicia una sesión limpia con nota de traspaso ([`resultados/2026-11-12-relevo-contexto.md`](resultados/2026-11-12-relevo-contexto.md)).
  - **Escalera de modelos:** en carpetas con comprobación automática, comienza por modelos ligeros y escala solo si la verificación falla ([`resultados/2026-11-12-escalera.md`](resultados/2026-11-12-escalera.md)).
  - **Mochila justa:** lanza Claude Code con el conjunto mínimo de herramientas de trabajo para reducir drásticamente las fichas fijas por turno ([`resultados/2026-11-12-herramientas-justas.md`](resultados/2026-11-12-herramientas-justas.md)).
- **Conexiones oficiales y Uso:**
  - Integración mediante las vías oficiales de cada proveedor ([`investigacion/2026-11-12-puertas-oficiales.md`](investigacion/2026-11-12-puertas-oficiales.md)), priorizando suscripciones con ventana disponible antes que claves de pago por uso.
  - Panel de Uso con desglose por tarea, proveedor, lectura de caché y equivalencia económica ([`resultados/2026-10-20-equivalencia-economica.md`](resultados/2026-10-20-equivalencia-economica.md)).
- **Empaquetado y firma multiplataforma:**
  - Generación de instaladores para Linux (AppImage, `.deb`), Windows (NSIS) y macOS con firma Ed25519 propia y soporte para certificados del sistema ([`FIRMA.md`](FIRMA.md)).
- **Módulos en evolución (`superpowers/specs/`):**
  - Investigación con verificación literal de citas, cliente MCP con métricas de fiabilidad, navegador por referencias, escritorio aislado en Xvfb, revisión con pruebas, documentos Office con recibo, voz local (Whisper + Piper), mensajería (Telegram/ntfy), políticas de organización y taller nocturno de automejora con validación estadística.

## Desarrollo y pruebas

- **Rama base:** `main`.
- **Núcleo Python:** `.venv/bin/pytest -q` (o `uv run -q --with pytest pytest`).
- **App de escritorio:** `cd app && npm test && npm run typecheck`.
- **Faro:** `cd faro && npm test && npm run typecheck`.
- **Reglas de ingeniería:** consulta [`CLAUDE.md`](../CLAUDE.md) para las convenciones de contribución, compatibilidad entre sistemas operativos y pruebas.

## Documentación relacionada

- **Índice general:** [`docs/README.md`](README.md)
- **Especificación original de Daimon:** [`superpowers/specs/2026-10-11-daimon-design.md`](superpowers/specs/2026-10-11-daimon-design.md)
- **Concurrencia en el Taller:** [`TALLER-CONCURRENCY.md`](TALLER-CONCURRENCY.md)
- **Firma y compilación de instaladores:** [`FIRMA.md`](FIRMA.md)
- **Bancos de evaluación y medidas:** [`resultados/`](resultados/)
- **Especificaciones de diseño:** [`superpowers/specs/`](superpowers/specs/)
- **Investigación técnica:** [`investigacion/`](investigacion/)
