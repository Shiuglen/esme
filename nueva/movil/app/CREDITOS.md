# Créditos y licencias de la app del iPhone

Versiones exactas instaladas (`npm ls`). Ninguna obliga a abrir el código de Esme (todas MIT, ISC, Unlicense o Apache-2.0 y estas últimas solo para desarrollo).

## Dentro de la app
| Paquete | Versión | Licencia | Para qué |
|---|---|---|---|
| expo | 58.0.25 | MIT | base de la app (la última estable: `npm view expo version`, 15-nov-2026) |
| react / react-dom | 19.3.0 | MIT | interfaz (react-dom solo en la versión web) |
| react-native | 0.88.1 | MIT | interfaz nativa |
| react-native-web | 0.21.4 | MIT | ver la app en el navegador |
| @expo/metro-runtime, expo-asset, expo-constants, expo-font | 58.0.17 / 58.0.21 / 58.0.16 / 58.0.12 | MIT | piezas de Expo |
| expo-camera | 58.0.14 | MIT | leer el código QR |
| expo-haptics | 58.0.8 | MIT | vibración al decidir |
| expo-blur | 58.0.6 | MIT | barra inferior translúcida |
| expo-secure-store | 58.0.3 | MIT | guardar el enlace en el llavero |
| expo-status-bar | 58.0.5 | MIT | barra de estado |
| expo-splash-screen | 58.0.14 | MIT | pantalla de arranque clara y oscura |
| react-native-reanimated | 4.7.1 | MIT | animar solo lo que cambia |
| react-native-worklets | 0.13.0 | MIT | lo necesita reanimated |
| react-native-svg | 15.16.0 | MIT | iconos |
| lucide-react-native | 1.73.0 | ISC | iconos |
| react-native-safe-area-context | 5.11.1 | MIT | zonas seguras del iPhone |
| react-native-get-random-values | 2.1.0 | MIT | números aleatorios seguros para el cifrado |
| react-native-zeroconf | 0.17.7 | MIT | buscar el ordenador por Bonjour (**sin comprobar en un iPhone**) |
| tweetnacl | 1.0.3 | Unlicense (dominio público) | cifrado del canal (lo usa `../puente/src`) |

## Solo para desarrollo
jest 30.5.2, jest-expo 58.0.14, @testing-library/react-native 14.1.0, react-test-renderer 19.3.0, @types/jest 30.0.0, @types/react 19.3.0 (MIT); typescript 7.0.2 y playwright-core 1.65.1 (Apache-2.0; playwright-core solo maneja el Chrome que ya hay para las capturas, no descarga navegadores).

## Icono y tipografía
Icono **neutro y pendiente de la marca nueva** (`nueva/marca`): la palabra «esme» en **Geist SemiBold** (SIL Open Font License 1.1, copia en `assets/fuentes/` con su licencia; viene de `@fontsource/geist` 5.3.0). Se genera con `scripts/icono.sh`. El dibujo del concepto A se descartó durante el diseño inicial.
