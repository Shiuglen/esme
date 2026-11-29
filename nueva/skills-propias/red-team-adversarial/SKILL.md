---
name: red-team-adversarial
description: Metodologia de auditoria adversaria implacable para cazar fallos TOCTOU, homoglifos Unicode, Confused Deputy, SSRF multicapa y fugas por fragmentacion en modo fail-closed.
triggers: [auditoria seguridad, red team, toctou, confused deputy, ssrf, homoglifos]
---

# Auditoría Red-Team Adversarial

## Cuándo usar
- Antes de aprobar cualquier módulo que procese entrada externa, red, sistema de archivos, firmas criptográficas o hardware.
- Tras cerrar un hallazgo de seguridad para escribir una prueba de regresión reproducible que impida reintroducirlo.
- Al revisar fronteras de aislamiento entre procesos, usuarios, espacios privados y clientes MCP.

## Cuándo NO usar
- Para atacar infraestructura ajena, servicios sin autorización o sistemas fuera del repositorio asignado.
- Para sustituir pruebas funcionales básicas antes de que el módulo compile y pase sus casos nominales.

## Protocolo verificable
1. **Concurrencia y TOCTOU**: prueba carreras asíncronas (`Promise.all` sobre un mismo ticket/nonce, cambios de estado durante `await`, y lectura atómica `O_RDONLY | O_NOFOLLOW` + `fstat` sin doble apertura).
2. **Normalización defensiva**: valida entradas maliciosas con `NFKC`, homóglifos cirílicos/griegos, caracteres `zero-width`/BiDi, entidades HTML, camelCase y claves `__proto__`/`constructor`/`prototype`.
3. **Confused Deputy y SSRF en 4 capas**: comprueba que cada credencial o capacidad verifica tanto identidad como alcance exacto del recurso; bloquea IPs privadas, metadata `169.254.169.254`, IPv6 mapeado y redirecciones.
4. **Prueba PoC falsable**: cada hallazgo exige una reproducción determinista ejecutable en `< 500 ms` y una regresión automatizada que pase al `100 %` tras el parche.

## Anti-patrones prohibidos
- NUNCA aprobar un control de seguridad por lectura superficial sin ejecutar un caso adversario real.
- NUNCA degradar en silencio un error `4xx`/`5xx` o una firma inválida a un valor simulado `ok: true`.
- NUNCA dejar archivos temporales ni rutas de prueba fuera de `/tmp` tras completar la auditoría.
