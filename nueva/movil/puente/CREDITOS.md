# Créditos y licencias del puente móvil

Ninguna dependencia obliga a abrir el código de Esme (todas son MIT, ISC, Unlicense o, solo en desarrollo, Apache-2.0).

## Dependencias de producción (versión exacta en `package.json`)
| Paquete | Versión | Licencia | Para qué |
|---|---|---|---|
| tweetnacl | 1.0.3 | Unlicense (dominio público) | X25519 (`nacl.box`), cifrado autenticado (`nacl.secretbox`, XSalsa20-Poly1305) y SHA-512. Auditada (Cure53, 2017). Pura JS: funciona igual en Node y en React Native. **Es la única dependencia que importa el cliente de la app.** |
| ws | 8.23.0 | MIT | WebSocket del puente (el mismo que usa el harness). |
| bonjour-service | 1.4.4 | MIT | Anuncio mDNS/Bonjour en la red local. Trae multicast-dns 7.2.5, dns-packet 5.6.1, fast-deep-equal 3.1.3 (MIT) y thunky 1.1.0 (MIT). |
| qrcode | 1.5.4 | MIT | Dibuja el QR en la terminal y lo guarda como imagen. Trae pngjs 5.0.0, dijkstrajs 1.0.3 y yargs 15.4.1 con sus dependencias (MIT/ISC). |

Además se importa, **sin modificarlo ni copiarlo**, código del harness de Esme (`../../harness/src/cliente/transportes.ts`, `protocolo/esquemas.ts`, `servidor/ficha.ts`): es nuestro. Sus dependencias (pi, typebox, ws) las resuelve su propia carpeta `node_modules`.

## Solo desarrollo y pruebas
| Paquete | Versión | Licencia | Para qué |
|---|---|---|---|
| vitest | 5.1.0 | MIT | pruebas |
| typescript | 7.0.2 | Apache-2.0 | tipado (no se distribuye) |
| tsx | 4.23.15 | MIT | ejecutar TypeScript sin compilar (como el harness) |
| @types/node | 26.6.6 | MIT | tipos |
| @types/qrcode | 1.5.5 | MIT | tipos |
| jsqr | 1.4.0 | Apache-2.0 | las pruebas leen el QR guardado como imagen y comprueban que dice lo mismo que el de la terminal. No se distribuye con la app. |

## Qué no se usó y por qué
- **libsodium**: más rápida, pero en React Native exige un módulo nativo o WASM; tweetnacl cubre lo necesario y es idéntica en las dos plataformas.
- **Noise (librerías)**: el saludo se diseñó a mano sobre primitivas de tweetnacl por no haber una librería Noise permisiva y auditada que funcione igual en Node y React Native. **Esto es lo que más conviene que revise una persona experta** (ver «Lo que no se garantiza» en `PROTOCOLO-MOVIL.md`).
