# La firma de los instaladores

> Qué firma lleva cada instalador de Esme, qué falta para que Windows y macOS dejen de avisar, cuánto cuesta y qué
> hay que hacer el día que se pague. Precios y requisitos comprobados el 13-nov-2026: vuelve a mirarlos antes de pagar.

## Dos firmas distintas

1. **La firma de Esme** (Ed25519, `scripts/esme-versiones.mjs firmar`). Dice que una versión la publicaste tú. La app
   solo instala lo que firmó una llave de `CLAVES_VERSIONES` y cuyo SHA-512 casa. Ya funciona en los tres sistemas y
   no cuesta nada. La llave privada vive solo en tu ordenador.
2. **La firma del sistema** (Authenticode en Windows, Developer ID y notarización en macOS). Dice a Windows y a macOS
   quién eres. Sin ella el instalador funciona, pero el sistema avisa la primera vez. Es la que cuesta dinero.

Linux no tiene firma de sistema: lo auténtico lo dicen la firma de Esme y el SHA-256 de la página de descargas.

## Cómo sale hoy, sin pagar nada

| Sistema | Al instalar la primera vez | Actualizarse sola |
|---|---|---|
| Linux, AppImage | Nada: se marca como ejecutable y se abre | Sí, en silencio |
| Linux, .deb | La contraseña del sistema | Baja sola; instalar pide la contraseña |
| Windows | SmartScreen: «Más información» y «Ejecutar de todas formas» | Sí, en silencio (instalador por usuario) |
| macOS | Gatekeeper la bloquea: Ajustes del Sistema › Privacidad y seguridad › «Abrir igualmente» | No: la nueva se baja desde la web |

En macOS va con firma ad hoc: en Apple Silicon una app sin ningún sello ni abre. No se actualiza sola porque Squirrel
solo acepta una versión firmada con el mismo Developer ID que la que corre (`app/src/main/actualizar/firma-mac.ts`).

## Qué se compra y qué da

- **Apple Developer Program: 99 USD al año** (igual para persona o empresa). Da el certificado «Developer ID
  Application» y la notarización. Con él, macOS abre Esme sin avisos y Esme se actualiza sola. Como persona no pide
  número D-U-N-S y suele tardar uno o dos días (hay casos de semanas). El nombre que ve el usuario es el del titular.
- **Windows, Azure Artifact Signing** (antes «Trusted Signing»): **9,99 USD al mes** el plan Basic, con 5.000 firmas
  al mes, de sobra. Cobra desde que se crea la cuenta y no vale con una suscripción de Azure gratuita o de prueba.
  Requisito que decide: la validación de identidad pública es para **empresas** de EE. UU., Canadá, la UE, Reino
  Unido, Australia, Nueva Zelanda, Japón, Corea del Sur, Singapur, Suiza, Noruega e Israel (así lo dice la guía de
  inicio de Microsoft; otras páginas suyas solo nombran los cuatro primeros), y para **personas** solo de EE. UU. y
  Canadá. Si tu país no está, no se puede ni con más papeles: mira la lista en el portal antes de pagar.
- **Windows, un certificado de una autoridad** (OV o EV). Es la alternativa si Azure no admite tu país. Cuesta varios
  cientos de dólares al año (no lo he comprobado hoy) y desde 2023 la llave va en un token físico o en una nube con
  HSM, no en un fichero. El camino `WIN_CSC_LINK` de abajo solo sirve si ya tienes uno en fichero.

Aun firmado, SmartScreen puede avisar los primeros días con un certificado nuevo, hasta que coge reputación.

## Lo recomendado

1. **Para los cinco de la empresa, no comprar nada.** Linux y Windows funcionan con un clic de más, y la página de
   descargas del Faro lo explica paso a paso.
2. **Apple, solo si alguno de los cinco usa Mac.** Es donde más se nota: sin la firma, ni abre a la primera ni se
   actualiza sola.
3. **Windows, antes de abrir al público,** y a nombre de la empresa si su país está en la lista de Azure.

## El día que se pague

Los secretos se ponen en GitHub (Settings › Secrets and variables › Actions). Los pones tú: ningún agente los crea, los
lee ni los copia. El workflow de Versiones los pasa a `app/scripts/empaquetar.mjs`, que enciende la firma sola. Un
grupo a medias para la compilación y dice cuál falta: una versión que debía ir firmada nunca sale sin firma.

**macOS** (los cinco, o solo los dos primeros para firmar sin notarizar, que no basta para Gatekeeper):

| Secreto | Qué es |
|---|---|
| `MAC_CSC_LINK` | El certificado «Developer ID Application» exportado como `.p12`, en base64 |
| `MAC_CSC_KEY_PASSWORD` | La contraseña de ese `.p12` |
| `APPLE_API_KEY_P8` | El contenido de la clave `.p8` de App Store Connect (Usuarios y acceso › Integraciones, rol Developer) |
| `APPLE_API_KEY_ID` | El identificador de esa clave |
| `APPLE_API_ISSUER` | El «Issuer ID» de la misma página |

**Windows con Azure** (los siete):

| Secreto | Qué es |
|---|---|
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | Una aplicación registrada en Entra con el rol «Artifact Signing Certificate Profile Signer» |
| `FIRMA_AZURE_ENDPOINT` | El de la región de la cuenta, por ejemplo `https://weu.codesigning.azure.net` |
| `FIRMA_AZURE_CUENTA` | El nombre de la cuenta de Artifact Signing |
| `FIRMA_AZURE_PERFIL` | El nombre del perfil de certificado (Public Trust) |
| `FIRMA_WIN_EDITOR` | El nombre del titular tal como sale en el certificado |

**Windows con un certificado en fichero:** `WIN_CSC_LINK` (el `.pfx` en base64) y `WIN_CSC_KEY_PASSWORD`.

Después de la primera versión firmada:

- Dile al Faro desde cuál: `FARO_FIRMADOS=win-x64@0.3.0,mac-arm64@0.3.0` en `faro.env`. La página de descargas deja
  de avisar para esos sistemas desde esa versión.
- En macOS, la primera versión con Developer ID hay que instalarla a mano desde la web (la que corre no puede
  actualizarse a ella). Desde esa, se actualiza sola.

## Cómo comprobar que una versión va firmada

- Windows, en PowerShell: `Get-AuthenticodeSignature "Esme Setup 0.3.0.exe"` tiene que decir `Valid` y tu nombre.
- macOS: `codesign -dv --verbose=2 /Applications/Esme.app` tiene que decir `Authority=Developer ID Application: …`,
  y `spctl -a -vv /Applications/Esme.app`, `accepted` y `Notarized Developer ID`.

## Qué hay en el código

- `app/scripts/empaquetar.mjs`: decide la firma por sistema según los secretos que haya y lanza electron-builder con
  solo los de ese sistema. Ninguno va en la línea de órdenes.
- `app/electron-builder.yml`: hardened runtime, los permisos (`resources/entitlements.mac*.plist`, que no viajan
  dentro de la app) y `signIgnore`: del cerebro solo se firma el código, no sus miles de datos binarios.
- `app/scripts/firma-mac.mjs`: comprueba, sobre un cerebro preparado, que esa regla firma todos los Mach-O y ningún
  dato. El workflow lo corre en macOS antes de empaquetar.
- `app/src/main/empaquetado-firma.test.ts`: las pruebas de todo lo anterior, sin un Mac y sin ningún secreto.

## Lo que no está comprobado

La firma de verdad de Windows y de macOS no se ha ejecutado nunca: no hay certificados. Lo comprobado es que las
opciones que salen son las que electron-builder 26 acepta, que sin secretos todo compila como antes y que la regla
del cerebro es exacta. La primera compilación con secretos hay que mirarla entera.

Y hoy Actions no tiene minutos: Windows y macOS solo se compilan allí, así que hasta que se arregle el cobro de
GitHub no sale ninguna versión nueva de esos dos sistemas. Linux se compila en cualquier Linux con
`npm run version:linux`.
