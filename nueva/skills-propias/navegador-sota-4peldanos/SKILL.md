---
name: navegador-sota-4peldanos
description: Automatizacion web gobernada en 4 peldanos progresivos (WebMCP, AXTree Diff incremental, skills 0-tokens autocurables y pool aislado) con traspaso humano ante login o pago.
triggers: [navegador agentico, webmcp, axtree diff, set of mark, pool incognito, traspaso humano]
---

# Navegador SOTA en 4 Peldaños

## Cuándo usar
- Al automatizar páginas web, formularios o extracción estructurada reduciendo al mínimo tokens y latencia.
- Cuando se requiere investigar varias URLs en paralelo con aislamiento total de sesiones en contextos incógnito.
- Para compilar flujos web repetitivos en habilidades deterministas reproducibles sin invocar visión ni LLM.

## Cuándo NO usar
- Cuando existe una API oficial local o archivo directo que entrega los mismos datos sin abrir un navegador.
- Ante pantallas de autenticación, Passkeys, 2FA, verificación humana o pagos sin mandato criptográfico explícito.

## Protocolo verificable
1. **Escalera progresiva de 4 peldaños**: intenta primero `WebMCP` nativo (Peldaño 0), después `AXTree @eN` con diff incremental (Peldaño 1, verificando `ahorroIncrementalPct > 0`), luego `CDP` aislado en contextos incógnito (Peldaño 2) y reserva visión `Set-of-Mark` (Peldaño 3) solo para `<canvas>`/WebGL.
2. **Higiene DOM anti-trampas**: descarta nodos invisibles (`opacity <= 0.01`, `display:none`, off-screen, `aria-hidden`), enmascara campos `password` y fija el dominio real antes de cada paso.
3. **Skills deterministas 0-eval**: compila flujos repetidos firmados con `SHA-256`/`Ed25519`; la auto-curación semántica (`Jaccard >= 0.6`) opera únicamente sobre controles no destructivos.
4. **Traspaso humano obligatorio**: detiene captura y actuación de inmediato ante login, 2FA, pago o verificación humana (`pausadaPorTraspaso === true`).

## Anti-patrones prohibidos
- NUNCA leer cookies crudas del perfil del usuario ni automatizar compras sin mandato Ed25519 verificado.
- NUNCA aplicar auto-curación difusa sobre botones destructivos, envíos externos o formularios de pago.
- NUNCA inyectar `eval` ni scripts persistentes dentro del DOM de la página visitada.
