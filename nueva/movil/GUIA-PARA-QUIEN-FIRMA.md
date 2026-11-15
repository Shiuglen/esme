# Guía para quien firma: la app de Esme para iPhone en TestFlight

Para: la persona con la cuenta de Apple Developer que sube la app el lunes 16-nov-2026.
Objetivo del lunes: **un build de la app en TestFlight, probado por pruebas internas, en un iPhone real.** Nada más. Publicar en la App Store no es el objetivo.

Cómo leer los datos: cada hecho lleva su fuente. Lo marcado **[sin confirmar]** viene de memoria del autor o de una página que no cargó entera: compruébalo en la fuente antes de fiarte. Nadie ha creado ninguna cuenta ni ha tocado App Store Connect para esta guía.

## 0. Qué es la app y por qué importa para la revisión

- Es un mando del iPhone para Esme, que corre **en el ordenador de la persona**. Escanea un QR (cámara) y habla con el ordenador por la red local, cifrado de extremo a extremo.
- La app **no descarga ni ejecuta código nuevo**: el agente trabaja en el ordenador. Esto es lo que más conviene dejar claro a Apple (ver sección 8).
- Hecho que decidió el diseño: las normas de revisión (última actualización **16-oct-2026**, https://developer.apple.com/app-store/review/guidelines/) no admiten una «tienda de apps de terceros» (3.2.2(i)). En el iPhone no hay Tienda: solo mando, estado y aprobaciones. Fuente: `docs/notas/exploracion-15-nov.md` y `esme-tienda-diseno-15-nov.md`.

## 1. Antes de empezar: qué hay que tener

Marca cada casilla antes de abrir nada. Si falta una, para.

1. [ ] **Cuenta de pago del Apple Developer Program** activa (no la gratuita). Titular (Account Holder) o rol con acceso a App Store Connect. Fuente: https://docs.expo.dev/submit/ios/
2. [ ] Decidido **quién es el vendedor**: cuenta individual (el nombre legal personal será el del vendedor) u organización (exige entidad legal y número D-U-N-S). Es de quien firma, no se cambia fácil. Fuente: https://developer.apple.com/support/enrollment/
3. [ ] **Un Mac** con la versión de Xcode que pide el SDK (punto 4). Si no hay Mac, usar la nube de Expo (sección 5, ruta B).
4. [ ] **Acceso al código** de `movil/` (Expo) y a Node/npm instalados.
5. [ ] Una **cuenta de Expo** (gratis basta) si se usa la nube.
6. [ ] Un **iPhone real** con iOS 16.4 o superior, con la app TestFlight instalada. El simulador no sirve para la cámara ni para el permiso de red local.
7. [ ] Un **ordenador con Esme** en la misma wifi que el iPhone, para la prueba de emparejamiento.
8. [ ] Un **identificador de paquete** acordado, inverso y único, por ejemplo `app.esme.movil` **[nombre de ejemplo; elígelo tú]**. No se puede cambiar después de registrar la app.
9. [ ] Una **dirección de política de privacidad** (URL pública). Se pide ya en App Store Connect para pruebas externas y siempre para la tienda (5.1.1(i)).

### Versiones que pide hoy (leído el 15-nov-2026)

| Cosa | Valor | Fuente |
|---|---|---|
| SDK de Expo actual | 58, con React Native 0.88 | https://docs.expo.dev/versions/latest/ |
| iOS mínimo del SDK | 16.4 | idem |
| Xcode mínimo del SDK | 26.4 | idem |
| Mínimo de Apple para subir | Xcode 26 o posterior con SDK de iOS 26 (desde el 28-abr-2026) | https://developer.apple.com/news/upcoming-requirements/ |

El mínimo de Xcode lo manda el **más alto de los dos**: 26.4. Comprueba el número exacto en la página de Expo el lunes: cambia con cada SDK. Si el proyecto usa otro SDK, mira la tabla de ese SDK, no la de arriba. Xcode 26.4 exige a su vez una versión mínima de macOS: **[sin confirmar]**, mírala en https://developer.apple.com/xcode/ antes de actualizar.

## 2. Registrar la app en App Store Connect

Se hace en https://appstoreconnect.apple.com con la cuenta de pago.

1. En developer.apple.com > Certificates, Identifiers & Profiles > **Identifiers**: registra el **App ID** con el identificador de paquete del punto 8. (Con firma automática, Xcode o EAS pueden crearlo solos; si falla, se hace a mano.)
2. En App Store Connect > **Apps > + > New App**: plataforma iOS, nombre, idioma principal, el **Bundle ID** recién creado, y un SKU interno (cualquier texto único).
3. Apunta el **Apple ID de la app** (número, en App Information). Lo pide `eas submit` como `ascAppId`. Fuente: https://docs.expo.dev/submit/ios/
4. En **Users and Access**, añade como probadores internos a quien vaya a probar (rol con acceso a TestFlight). Cada uno debe aceptar la invitación del correo.

**Comprobable:** la app sale en la lista de Apps de App Store Connect y tienes anotado el Apple ID numérico.

## 3. Preparar el proyecto (app.json o app.config)

Son los campos que importan. Nombres comprobados en https://docs.expo.dev/versions/latest/config/app/:

```json
{
  "expo": {
    "version": "0.1.0",
    "ios": {
      "bundleIdentifier": "app.esme.movil",
      "buildNumber": "1",
      "config": { "usesNonExemptEncryption": false },
      "infoPlist": {
        "NSLocalNetworkUsageDescription": "Esme usa la red local para hablar con tu ordenador y mostrarte lo que hace tu agente.",
        "NSBonjourServices": ["_esme._tcp"]
      },
      "privacyManifests": {
        "NSPrivacyTracking": false
      }
    },
    "plugins": [
      ["expo-camera", {
        "cameraPermission": "Esme usa la cámara solo para leer el código QR que empareja tu iPhone con tu ordenador.",
        "microphonePermission": false
      }]
    ]
  }
}
```

Notas:

- `"app.esme.movil"` y `"_esme._tcp"` son **ejemplos**: pon el identificador real y el tipo de servicio que anuncie Esme en el ordenador. Si no coincide con lo que anuncia, el descubrimiento falla sin avisar.
- `buildNumber` **sube en cada subida** (1, 2, 3...). `version` es la que ve la gente. Apple rechaza dos subidas con el mismo par.
- `usesNonExemptEncryption`: **no lo dejes en `false` por inercia.** Ver sección 6. Hasta decidirlo, quita esa línea y responde el cuestionario a mano en App Store Connect.
- `microphonePermission: false`: es lo que dice la documentación de `expo-camera` para no pedir micrófono (la clave existe; que acepte `false` **[sin confirmar]**, verifícalo en https://docs.expo.dev/versions/latest/sdk/camera/). Si no la aceptase, no pidas micrófono y no lo menciones: pedir permisos que la app no usa es motivo clásico de rechazo.
- El código QR se lee con `CameraView` y `barcodeScannerSettings: { barcodeTypes: ["qr"] }`, y el resultado llega en `onBarcodeScanned`. Fuente: https://docs.expo.dev/versions/latest/sdk/camera/
- Los textos de permiso deben decir **para qué** en lenguaje llano. Apple los lee.
- Expo Go no vale: la red local, Bonjour y el manifiesto de privacidad piden una app compilada. Hay que generar el proyecto nativo con `npx expo prebuild` (siguiente sección).

## 4. Compilar y subir: dos rutas, elige una

### Ruta A: en el Mac con Xcode

1. `cd movil && npm install`
2. `npx expo prebuild --platform ios` (crea la carpeta `ios/`; con `--clean` la regenera desde cero y **borra lo que hubieras tocado a mano**). Fuente: https://docs.expo.dev/guides/local-app-development/
3. `cd ios && pod install` si `prebuild` no lo hizo ya. **[sin confirmar]** que `prebuild` lo haga siempre.
4. Abre `ios/*.xcworkspace` (el **workspace**, no el `.xcodeproj`) en Xcode.
5. Target de la app > **Signing & Capabilities**: marca **Automatically manage signing**, elige tu **Team**. Debe aparecer el Bundle ID y ningún error rojo.
6. Arriba, destino **Any iOS Device (arm64)**, no un simulador.
7. Menú **Product > Archive**. Al acabar se abre el Organizer.
8. En el Organizer: **Distribute App > App Store Connect > Upload**. Deja las opciones por defecto de firma automática.
9. Espera el correo de Apple («has been processed»).

Nota: `npx expo run:ios --configuration Release` compila pero **no firma**; no sirve para subir. Fuente: https://docs.expo.dev/guides/local-app-development/. La guía manual de Expo está en https://docs.expo.dev/submit/ios-manual.md.

### Ruta B: en la nube de Expo (si no hay Mac o va más rápido)

1. `npm install --global eas-cli && eas login`
2. `eas build:configure` (crea `eas.json`).
3. `eas build --platform ios --profile production`. La primera vez pide tu Apple ID y crea certificado y perfil de aprovisionamiento por ti. **Te pedirá tu contraseña de Apple y un código de verificación: tecléalos tú, a nadie más.**
4. En `eas.json`, en `submit.production.ios`, pon `"ascAppId": "<Apple ID numérico>"`.
5. `eas submit --platform ios`. El build aparece en TestFlight tras procesarse, normalmente en 10 a 15 minutos. Fuente: https://docs.expo.dev/submit/ios/
6. Opcional y más cómodo: una **clave de API de App Store Connect** (App Store Connect > Users and Access > Integrations) para no volver a meter el Apple ID. Esa clave es un secreto: no va al repositorio ni a ningún chat.

**Comprobable (ambas rutas):** en App Store Connect > tu app > **TestFlight** aparece el build con estado «Processing» y luego «Ready to Submit» o «Missing Compliance».

## 5. Qué pasa después de subir

1. **Cumplimiento de exportación.** Si el build sale con «Missing Compliance», pulsa Manage y responde (sección 6). Hasta entonces los probadores no lo ven.
2. **Manifiesto de privacidad (sección 7).** Si falta o es incorrecto, Apple devuelve un correo de aviso o rechaza la subida.
3. En TestFlight > **Internal Testing**: crea un grupo, añade a los probadores y el build. **No pasa por revisión beta.** Fuente: https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview (la página dice que la revisión se pide al añadir builds a grupos externos; que el interno no pasa revisión lo confirma la lectura de TestFlight, no una línea explícita: **[sin confirmar]**).
4. Cada probador abre el correo o la app TestFlight en el iPhone, acepta y toca Instalar.

### Prueba interna frente a externa

| | Interna | Externa |
|---|---|---|
| Quién | Hasta 100 usuarios de tu equipo en App Store Connect | Hasta 10.000 personas, por correo o enlace público |
| Revisión | Ninguna | **Revisión beta** del primer build de cada versión; los siguientes pueden no necesitarla |
| Plazo | Minutos tras procesarse | Horas o días |
| Caduca | 90 días por build | idem |

Fuente: https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview.

**Para el lunes: solo interna.** La externa pasa por los criterios de las normas (sección 8) y para eso hacen falta datos de contacto, notas de revisión y una cuenta de prueba; se hará cuando la app esté probada por dentro.

## 6. Cumplimiento de exportación por cifrado

Hecho de Apple (https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance): el uso de **algoritmos estándar** y de la criptografía del sistema son casos que obligan a determinar el cumplimiento. **No está presentado como exento automáticamente**, y tú respondes por una respuesta incorrecta.

Aplicado a Esme (la app cifra de extremo a extremo con una librería estándar, no propia):

1. A la pregunta «¿usa cifrado?»: **Sí.**
2. A «¿algoritmos propietarios o no estándar?»: **No** (usa los publicados por organismos como IETF; esa es la definición de Apple).
3. A «¿algoritmos estándar en lugar de, o además de, el cifrado del sistema operativo?»: **Sí**, porque lo hace una librería, no solo `URLSession`.
4. Con esa respuesta, lo habitual es que se pase por la **excepción de masa de consumo / autenticación**: cifrado estándar en una app comercial, que no es para criptografía como función principal. **[sin confirmar]**: lo recuerdo de la práctica, no lo leí en la página. Si aplica, el exportador debe hacer una **autoclasificación y un informe anual a la oficina BIS de EE. UU.** (normalmente 5D992). Lo decide quien firma o su asesor; el texto de Apple te remite a https://bis.doc.gov/index.php/policy-guidance/encryption.
5. **Francia:** las apps con cifrado de «comunicaciones seguras» o «almacenamiento seguro» están controladas. Apple lo dice expresamente (misma página). Para el lunes, **no distribuyas en Francia** (TestFlight interno no distribuye por países; sí lo hará la App Store) y pide asesoría antes.
6. Cuando esté decidido, pon en `app.json` el valor que corresponda de `ios.config.usesNonExemptEncryption` (se vuelca como `ITSAppUsesNonExemptEncryption` en el Info.plist). Con `true` hay que presentar documentación; con `false` Apple deja de preguntar. **No pongas `false` si la respuesta honesta es otra.**

Resumen honesto: esta es la sección donde más conviene preguntar a un asesor de exportaciones. Para pruebas internas el lunes, responder el cuestionario a mano en App Store Connect es suficiente y deja todo reversible.

## 7. Manifiesto de privacidad (`PrivacyInfo.xcprivacy`)

- **Qué es:** un archivo que declara si la app hace seguimiento, qué datos recoge y qué APIs «de razón obligatoria» usa. Desde el **1-may-2024** hay que declarar las razones de esas APIs, también las de las librerías de terceros, para subir una app nueva o actualizada. Fuente: https://developer.apple.com/news/upcoming-requirements/
- **Claves:** `NSPrivacyTracking`, `NSPrivacyTrackingDomains`, `NSPrivacyCollectedDataTypes`, `NSPrivacyAccessedAPITypes`. Fuente: https://docs.expo.dev/versions/latest/config/app/ (campo `ios.privacyManifests`, que Expo vuelca al archivo nativo).
- **Para Esme (a confirmar contra el código real):**
  - `NSPrivacyTracking`: `false`. No hay seguimiento ni publicidad.
  - `NSPrivacyTrackingDomains`: vacío.
  - `NSPrivacyCollectedDataTypes`: vacío **si de verdad** nada sale del iPhone hacia servidores de Esme. Si la app envía algo (cuenta, correo, diagnósticos), hay que declararlo aquí y en las etiquetas de privacidad de App Store Connect.
  - `NSPrivacyAccessedAPITypes`: **depende de las librerías.** `AsyncStorage` y `expo-file-system` suelen usar UserDefaults o marcas de tiempo de archivos, que requieren código de razón (por ejemplo `CA92.1` para UserDefaults). **[sin confirmar]** los códigos exactos: están en https://developer.apple.com/documentation/bundleresources/privacy-manifest-files.
- **Cómo comprobarlo antes de subir:** en Xcode, tras el Archive, Organizer > pestaña del archive > **Generate Privacy Report**. Debe listar solo lo que esperas. Si una librería usa una API sin razón, Apple te avisa por correo tras la subida.
- Las **etiquetas de privacidad** («App Privacy» en App Store Connect) y la **política de privacidad** son aparte y deben ser coherentes con el manifiesto (5.1.1(i)).

## 8. Permisos y la revisión de las normas

### Permisos que pedirá la app

| Permiso | Clave en Info.plist | Cuándo salta | Texto |
|---|---|---|---|
| Cámara | `NSCameraUsageDescription` (la pone `expo-camera` con `cameraPermission`) | Al abrir el lector del QR | «Esme usa la cámara solo para leer el código QR...» |
| Red local | `NSLocalNetworkUsageDescription` | La primera vez que habla con una dirección de la red local | «Esme usa la red local para hablar con tu ordenador...» |
| Bonjour | `NSBonjourServices` (lista de tipos, con el guion bajo y `._tcp`) | Solo si la app **descubre** servicios por Bonjour | tipo exacto que anuncie Esme |

Cosas que importan (fuente: documentación de Apple TN3179 sobre red local, página que no cargó entera: **[sin confirmar]** en detalle, https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy):

- **Sin `NSLocalNetworkUsageDescription` la app no tiene acceso a la red local y el aviso nunca sale.**
- El **simulador no impone el permiso**: probar solo en iPhone real.
- Si la persona rechaza, no vuelve a preguntar: hay que decirle que vaya a **Ajustes > Privacidad y seguridad > Red local**. La app debe tener esa pantalla de ayuda.
- Si el QR ya trae la dirección del ordenador, quizá **no hace falta Bonjour** y puedes quitar `NSBonjourServices` (inferencia mía; la red local sigue pidiendo permiso). Si la app **busca** el ordenador, sí es obligatorio.
- Pide el permiso **justo antes de usarlo**, con una pantalla que lo explique. Si salta al abrir la app sin contexto, los revisores lo anotan.

### Normas que tocan a esta app (texto vigente al 16-oct-2026)

Fuente de todo: https://developer.apple.com/app-store/review/guidelines/. Léelas de nuevo el lunes: Apple las cambia a menudo.

- **2.1 Completitud.** Dar **cuenta de demostración** y tener el **servicio vivo** durante la revisión. Aquí está el riesgo mayor: el revisor no tiene un ordenador con Esme. Hay que ofrecer una **vía de demostración** (un modo demo integrado, previa aprobación de Apple, o un ordenador de prueba de Esme encendido con QR de ejemplo) y explicarlo en las notas de revisión. Sin esto la app se rechaza por «no se puede usar».
- **2.5.2 Autocontenida.** No descargar ni ejecutar código que cambie las funciones de la app. Esme manda **órdenes y datos**, no código, al teléfono; el agente corre en el ordenador. Dilo así en las notas.
- **2.5.19 (nueva en 2026).** Nada de funciones ocultas o sin documentar. Documenta en las notas de revisión **todo** lo que la app puede hacer, incluido manejar un agente en el ordenador. Fuente: `exploracion-15-nov.md`.
- **3.2.2 (i).** Prohíbe una interfaz tipo App Store con apps o plug-ins de terceros. **La app del lunes no lleva Tienda.** Fuente: `esme-tienda-diseno-15-nov.md`.
- **4.2 Funcionalidad mínima.** Debe ser más que un sitio web empaquetado. Cámara, red local y avisos nativos lo justifican; la pantalla de emparejamiento y el estado del agente deben ser nativos, no un `WebView` con una página.
- **4.2.7 Clientes de escritorio remoto.** La única norma hallada sobre controlar un ordenador desde el teléfono. Dice que un cliente así solo debe conectarse a un **ordenador propio del usuario** y con **cliente y anfitrión en la misma red local**, sin APIs más allá de lo necesario. Esme **no es un escritorio remoto** (no hace streaming de pantalla), pero el revisor puede compararlo. Redacta las notas para decir que la conexión es **solo a tu propio ordenador y en red local**. Es lo más conservador y lo que ya hace el diseño.
- **4.7 Plug-ins y chatbots.** Permite chatbots y software que no va en el binario, con condiciones (filtro, denuncia, bloqueo, permiso explícito por pieza, 3.1 para cobros). Si la app solo muestra y aprueba lo que hace el agente del propio usuario, probablemente no se aplica; si cargase paquetes de terceros, sí. Para el lunes, **no cargues nada de terceros.**
- **5.1.1 / 5.1.2 Privacidad.** Política de privacidad accesible dentro de la app y en App Store Connect; consentimiento para recoger datos; y **revelar con claridad y pedir permiso explícito antes de compartir datos personales con terceros, incluida IA de terceros** (5.1.2(i)). Si el agente del ordenador envía texto a un proveedor de IA, el iPhone debe **decirlo**, aunque el envío lo haga el ordenador. Borrado de cuenta dentro de la app si hay cuentas (5.1.1(v), que no pude leer en esta sesión: **[sin confirmar]**).
- **3.1.1 Pagos.** Si más adelante se cobra una suscripción, tiene que ir por compra dentro de la app. Para el lunes, **la app es gratis y no cobra nada.**

### Notas de revisión (cópialas en App Store Connect cuando llegue la externa o la tienda)

Escribe, en español o inglés, en el campo «Notes»: qué es Esme, que la app es solo un mando de un ordenador propio del usuario, que no descarga ni ejecuta código, que se conecta solo por red local tras escanear un QR, cómo probarla (cuenta o demo), qué permisos pide y por qué, y que no tiene Tienda ni compras. Estas notas son lo que más reduce el riesgo de rechazo.

## 9. Lo que puede salir mal y qué hacer

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| Xcode: «No account for team» o «Failed to register bundle identifier» | Equipo sin elegir o identificador ya usado | Elige el Team en Signing; si el identificador existe, cámbialo en `app.json` y regenera con `npx expo prebuild --clean` |
| `pod install` falla | Versión de Xcode o CocoaPods antigua | Actualiza Xcode a la versión mínima del SDK (sección 1) y `sudo gem install cocoapods` o `brew install cocoapods` |
| El build solo compila para simulador | Destino mal elegido | Destino «Any iOS Device (arm64)» y de nuevo Archive |
| «Invalid Binary» / correo de Apple al subir | Falta el manifiesto de privacidad o una razón de API | Revisa el informe de privacidad (sección 7), corrige, **sube `buildNumber` + 1** |
| «Missing Compliance» | Cuestionario de cifrado sin responder | Sección 6; responde en App Store Connect |
| «The bundle version must be higher» | Mismo `buildNumber` ya subido | Súbelo en `app.json`, regenera y sube de nuevo |
| El probador no ve el build | No aceptó la invitación o el build sigue procesando | Reenvía la invitación; espera al correo de «processed» |
| La cámara sale negra o la app se cierra al escanear | Falta `NSCameraUsageDescription` en el build | Mira el Info.plist del build; recompila con el plugin de `expo-camera` |
| El QR se lee pero la app no encuentra el ordenador | Permiso de red local rechazado, `NSBonjourServices` mal escrito, wifi distinta o aislamiento de clientes en la wifi | Ajustes > Privacidad > Red local; confirma el tipo de servicio; misma red; prueba con el hotspot del propio iPhone |
| Funciona en el simulador y no en el iPhone | El simulador no impone red local | Probar siempre en iPhone real |
| `eas submit` pide «Apple ID app-specific password» | Autenticación por contraseña de app | Mejor usa la clave de API de App Store Connect; teclea los datos tú |
| El texto de permiso no cambia | Es parte del binario | Regenera con `prebuild` y sube un build nuevo |
| 2FA o código de verificación | Lo manda Apple a tu dispositivo | Solo tú. Nadie más teclea ni ve ese código |

Reglas de seguridad para quien firma: no pegues contraseñas, claves de API ni códigos de verificación en ningún chat ni repositorio; revoca y recrea cualquier clave que se haya expuesto.

## 10. Lista de verificación del lunes (todo marcado = hecho)

1. [ ] App creada en App Store Connect; Apple ID anotado.
2. [ ] `app.json` con identificador, `buildNumber`, textos de permiso, manifiesto de privacidad.
3. [ ] Decidida la respuesta de cifrado (o cuestionario a mano).
4. [ ] Build subido y procesado (correo de Apple recibido).
5. [ ] Grupo interno con al menos una persona, invitación aceptada.
6. [ ] En un iPhone real: instala, abre, pide la **cámara**, lee un QR, pide la **red local**, se empareja y muestra el estado del ordenador.
7. [ ] Se probó rechazar el permiso de red local y la app explica cómo activarlo.
8. [ ] Anotado el resultado (qué falló y en qué paso).

## 11. Se deja para después (y por qué)

- **Notificaciones push.** Necesitan capacidad Push, clave APNs, servidor que las envíe y un texto de privacidad. No hacen falta para probar el emparejamiento. Primero el mando funciona, luego los avisos.
- **Pruebas externas.** Piden revisión beta, política de privacidad pública, datos de contacto y notas de revisión (sección 8).
- **Publicar en la App Store.** Ficha, capturas, etiquetas de privacidad, clasificación por edad, DSA de la UE si se distribuye allí (https://developer.apple.com/news/upcoming-requirements/) y revisión completa. Léase otra vez 2.1, 4.2.7, 5.1 y la nueva 2.5.19.
- **Cobrar** (compra dentro de la app, 3.1.1) y la **Tienda** en el iPhone (3.2.2(i), 4.7).
- **Windows y Android:** fuera de esta guía.

## 12. Qué no pude comprobar (verifica tú)

- Las páginas de Apple sobre manifiesto de privacidad, exportación (artículo técnico) y red local (TN3179) **no cargaron su contenido** en la herramienta usada; esas secciones salen de la ayuda de Apple de exportación (sí cargó) y del conocimiento general. Las marcadas **[sin confirmar]** hay que contrastarlas.
- La versión de macOS que exige Xcode 26.4.
- Quién puede pulsar «Enviar a revisión» según el rol (en App Store Connect > Users and Access).
- Texto exacto de 5.1.1(v) y 3.1.1 (créditos, regalos), que ya constaban como no leídos en `exploracion-15-nov.md`.
- Si `ios.config.usesNonExemptEncryption` o la excepción de masa de consumo cubren tu caso: es una decisión legal de quien firma.

## Fuentes

- https://developer.apple.com/app-store/review/guidelines/ (actualizada el 16-oct-2026)
- https://developer.apple.com/news/upcoming-requirements/
- https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview
- https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance
- https://developer.apple.com/documentation/bundleresources/privacy-manifest-files
- https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy
- https://developer.apple.com/support/enrollment/
- https://docs.expo.dev/versions/latest/ (SDK 58, Xcode 26.4)
- https://docs.expo.dev/submit/ios/ y https://docs.expo.dev/submit/ios-manual.md
- https://docs.expo.dev/guides/local-app-development/ y https://docs.expo.dev/guides/local-app-production/
- https://docs.expo.dev/versions/latest/config/app/
- https://docs.expo.dev/versions/latest/sdk/camera/
- Internas: `docs/notas/exploracion-15-nov.md` (apartado de Apple) y `docs/notas/esme-tienda-diseno-15-nov.md` (lo del iPhone).
