---
name: harness-verificado
description: Arquitectura desacoplada Brain-Hands-Session con bucle verificador-en-linea por ejecucion real y cero autoridad ambiental mediante capacidades Ed25519 WIT/seL4.
triggers: [arquitectura harness, bucle verificador, capacidades wit, sel4, recibos sha256]
---

# Harness Verificado (Brain ↔ Hands ↔ Session)

## Cuándo usar
- Al construir o refactorizar orquestadores agénticos, ejecutores de herramientas y pasarelas de capacidades.
- Al integrar motores heterogéneos (TypeScript, Rust, Python) bajo un mismo contrato de recibos y verificación.
- Cuando una tarea autónoma debe autocorregirse mediante compilación y pruebas reales antes de declararse terminada.

## Cuándo NO usar
- Para redacción creativa, lluvia de ideas abierta o borradores conceptuales sin artefacto ejecutable.
- Para micro-ediciones tipográficas donde no existe ejecución, contrato ni capacidad privilegiada involucrada.

## Protocolo verificable
1. **Desacoplamiento estricto**: separa deliberación (`Brain`), ejecución gobernada (`Hands`) y estado persistente (`Session`) con interfaces explícitas y cero autoridad ambiental.
2. **Autorización por capacidad Ed25519**: toda operación privilegiada exige una `CapacidadObjeto` verificada en firma, vigencia, no-revocación y alcance exacto del recurso (`autorizarOperacion`).
3. **Bucle verificador-en-línea**: ejecuta `generar -> verificar` con presupuesto acotado (`<= 4` intentos, timeout, `AbortSignal`), realimentando únicamente diagnósticos objetivos (`tsc --noEmit` exit `0`, `vitest`/`pytest` `100 %` verde).
4. **Evidencia criptográfica**: sella cada ejecución y transición crítica con recibo `SHA-256` encadenado y verifica la integridad de la cadena antes de aceptar estado persistido.

## Anti-patrones prohibidos
- NUNCA aceptar la autoevaluación verbal de un modelo como sustituto de una prueba ejecutada con código de salida `0`.
- NUNCA otorgar comodines `*` ni permisos ambientales implícitos a una herramienta o subagente.
- NUNCA mutar memoria o estado en disco sin rollback atómico ante fallo de verificación o E/S.
