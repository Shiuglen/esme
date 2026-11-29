---
name: producto-y-diseno-humano
description: Diseno de producto centrado en claridad humana separando Modo Simple Empresa de Cabina Tecnica, aplicando craft-floor visual WCAG AA+ y validacion con usuarios reales.
triggers: [diseno producto, modo simple empresa, craft floor, accesibilidad wcag, captura visual]
---

# Producto y Diseño Humano

## Cuándo usar
- Al diseñar o pulir pantallas del Estudio, flujos de incorporación de equipo y controles críticos de seguridad.
- Al decidir qué controles mostrar por defecto a personas no técnicas frente a herramientas avanzadas de ingeniería.
- Al verificar calidad visual real mediante capturas en navegador headless antes de entregar cambios de interfaz.

## Cuándo NO usar
- En algoritmos internos sin superficie de usuario ni en protocolos binarios de transporte puro.
- Para justificar ornamentación superficial que añade ruido cognitivo sin resolver una tarea concreta del usuario.

## Protocolo verificable
1. **Separación por audiencia**: presenta por defecto un `Modo Simple` enfocado en tareas cotidianas (Chat, Documentos, Equipo) y reserva la `Cabina Completa` (Aviónica, Forja, MHS+) tras conmutador explícito.
2. **Craft-floor anti-slop**: una idea fuerte por portada, máximo `2` familias tipográficas, contraste `WCAG AA+`, `0` animaciones en reposo (`0 % CPU`), `0` overflow horizontal en `1440x900` y `390x844`, y `0` tarjetas anidadas.
3. **Validación visual real**: ejecuta `npm run build` con código de salida `0`, `npm test` con `100 %` pruebas en verde y renderiza capturas en navegador headless verificando `0` errores de consola, `0` peticiones de red externa y `0` colisiones de texto en SVG u overlays interactivos.
4. **Medición con usuarios antes de apilar**: exige fricción medida o mejora comprobada antes de agregar una nueva superficie o ajuste visible.

## Anti-patrones prohibidos
- NUNCA exponer jerga de criptografía o protocolos internos en botones principales del Modo Simple de empresa.
- NUNCA mantener bucles `requestAnimationFrame` activos cuando la interfaz está en reposo o en pestaña oculta.
- NUNCA dar por bueno un cambio visual sin inspeccionar la captura real renderizada.
