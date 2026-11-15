# ADN de Esme

Los siete rasgos de Esme (Resultado, Prueba, Ensayo, Dueño, Escena, Palabra, Plantilla) escritos una sola vez, en `adn.json`, y convertidos en cosas que se ejecutan. Origen: `docs/notas/esme-concepto-v2-15-nov.md`, apartado 2.

## Cómo se usa
- `npm install`, `npm run generar` (escribe `generado/`), `npm test`, `npm run tipos`, `npm run mutantes`.
- Se edita SOLO `adn.json`. Después `npm run generar`. Si alguien toca un producto a mano o cambia `adn.json` sin regenerar, `npm test` cae.

## Lo que sale (`generado/`)
- `tokens.css`: tokens de Escena, un solo `--vivo`, claro y oscuro, con el contraste WCAG medido en el propio fichero (mínimo 4,5).
- `fragmento-ia.md`: lo que reciben todas las IAs. 188 fichas de 200 medidas con js-tiktoken (o200k_base). Es un contador real, pero no el de Claude: tómalo como orden de magnitud y deja margen.
- `por-que-esme-es-asi.html`: la página para cualquiera. Tema claro y oscuro, móvil, sin animaciones. Las palabras técnicas solo dentro de «Detalles».
- `comprobaciones.json`: 21 comprobaciones con id, rasgo, dónde se ejecutan (`harness`, `app`, `tienda`, `adn`) y su texto técnico.

## Cómo lo usarán los demás (sin enchufar todavía)
- **Harness:** inyectar `fragmento-ia.md` en el mensaje de sistema de cada motor; implementar las comprobaciones con `donde:"harness"` (recibo, comprobación congelada, relevo, red, riesgo e inverso).
- **App:** importar `tokens.css`; ejecutar las de `donde:"app"` (reposo, color vivo, vocabulario con `detectarVocabulario` de `src/vocabulario.ts`, `Cifra`, avisos con botón).
- **Tienda:** al instalar una app o plantilla, ejecutar todo `comprobaciones.json`; si algo falla, no entra.
- Las de `donde:"adn"` (ADN-ESC-3 contraste, ADN-PAL-1 vocabulario) ya se ejecutan aquí y una prueba exige que cada una esté cubierta.

## Qué queda
- Ninguna de las comprobaciones de harness, app y Tienda existe todavía: solo están listadas.
- Falta contar el fragmento con el contador de Claude; margen actual de 12 fichas.
- Auditoría del color vivo en píxeles y `reposo.mjs` sobre cada cara, pendientes de la app.
- La página carga las tipografías desde Google Fonts; sin red usa la del sistema.
- Las capturas de la página (claro, oscuro, móvil) se miraron a mano en Chrome sin pantalla; no hay prueba automática de imagen.
