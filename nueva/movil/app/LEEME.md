# Esme, el mando del iPhone

La app de iPhone de Esme: el **mando** de tu Esme en el bolsillo. Ves lo que hace en tu ordenador, le das permiso cuando lo necesita y decides si aplicas el resultado. **No es una tienda** (la norma 3.2.2 de Apple lo prohíbe): no muestra apps de terceros para instalar.

Habla con el ordenador por la red local con el cliente cifrado de `../puente/src/cliente-movil.ts` (ver `../puente/PROTOCOLO-MOVIL.md`). Quien firma y sube la app: `../GUIA-PARA-QUIEN-FIRMA.md` y `FIRMAR.md`.

## Las pantallas
1. **Enlazar:** leer el código QR (cámara) o pegarlo; busca el ordenador en la red y dice si lo encontró.
2. **Te necesita** (la primera si hay algo): cada permiso pendiente, qué quiere hacer, qué pasa si dices que sí; «Permitir una vez» o «No», con vibración. Solo esto y el veredicto llevan color vivo.
3. **En marcha:** tareas vivas con un solo hilo de pasos (el activo abierto; solo se mueve lo que cambia) y una caja para lanzar una tarea con una línea.
4. **Recibos:** qué salió, sello (comprobado / no pasó / sin comprobar), ficheros, avisos, y Aplicar o Descartar con confirmación.

Tema claro y oscuro del sistema, texto dinámico de iOS (crece hasta 1,6) y VoiceOver (roles, etiquetas, avisos de lo nuevo). Todo el texto en español llano.

## Órdenes (en esta carpeta)
```
npm install                      # una vez
npm run tipos                    # tsc de la app y de las pruebas de punta a punta
npm test                         # jest: lógica y pantallas (23 pruebas)
npm run e2e                      # el cliente móvil contra el puente y el harness de verdad (--falso)
npm run web                      # expo export --platform web  ->  dist/
node scripts/capturas.mjs        # capturas a 390 px, claro y oscuro  ->  capturas/
npx expo prebuild --platform ios --no-install    # genera ios/ sin compilar
```
Ver la app en el navegador con datos de muestra: sirve `dist/` y abre `/?demo=1&pestana=te-necesita&tema=oscuro` (`pestana`: te-necesita, en-marcha, recibos; `recibo=<id>` abre un recibo). La muestra (`src/datos/muestra.json`) son tareas REALES del modelo falso del harness; se regraba con `ESME_GRABAR=1 npm run e2e -- grabar`. El modo `?demo` solo existe en la versión web.

## Dónde está cada cosa
- `src/logica/` plegar los eventos del motor en pasos, permisos y recibos (`plegar.ts`), palabras de calle (`palabras.ts`), el almacén de la app (`mando.ts`).
- `src/datos/` cliente del puente, llavero, Bonjour, enlace, y la muestra para el navegador.
- `src/ui/` y `src/pantallas/` la interfaz.
- `metro.config.js` deja a Metro importar `../puente/src` (ficheros `.ts` que se llaman `./x.js`).
- `e2e/` pruebas de punta a punta (vitest del puente, harness real).

## Icono: neutro y PENDIENTE de la marca nueva
El concepto A del logo se descartó en el diseño inicial. Ahora es la palabra «esme» en Geist SemiBold (licencia OFL, en `assets/fuentes/`) sobre fondo oscuro. `scripts/icono.sh` (ImageMagick) genera `assets/icon.png`, `icono-ios/` (20 a 1024 px), el favicon, el de Xcode y la pantalla de arranque clara y oscura (`splash-claro/oscuro.png`, con `expo-splash-screen`). Cuando salga la marca nueva (`nueva/marca`) se cambia el dibujo en el script y se vuelve a ejecutar.

## Lo que NO se comprobó (solo se ve en un iPhone de verdad)
- Que **compile y se instale**: `prebuild` genera `ios/`, pero no se ejecutó `pod install` ni Xcode (aquí no hay macOS).
- **Cámara real leyendo el QR** de la terminal, y el permiso de cámara de iOS.
- **Permiso de red local** y **Bonjour** (`react-native-zeroconf` 0.17.7 es antigua; si no compila con RN 0.88, se puede quitar: la app sigue funcionando con las direcciones del QR, solo pierde «buscar el ordenador»). `NSAllowsLocalNetworking` para `ws://` a una IP de la red local: supuesto de Apple, sin probar.
- **Llavero** (`expo-secure-store`), **vibración**, **blur**, **VoiceOver** y **texto dinámico** con el ajuste real; en pruebas solo hay etiquetas y roles.
- **Reanimated** y animaciones reales (las capturas van con movimiento reducido).
- **El generador de números aleatorios** de React Native con el cifrado (polyfill `react-native-get-random-values`): en Node funciona; en el teléfono no se probó.
- Conexión con el teléfono **en segundo plano** (iOS corta los sockets): al volver, el cliente reconecta y pide lo perdido, probado solo con cortes simulados en Node.
- Pantallas pequeñas (iPhone SE) y iPad (`supportsTablet: false`).
- Declaración de cifrado de exportación de Apple (`ITSAppUsesNonExemptEncryption`): no se fijó; la decide quien firma.
- **Ver las capturas como iPhone**: las de `capturas/` son de la versión web en Chromium (sin isla, sin barra de estado, tipografía que no es la de Apple). Hace falta el simulador de iOS o TestFlight.
- **Pantalla de arranque** clara y oscura: `prebuild` genera el color y la imagen para los dos modos, pero solo se ve en el simulador o el teléfono.
- **Navegación nativa**: volver deslizando desde el borde, transición y título grande que se encoge NO existen todavía (el detalle del recibo es un cambio de estado). Requiere `react-navigation` o `expo-router` y probarlo en un iPhone; no se hizo.
- **Identidad visual**: sigue neutra (tarjetas, iconos Lucide) hasta que haya marca. Y falta decidir dónde se encarga una tarea (hoy vive en «En marcha»).
- **Elegir carpeta**: solo se enseña el nombre; para una carpeta nueva aún se escribe la ubicación a mano. Hace falta que el puente ofrezca una lista de carpetas (no lo ofrece).
- **Enlazar**: el paso 1 manda a la Terminal (`esme-movil emparejar`) porque Esme de escritorio aún no tiene ese botón.
- **Insignias y «Permitir» en riesgo alto** (sin copia): el peso igual de los dos botones y el aviso se comprobaron en pruebas y capturas, no con un dedo real.
