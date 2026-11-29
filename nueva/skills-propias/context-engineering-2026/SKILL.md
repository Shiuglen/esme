---
name: context-engineering-2026
description: Optimiza la ventana de contexto con prefijo inmutable cacheable (>90 % hit), compactacion por anclas SHA-256 recuperables y poda de herramientas redundantes.
triggers: [prompt caching, compactacion contexto, anclas sha256, poda herramientas, presupuesto tokens]
---

# Ingeniería de Contexto 2026

## Cuándo usar
- Al diseñar prompts de sistema multi-turno donde el coste de entrada domina latencia y presupuesto.
- Cuando salidas largas de herramientas o memoria superan `1,200` caracteres y contaminan el hilo.
- Al auditar carteras de servidores MCP y skills cuya carga fija consume más de `6,000` tokens.

## Cuándo NO usar
- En consultas triviales de un único turno con menos de `500` tokens totales.
- Como excusa para ocultar errores de compilación o salidas de prueba que deben inspeccionarse íntegras.
- Cuando el usuario solicita explícitamente el volcado literal completo de un registro de auditoría.

## Protocolo verificable
1. **Prefijo inmutable en 3 capas**: separa `prefijoInmutable` (sistema, reglas `hold`, catálogo compacto), `sesionCompactada` y `turnoActivo`. Verifica que `hashPrefijoSha256` permanece `100 %` idéntico entre turnos consecutivos (`cacheHitPrefijoPct >= 90 %`).
2. **Compactación con anclas recuperables**: sustituye salidas extensas por `[ANCLA:<sha256-corto> | herramienta | resumen | bytes]` y guarda el texto redactado en un almacén LRU acotado para recuperación exacta bajo demanda.
3. **Presupuesto medible por capa**: aplica techos duros (`Push <= 400` fichas, `Pull <= 1,100` fichas, skill `<= 1,500` tokens) y comprueba `ahorroCompactacionPct > 0` en pruebas deterministas.
4. **Poda de cartera**: ejecuta auditoría de solapamiento (Jaccard `< 0.55`) y retira herramientas redundantes antes de inyectar nuevos esquemas.

## Anti-patrones prohibidos
- NUNCA insertar relojes volátiles, UUIDs por turno ni contadores mutables dentro del prefijo cacheable del sistema.
- NUNCA destruir evidencia original sin conservar su ancla SHA-256 recuperable en el turno activo.
- NUNCA cargar decenas de herramientas MCP duplicadas sin medir su coste real en tokens y su mejora en evaluación A/B.
