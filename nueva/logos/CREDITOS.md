# Créditos de `nueva/logos`

Las tres marcas (A «el paso a lo real», B «el borde», C «siete») se dibujan con código propio, desde su geometría, en `salida/logos.html`. No se ha copiado ninguna forma de otra marca.

| Pieza | Versión | Licencia | De dónde se carga | Para qué |
|---|---|---|---|---|
| Motion (motion.dev) | 11.18.2 | MIT | `https://cdn.jsdelivr.net/npm/motion@11.18.2/dist/motion.js` | Todas las animaciones de estado: muelles y curvas de los números de cada marca y el cambio de los textos |
| Lucide | 0.460.0 | ISC | `https://cdn.jsdelivr.net/npm/lucide@0.460.0/dist/umd/lucide.min.js` | Los dibujos de las apps de muestra (correo, navegador, fotos…) del dock y de la cuadrícula de 20 apps |
| Funnel Display | Google Fonts | SIL Open Font License 1.1 | `fonts.googleapis.com` | Títulos, letras A, B y C y la palabra «Esme» |
| Geist | Google Fonts | SIL Open Font License 1.1 | `fonts.googleapis.com` | Texto |
| Geist Mono | Google Fonts | SIL Open Font License 1.1 | `fonts.googleapis.com` | Rótulos, cifras y etiquetas |

Las licencias se comprobaron en el `package.json` publicado de cada paquete el 15-nov-2026 (`"license": "MIT"` en motion 11.18.2 e `"license": "ISC"` en lucide 0.460.0).

`herramientas/capturar.mjs` solo usa Node (sin dependencias) y el Chrome instalado, sin pantalla, con su propio perfil temporal y el puerto 9561.

Las apps de la cuadrícula y del dock son de muestra: colores y dibujos genéricos, ninguna es una marca real.
