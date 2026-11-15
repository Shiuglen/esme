# Para quien firma esta app (resumen)

1. **Identificador de paquete provisional:** `com.esme.mando` (`app.json`, `expo.ios.bundleIdentifier`). **Cámbialo por el tuyo** (el de tu cuenta de Apple Developer) antes de `prebuild`. Esme no creó ninguna cuenta (ni Expo ni Apple).
2. Genera el proyecto: `npm install && npx expo prebuild --platform ios` (con `--clean` si cambias `app.json`). Después `cd ios && pod install` y abre `Esme.xcworkspace` en Xcode; elige tu equipo en «Signing».
3. Está configurado: nombre «Esme», textos de permisos en español (cámara y red local), `NSBonjourServices` (`_esme-movil._tcp`), `NSAllowsLocalNetworking` (para `ws://` en la red local), manifiesto de privacidad sin recogida de datos ni seguimiento, **sin notificaciones push** (nada de `aps-environment`).
4. El icono es **provisional** (`assets/icon.png`).
5. Mira antes lo no comprobado: `LEEME.md`, apartado «Lo que NO se comprobó». Sobre todo `react-native-zeroconf` y la declaración de cifrado de exportación.
